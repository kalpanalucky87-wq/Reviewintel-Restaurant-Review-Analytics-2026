from collections import Counter, defaultdict
import io
import logging
import re
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from rapidfuzz import fuzz
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import Restaurant, Review
from app.services.ambience_analyzer import answer_ambience_question, is_ambience_question
from app.services.business_health import answer_health_question, is_health_advisor_question
from app.services.llm_client import synthesize_reviews
from app.services.nlp_sentiment import ASPECT_KEYWORDS
from app.services.review_metrics import scoped_review_filters

router = APIRouter(prefix="/api/assistant", tags=["AI Assistant"])
logger = logging.getLogger(__name__)

STOPWORDS = {
    "what", "are", "the", "about", "most", "with", "for", "how", "why",
    "which", "customers", "customer", "restaurant", "this", "that", "they",
    "there", "their", "have", "does", "from", "should", "first", "think",
    "review", "reviews", "people", "tell", "give", "show", "solve",
    "get", "more", "our", "can", "could", "would", "need", "want", "make",
    "help", "season", "problem", "problems", "regularly", "regular",
    "promote", "improve", "better", "do", "we", "is", "in", "on", "to", "a", "an",
}

_INTENT_RULES = [
    (
        "retention",
        ("regular", "regularly", "repeat", "loyal", "loyalty", "return", "more customers", "come back", "retain"),
        ("visit again", "always", "every", "regular", "favorite", "favourite", "recommend", "worth", "loved", "best", "weekend", "family"),
        "Positive",
    ),
    (
        "complaints",
        ("complain", "complaint", "complaints", "issue", "issues", "problem", "problems", "worst", "bad", "negative", "wrong", "fix", "improve"),
        ("slow", "wait", "waiting", "delay", "cold", "stale", "rude", "expensive", "overpriced", "dirty", "disappoint", "bad", "worst", "average", "less"),
        "Negative",
    ),
    (
        "service",
        ("service", "staff", "waiter", "waiters", "server", "behavior", "behaviour", "hospitality", "manager", "attentive", "rude", "friendly"),
        ("service", "staff", "waiter", "server", "friendly", "polite", "courteous", "rude", "attentive", "slow", "fast", "quick", "delay", "wait", "hospitality"),
        None,
    ),
    (
        "pricing",
        ("price", "pricing", "cost", "expensive", "overpriced", "cheap", "budget", "value", "money", "worth", "affordable", "bill"),
        ("price", "cost", "expensive", "overpriced", "cheap", "value", "money", "worth", "portion", "quantity", "affordable", "bill", "reasonable", "pocket"),
        None,
    ),
    (
        "festival",
        ("festival", "festive", "diwali", "pongal", "ugadi", "eid", "christmas", "new year", "promote", "promotion", "offers", "special offer", "festive offer", "special", "campaign"),
        ("special", "thali", "combo", "biryani", "dessert", "sweet", "family", "celebrate", "dinner", "lunch", "must try", "popular", "signature", "tasty", "delicious"),
        "Positive",
    ),
    (
        "recommendations",
        ("recommend", "recommendation", "recommendations", "how to improve", "what should i do", "promote", "suggest", "suggestion", "suggestions", "advice", "action plan", "what to do", "improve", "better"),
        ("tasty", "delicious", "clean", "dirty", "slow", "wait", "service", "staff", "price", "dosa", "coffee", "food", "hygiene"),
        None,
    ),
    (
        "menu",
        ("menu", "dish", "dishes", "popular", "best seller", "bestseller", "speciality", "specialty", "item", "items"),
        ("dosa", "idli", "vada", "coffee", "biryani", "sambar", "chutney", "thali", "combo", "taste", "tasty"),
        "Positive",
    ),
    (
        "trends",
        ("trend", "trends", "over time", "recent", "lately", "month", "improving", "declining"),
        ("recent", "service", "food", "taste", "clean", "price", "good", "bad"),
        None,
    ),
    (
        "competitors",
        ("competitor", "competitors", "nearby", "compare", "comparison", "peers"),
        ("price", "service", "taste", "food", "ambience", "clean"),
        None,
    ),
]

_QUERY_CACHE_TTL_S = 120.0
_QUERY_CACHE_MAX_ENTRIES = 200
_query_cache: Dict[tuple, tuple] = {}


def _normalize_question(question: str) -> str:
    return re.sub(r"\s+", " ", (question or "").strip().lower())


def _format_answer_heading(question: str, language: str = "en", script_style: str = "native") -> str:
    cleaned = re.sub(r"\s+", " ", (question or "").strip())
    if len(cleaned) > 84:
        cleaned = cleaned[:81].rstrip() + "..."
    if language == "kn" and script_style == "native":
        return f"ಉತ್ತರ: {cleaned}" if cleaned else "ಉತ್ತರ"
    if language == "ta" and script_style == "native":
        return f"பதில்: {cleaned}" if cleaned else "பதில்"
    if language == "hi" and script_style == "native":
        return f"उत्तर: {cleaned}" if cleaned else "उत्तर"
    if language == "te" and script_style == "native":
        return f"సమాధానం: {cleaned}" if cleaned else "సమాధానం"
    return f"Answer: {cleaned}" if cleaned else "Answer"


class AssistantQueryIn(BaseModel):
    restaurant_id: Optional[int] = None
    question: str = Field(..., min_length=1, max_length=1000)
    language: str = Field(default="en", pattern="^(en|ta|hi|te|kn|auto)$")


class TtsRequestIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=600)
    lang: str = Field(default="kn", pattern="^(en|ta|hi|te|kn)$")


class AssistantSectionOut(BaseModel):
    heading: str
    body: str


class AssistantExcerptOut(BaseModel):
    id: str
    rating: str
    date: str = ""
    quote: str


class AssistantQueryOut(BaseModel):
    question: str
    restaurant_name: str
    latency: str
    hits: int
    total_reviews: int = 0
    sections: List[AssistantSectionOut]
    excerpts: List[AssistantExcerptOut]
    suggestions: List[str] = Field(default_factory=list)


def _try_groq_synthesis(
    restaurant_name: str,
    question: str,
    evidence: List[Review],
    language: str = "en",
    script_style: str = "native",
    context_summary: str = "",
) -> Optional[str]:
    """Delegate grounded review synthesis to the shared LLM client."""
    return synthesize_reviews(
        restaurant_name,
        question,
        evidence,
        language=language,
        script_style=script_style,
        context_summary=context_summary,
    )


_KANNADA_QUERY_HINTS = {
    "ಊಟ": "food",
    "ಆಹಾರ": "food",
    "ದೋಸೆ": "dosa",
    "ಮಸಾಲೆ ದೋಸೆ": "masala dosa",
    "ಇಡ್ಲಿ": "idli",
    "ವಡೆ": "vada",
    "ಕಾಫಿ": "coffee",
    "ಸಾಂಬಾರ್": "sambar",
    "ಚಟ್ನಿ": "chutney",
    "ಬಿರಿಯಾನಿ": "biryani",
    "ರುಚಿ": "taste",
    "ತಾಜಾ": "fresh",
    "ಶುಚಿ": "clean",
    "ಸ್ವಚ್ಛ": "clean",
    "ಸ್ವಚ್ಛತೆ": "clean",
    "ಶೌಚಾಲಯ": "washroom toilet",
    "ಸೇವೆ": "service",
    "ಸಿಬ್ಬಂದಿ": "staff",
    "ಬೆಲೆ": "price",
    "ದುಬಾರಿ": "expensive",
    "ಪಾರ್ಕಿಂಗ್": "parking",
    "ವೈಫೈ": "wifi",
    "ವಾತಾವರಣ": "ambience",
    "ಆಸನ": "seating",
    "ಇಷ್ಟ": "like love best",
    "ಪ್ರೀತಿ": "love",
    "ದೂರು": "complaint",
    "ಸಮಸ್ಯೆ": "problem",
    "ಕಾಯುವ": "wait",
    "ಕಾಯುವಿಕೆ": "wait",
    "ಚೆನ್ನಾಗಿ": "good",
    "ಕೆಟ್ಟ": "bad",
    "ಸುಧಾರಿಸ": "improve recommend",
    "ಸಲಹೆ": "recommend suggest",
    "ಪ್ರಚಾರ": "promote",
    "ಮೆನು": "menu dish",
    "ತಿಂಡಿ": "menu dish",
    "ಪ್ರತಿಸ್ಪರ್ಧಿ": "competitor compare",
    "ಟ್ರೆಂಡ್": "trend",
    "oota": "food",
    "ruchi": "taste",
    "shuchi": "clean",
    "seve": "service",
    "bele": "price",
    "samasye": "problem",
    "chennagide": "good",
    "salaha": "improve",
    # Tamil & Tanglish
    "உணவு": "food", "சுவை": "taste", "சேவை": "service", "விலை": "price",
    "சுத்தம்": "clean", "தாமதம்": "wait delay", "சிறந்த": "best", "மோசம்": "worst bad",
    "போட்டி": "competitor compare", "ஆஃபர்": "offer", "சலுகை": "offer", "ட்ரெண்ட்": "trend",
    "epdi": "how", "eppadi": "how", "irukku": "status", "iruku": "status",
    "nalla": "good best", "mosam": "bad worst", "romba": "very", "saapadu": "food",
    "kattanam": "price", "vilai": "price",
    # Hindi & Hinglish
    "खाना": "food", "स्वाद": "taste", "सेवा": "service", "कीमत": "price",
    "सफाई": "clean", "देरी": "wait delay", "खराब": "worst bad", "अच्छा": "good best",
    "ऑफर": "offer", "ट्रेंड": "trend", "प्रतिस्पर्धी": "competitor compare",
    "kaisa": "how", "kaise": "how", "kaisi": "how", "accha": "good", "achha": "good",
    "bura": "bad worst", "sabse": "best worst", "mehenga": "expensive price",
    "khana": "food", "swad": "taste", "batao": "tell show",
    # Telugu & Telugu-Roman
    "భోజనం": "food", "రుచి": "taste", "సర్వీస్": "service", "ధర": "price",
    "శుభ్రత": "clean", "ఆలస్యం": "wait delay", "చెడ్డ": "worst bad", "బాగుంది": "good best",
    "ఆఫర్": "offer", "ట్రెండ్": "trend", "పోటీ": "competitor compare",
    "ela": "how", "baagundi": "good", "bagundi": "good", "chedda": "bad worst",
    "manchi": "good best", "dhara": "price", "cheppu": "tell show",
}

_TANGLISH_MARKERS = (
    "epdi", "eppadi", "irukku", "iruku", "nalla", "romba", "sollu", "enna",
    "saapadu", "sapadu", "panna", "theriyuma", "kidaikuma", "mosam", "illa",
)
_HINGLISH_MARKERS = (
    "kaisa", "kaise", "kaisi", "kya", "hai", "hain", "nahi", "bahut", "accha",
    "achha", "batao", "dikhao", "sabse", "bura", "theek", "kitna", "kitne", "khana",
)
_TELUGU_ROMAN_MARKERS = (
    "ela", "undi", "unnayi", "unnaru", "emiti", "enti", "baagundi", "bagundi",
    "cheppu", "chupinchu", "ekkuva", "takkuva", "manchi", "chedda",
)
_KANGLISH_MARKERS = (
    "hege", "hegide", "tumba", "chennagi", "chennagide", "heli", "torsi",
    "oota", "samasye", "yavudu", "beku",
)


def _detect_question_language_and_style(question: str, requested_language: str) -> tuple[str, str]:
    q = question or ""
    if re.search(r"[\u0B80-\u0BFF]", q):
        return "ta", "native"
    if re.search(r"[\u0900-\u097F]", q):
        return "hi", "native"
    if re.search(r"[\u0C00-\u0C7F]", q):
        return "te", "native"
    if re.search(r"[\u0C80-\u0CFF]", q):
        return "kn", "native"

    tokens = set(re.findall(r"[a-z]+", q.lower()))
    if tokens.intersection(_TANGLISH_MARKERS):
        return "ta", "romanized"
    if tokens.intersection(_HINGLISH_MARKERS):
        return "hi", "romanized"
    if tokens.intersection(_TELUGU_ROMAN_MARKERS):
        return "te", "romanized"
    if tokens.intersection(_KANGLISH_MARKERS):
        return "kn", "romanized"

    if requested_language in ("en", "ta", "hi", "te", "kn"):
        return requested_language, "native"
    return "en", "native"


def _detect_question_language(question: str, requested_language: str) -> str:
    lang, _ = _detect_question_language_and_style(question, requested_language)
    return lang


def _matches_phrase(text: str, phrase: str) -> bool:
    return bool(re.search(rf"\b{re.escape(phrase)}\b", text))


def _expand_bilingual_query(question: str) -> str:
    lower = question.lower()
    extras = [eng for src, eng in _KANNADA_QUERY_HINTS.items() if src in lower]
    return f"{lower} {' '.join(extras)}".strip() if extras else lower


_PUBLIC_RATE_LIMIT_WINDOW_S = 60.0
_PUBLIC_RATE_LIMIT_MAX_REQUESTS = 20
_public_rate_buckets: Dict[str, List[float]] = defaultdict(list)


def _check_public_rate_limit(client_ip: str) -> None:
    now = time.monotonic()
    cutoff = now - _PUBLIC_RATE_LIMIT_WINDOW_S
    bucket = [ts for ts in _public_rate_buckets[client_ip] if ts > cutoff]
    if len(bucket) >= _PUBLIC_RATE_LIMIT_MAX_REQUESTS:
        _public_rate_buckets[client_ip] = bucket
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please wait a moment before asking Kalpana again.",
        )
    bucket.append(now)
    _public_rate_buckets[client_ip] = bucket


def _resolve_restaurant(
    db: Session,
    restaurant_id: Optional[int],
    question: str = "",
) -> Optional[Restaurant]:
    if restaurant_id is not None:
        return db.scalar(
            select(Restaurant).where(
                Restaurant.id == restaurant_id,
                Restaurant.slug.like("zomato-%"),
            )
        )

    q_lower = (question or "").lower().strip()
    if q_lower:
        candidates = db.scalars(
            select(Restaurant).where(Restaurant.slug.like("zomato-%"))
        ).all()
        # Exact substring match first (longest name wins)
        exact_matches = [
            r for r in candidates if len(r.name) >= 4 and r.name.lower() in q_lower
        ]
        if exact_matches:
            exact_matches.sort(key=lambda r: len(r.name), reverse=True)
            return exact_matches[0]

        # Fuzzy match for small spelling mistakes
        best_score = 0
        best_rest = None
        for r in candidates:
            if len(r.name) < 5:
                continue
            score = fuzz.partial_ratio(r.name.lower(), q_lower)
            if score > best_score:
                best_score = score
                best_rest = r
        if best_rest is not None and best_score >= 86:
            return best_rest

    return db.scalar(
        select(Restaurant)
        .where(Restaurant.slug.like("zomato-%"), Restaurant.name.ilike("Mane Thindi"))
        .order_by(Restaurant.id.asc())
    ) or db.scalar(
        select(Restaurant)
        .where(Restaurant.slug.like("zomato-%"))
        .order_by(Restaurant.id.asc())
    )


_SMALL_TALK_NAME = (
    "your name", "who are you", "what's your name", "whats your name",
    "பெயர்", "peyar", "peru", "naam", "नाम", "పేరు", "ಹೆಸರು", "hesaru",
)
_SMALL_TALK_PURPOSE = (
    "why are you here", "what do you do", "what can you do", "how can you help",
    "என்ன செய்வ", "உதவி", "காரணம்", "ஏன் இங்கே", "இங்கே ஏன்", "क्यों", "क्या कर", "मदद", "ఎందుకు", "ఏమి చేయ", "ಸಹಾಯ", "ಯಾಕೆ", "enu maad",
)
_SMALL_TALK_GREET = (
    "hi", "hello", "hey", "vanakkam", "வணக்கம்", "namaste", "नमस्ते",
    "namaskaram", "నమస్కారం", "namaskara", "ನಮಸ್ಕಾರ", "how are you",
    "எப்படி இருக்க", "eppadi irukke", "kaise ho", "कैसे हो", "ela unnavu", "ఎలా ఉన్నావు", "hegiddiya", "ಹೇಗಿದ್ದೀಯಾ",
)
_SMALL_TALK_THANKS = (
    "thanks", "thank you", "nandri", "நன்றி", "dhanyavaad", "धन्यवाद", "shukriya",
    "dhanyavaadalu", "ధన్యవాదాలు", "dhanyavaadagalu", "ಧನ್ಯವಾದ",
)

_SMALL_TALK_REPLIES: Dict[str, Dict[str, str]] = {
    "name": {
        "en": "I'm Kalpana, your friendly ReviewIntel restaurant analytics assistant! Ask me anything about {rest}'s ratings, reviews, or competitors. ✨",
        "ta": "என் பெயர் கல்பனா! நான் ReviewIntel-இன் உணவக பகுப்பாய்வு உதவியாளர். {rest} பற்றிய மதிப்பீடுகள், விமர்சனங்கள் மற்றும் போட்டியாளர்கள் பற்றி எதுவும் கேளுங்கள். ✨",
        "hi": "मेरा नाम कल्पना है! मैं ReviewIntel की आपकी रेस्टोरेंट एनालिटिक्स असिस्टेंट हूँ। {rest} की रेटिंग, रिव्यू या प्रतिस्पर्धियों के बारे में कुछ भी पूछें। ✨",
        "te": "నా పేరు కల్పన! నేను ReviewIntel రెస్టారెంట్ అనలిటిక్స్ అసిస్టెంట్‌ను. {rest} రేటింగ్‌లు, రివ్యూలు లేదా పోటీదారుల గురించి ఏదైనా అడగండి. ✨",
        "kn": "ನನ್ನ ಹೆಸರು ಕಲ್ಪನಾ! ನಾನು ReviewIntel ನ ರೆಸ್ಟೋರೆಂಟ್ ಅನಾಲಿಟಿಕ್ಸ್ ಸಹಾಯಕಿ. {rest} ಬಗ್ಗೆ ರೇಟಿಂಗ್, ವಿಮರ್ಶೆಗಳು ಅಥವಾ ಪ್ರತಿಸ್ಪರ್ಧಿಗಳ ಕುರಿತು ಏನನ್ನಾದರೂ ಕೇಳಿ. ✨",
    },
    "purpose": {
        "en": "I'm here to help you grow {rest}! I turn your real customer reviews into clear insights on ratings, complaints, menu favorites, offers, and local competitors. 🌟",
        "ta": "{rest} உணவகத்தை வளர்க்க உதவவே நான் இங்கே இருக்கிறேன்! வாடிக்கையாளர் மதிப்புரைகளிலிருந்து மதிப்பீடுகள், புகார்கள், சலுகைகள் மற்றும் போட்டியாளர் தகவல்களை எளிதாகத் தருவேன். 🌟",
        "hi": "मैं {rest} को आगे बढ़ाने में आपकी मदद करने के लिए यहाँ हूँ! मैं ग्राहकों के रिव्यू से रेटिंग, शिकायतें, ऑफर और प्रतिस्पर्धियों की सटीक जानकारी देती हूँ। 🌟",
        "te": "{rest} ను అభివృద్ధి చేయడంలో మీకు సహాయం చేయడానికే నేను ఇక్కడ ఉన్నాను! కస్టమర్ రివ్యూల నుండి రేటింగ్‌లు, ఫిర్యాదులు, ఆఫర్లు మరియు పోటీదారుల వివరాలను స్పష్టంగా అందిస్తాను. 🌟",
        "kn": "{rest} ಅನ್ನು ಬೆಳೆಸಲು ನಿಮಗೆ ಸಹಾಯ ಮಾಡಲೆಂದೇ ನಾನು ಇಲ್ಲಿದ್ದೇನೆ! ಗ್ರಾಹಕರ ವಿಮರ್ಶೆಗಳಿಂದ ರೇಟಿಂಗ್, ದೂರುಗಳು, ಆಫರ್‌ಗಳು ಮತ್ತು ಪ್ರತಿಸ್ಪರ್ಧಿಗಳ ಸ್ಪಷ್ಟ ಮಾಹಿತಿಯನ್ನು ನೀಡುತ್ತೇನೆ. 🌟",
    },
    "greet": {
        "en": "Hello! I'm doing great and ready to help with {rest}. What would you like to check today—ratings, reviews, or competitors? 😊",
        "ta": "வணக்கம்! நான் நலமாக இருக்கிறேன். {rest} பற்றிய மதிப்பீடு, விமர்சனங்கள் அல்லது போட்டியாளர்கள் எதைப் பார்க்க விரும்புகிறீர்கள்? 😊",
        "hi": "नमस्ते! मैं बिल्कुल ठीक हूँ और {rest} के लिए तैयार हूँ। आज आप रेटिंग, रिव्यू या प्रतिस्पर्धियों में से क्या देखना चाहेंगे? 😊",
        "te": "నమస్కారం! నేను చాలా బాగున్నాను. {rest} రేటింగ్‌లు, రివ్యూలు లేదా పోటీదారులలో ఈరోజు ఏది చూడాలనుకుంటున్నారు? 😊",
        "kn": "ನಮಸ್ಕಾರ! ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ. {rest} ರೇಟಿಂಗ್, ವಿಮರ್ಶೆಗಳು ಅಥವಾ ಪ್ರತಿಸ್ಪರ್ಧಿಗಳಲ್ಲಿ ಇಂದು ಏನನ್ನು ನೋಡಲು ಇಷ್ಟಪಡುತ್ತೀರಿ? 😊",
    },
    "thanks": {
        "en": "You're very welcome! Let me know anytime you want fresh insights for {rest}. 💛",
        "ta": "மிக்க நன்றி! {rest} பற்றிய புதிய தகவல்கள் எப்போது வேண்டுமானாலும் என்னிடம் கேளுங்கள். 💛",
        "hi": "आपका बहुत स्वागत है! {rest} के लिए जब भी नई जानकारी चाहिए हो, बेझिझक पूछें। 💛",
        "te": "మీకు ధన్యవాదాలు! {rest} గురించి ఎప్పుడు కొత్త వివరాలు కావాలన్నా నన్ను అడగండి. 💛",
        "kn": "ತುಂಬಾ ಧನ್ಯವಾದಗಳು! {rest} ಬಗ್ಗೆ ಯಾವುದೇ ಹೊಸ ಮಾಹಿತಿ ಬೇಕಾದರೂ ನನ್ನನ್ನು ಕೇಳಿ. 💛",
    },
    "unclear": {
        "en": "I didn't quite catch that, sorry! Try asking about {rest}'s average rating, worst reviews, offers, or nearby competitors. 😊",
        "ta": "மன்னிக்கவும், அது எனக்குச் சரியாகப் புரியவில்லை! {rest} மதிப்பீடு, புகார்கள், சலுகைகள் அல்லது போட்டியாளர்கள் பற்றி கேட்டுப் பாருங்கள். 😊",
        "hi": "माफ़ कीजिए, मैं ठीक से समझ नहीं पाई! कृपया {rest} की रेटिंग, शिकायतें, ऑफर या प्रतिस्पर्धियों के बारे में पूछें। 😊",
        "te": "క్షమించండి, నాకు సరిగ్గా అర్థం కాలేదు! {rest} రేటింగ్, ఫిర్యాదులు, ఆఫర్లు లేదా పోటీదారుల గురించి అడిగి చూడండి. 😊",
        "kn": "ಕ್ಷಮಿಸಿ, ನನಗೆ ಅದು ಸರಿಯಾಗಿ ಅರ್ಥವಾಗಲಿಲ್ಲ! {rest} ರೇಟಿಂಗ್, ದೂರುಗಳು, ಆಫರ್‌ಗಳು ಅಥವಾ ಪ್ರತಿಸ್ಪರ್ಧಿಗಳ ಬಗ್ಗೆ ಕೇಳಿ ನೋಡಿ. 😊",
    },
}


def _is_gibberish(text: str) -> bool:
    s = (text or "").strip()
    if len(s) <= 2:
        return True
    # Only check ASCII gibberish (Indic Unicode scripts have their own vowels/marks)
    if re.search(r"[\u0900-\u0DFF]", s):
        return False
    letters = re.findall(r"[a-zA-Z]+", s)
    if not letters:
        return True
    joined = "".join(letters).lower()
    if len(joined) >= 6 and not re.search(r"[aeiouy]", joined):
        return True
    # Keyboard mash like "asdfghjkl", "qwertyuiop", or repeated chars "aaaaaa"
    if re.search(r"(.)\1{4,}", joined):
        return True
    if len(letters) == 1 and len(joined) >= 7 and any(
        sub in joined for sub in ("asdf", "qwer", "zxcv", "hjkl")
    ):
        return True
    return False


_SONG_KEYWORDS = (
    "sing", "song", "samantha", "tune", "music", "melody", "lyrics",
    "paattu", "பாட்டு", "பாடு", "gaana", "गाना", "गीत", "गाओ",
    "paata", "పాట", "పాడు", "haadu", "ಹಾಡು", "ಹಾಡು ಹೇಳು",
)
_JOKE_KEYWORDS = (
    "joke", "funny", "laugh", "comedy", "நகைச்சுவை", "ஜோக்",
    "चुटकुला", "जोक", "हँसा", "జోక్", "హాస్యం", "ಜೋಕ್", "ಹಾಸ್ಯ",
)
_POEM_STORY_KEYWORDS = (
    "riddle", "poem", "story", "quote", "கவிதை", "கதை", "புதிர்",
    "कविता", "कहानी", "पहेली", "కవిత", "కథ", "పొడుపుకథ", "ಕವಿತೆ", "ಕಥೆ", "ಒಗಟು",
)
_ANALYTICS_KEYWORDS = (
    "review", "reviews", "rating", "ratings", "star", "stars", "score",
    "customer", "customers", "guest", "guests", "feedback", "restaurant",
    "sentiment", "positive", "negative", "neutral", "food", "taste", "dish",
    "menu", "dosa", "idli", "vada", "coffee", "biryani", "service", "staff",
    "wait", "waiting", "delay", "price", "cost", "expensive", "clean",
    "hygiene", "ambience", "ambiance", "delivery", "offer", "offers", "discount",
    "competitor", "competitors", "compare", "trend", "trends", "complain", "complaint",
    "complaints", "worst", "best", "like", "popular", "quality", "improve", "recommend",
    "summary", "report", "health", "mane thindi", "udupi", "mtr", "ctr",
    # Indic & Romanized analytics terms
    "மதிப்பீடு", "மதிப்புரை", "புகார்", "சலுகை", "போட்டி", "ட்ரெண்ட்", "உணவு", "சுவை", "சேவை",
    "रेटिंग", "रिव्यू", "शिकायत", "ऑफर", "प्रतिस्पर्धी", "ट्रेंड", "खाना", "स्वाद", "सेवा",
    "రేటింగ్", "రివ్యూ", "ఫిర్యాదు", "ఆఫర్", "పోటీ", "ట్రెండ్", "భోజనం", "రుచి", "సర్వీస్",
    "ರೇಟಿಂಗ್", "ವಿಮರ್ಶೆ", "ದೂರು", "ಆಫರ್", "ಪ್ರತಿಸ್ಪರ್ಧಿ", "ಟ್ರೆಂಡ್", "ಊಟ", "ರುಚಿ", "ಸೇವೆ",
    "epdi", "eppadi", "irukku", "kaisa", "kaise", "ela", "unnayi", "hege", "hegide",
)

_ENTERTAINMENT_REPLIES: Dict[str, Dict[str, str]] = {
    "song": {
        "en": (
            "I can't sing the real copyrighted lyrics, but I'm a big fan too! Here's a little original tune I made just for {rest}: 🎶\n\n"
            "Warm plates glowing in the evening light,\n"
            "Freshly brewed coffee and a crispy bite,\n"
            "Happy guests smiling at every table row,\n"
            "Five-star memories help {rest} grow!\n\n"
            "Want me to check your latest reviews now?"
        ),
        "ta": (
            "உண்மையான பாடல் வரிகளை நான் பாட முடியாது, ஆனால் நானும் பெரிய ரசிகைதான்! {rest} உணவகத்திற்காக ஒரு குட்டி பாடல் இதோ: 🎶\n\n"
            "சூடான தோசையும் மணம் வீசும் காபியும்,\n"
            "சிரிக்கும் முகங்களும் சுவையான உணவும்,\n"
            "நல்ல விமர்சனம் தினமும் சேரட்டும்,\n"
            "{rest} புகழ் எங்கும் பரவட்டும்!\n\n"
            "இப்போது உங்கள் சமீபத்திய மதிப்புரைகளைப் பார்க்கலாமா?"
        ),
        "hi": (
            "मैं असली कॉपीराइट गीत नहीं गा सकती, पर मैं भी बड़ी फैन हूँ! {rest} के लिए मेरी तरफ़ से एक छोटी सी धुन: 🎶\n\n"
            "गरमा-गरम स्वाद और खुशबू की बहार,\n"
            "मुस्कुराते मेहमान और बढ़ता प्यार,\n"
            "हर टेबल पर गूँजे तारीफ़ों का शोर,\n"
            "पाँच-सितारा बने {rest} हर ओर!\n\n"
            "क्या मैं अब आपके ताज़ा रिव्यू देखूँ?"
        ),
        "te": (
            "అసలు పాట సాహిత్యం నేను పాడలేను కానీ, నేను కూడా పెద్ద అభిమానినే! {rest} కోసం నా చిన్న ఒరిజినల్ పాట ఇదిగో: 🎶\n\n"
            "వేడి వేడి రుచులు, సువాసనల జల్లు,\n"
            "నవ్వుతున్న అతిథులు, ఆనందపు కల్లు,\n"
            "ప్రతి టేబుల్ వద్ద మంచి మాటలెన్నో,\n"
            "{rest} పేరు ఎప్పుడూ వెలగాలెన్నో!\n\n"
            "ఇప్పుడు మీ తాజా రివ్యూలను చూడమంటారా?"
        ),
        "kn": (
            "ನಿಜವಾದ ಹಾಡಿನ ಸಾಹಿತ್ಯವನ್ನು ನಾನು ಹಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ, ಆದರೆ ನಾನೂ ದೊಡ್ಡ ಅಭಿಮಾನಿ! {rest} ಗಾಗಿ ನನ್ನದೇ ಒಂದು ಪುಟ್ಟ ಹಾಡು ಇಲ್ಲಿದೆ: 🎶\n\n"
            "ಬಿಸಿ ಬಿಸಿ ತಿಂಡಿ, ಘಮಘಮಿಸುವ ಕಾಫಿ,\n"
            "ನಗುತ್ತಿರುವ ಅತಿಥಿಗಳ ಮನಸ್ಸು ಖುಷಿ,\n"
            "ಪ್ರತಿ ಟೇಬಲ್‌ನಲ್ಲೂ ಒಳ್ಳೆಯ ಮಾತಿನ ಸವಿ,\n"
            "{rest} ಕೀರ್ತಿ ದಿನವೂ ಬೆಳೆಯಲಿ!\n\n"
            "ಈಗ ನಿಮ್ಮ ಇತ್ತೀಚಿನ ವಿಮರ್ಶೆಗಳನ್ನು ನೋಡೋಣವೇ?"
        ),
    },
    "joke": {
        "en": (
            "Why did the masala dosa apply for a job at {rest}? Because it wanted to be on a roll! 😄\n\n"
            "Want me to check your latest reviews now?"
        ),
        "ta": (
            "{rest} உணவகத்தில் மசாலா தோசை ஏன் எப்போதும் சிரித்துக் கொண்டே இருக்கிறது? ஏனென்றால் அதற்கு நிறைய 5-ஸ்டார் ரசிகர்கள் இருக்கிறார்கள்! 😄\n\n"
            "இப்போது உங்கள் சமீபத்திய மதிப்புரைகளைப் பார்க்கலாமா?"
        ),
        "hi": (
            "{rest} में मसाला डोसा हमेशा इतना खुश क्यों रहता है? क्योंकि हर ग्राहक उसे 5-स्टार मुस्कान देता है! 😄\n\n"
            "क्या मैं अब आपके ताज़ा रिव्यू देखूँ?"
        ),
        "te": (
            "{rest} లో మసాలా దోస ఎప్పుడూ ఎందుకు నవ్వుతూ ఉంటుంది? ఎందుకంటే దానికి 5-స్టార్ అభిమానులు ఎక్కువ కదా! 😄\n\n"
            "ఇప్పుడు మీ తాజా రివ్యూలను చూడమంటారా?"
        ),
        "kn": (
            "{rest} ನಲ್ಲಿ ಮಸಾಲೆ ದೋಸೆ ಯಾವಾಗಲೂ ಯಾಕೆ ನಗುತ್ತಿರುತ್ತದೆ? ಯಾಕೆಂದರೆ ಅದಕ್ಕೆ 5-ಸ್ಟಾರ್ ಅಭಿಮಾನಿಗಳು ಜಾಸ್ತಿ! 😄\n\n"
            "ಈಗ ನಿಮ್ಮ ಇತ್ತೀಚಿನ ವಿಮರ್ಶೆಗಳನ್ನು ನೋಡೋಣವೇ?"
        ),
    },
    "poem": {
        "en": (
            "Here's a quick restaurant riddle for {rest}: What has a golden crust, makes every morning bright, and earns 5-star reviews? A crispy masala dosa! ✨\n\n"
            "Want me to check your latest reviews now?"
        ),
        "ta": (
            "{rest}-க்கான ஒரு குட்டி கவிதை: சூடான சுவையும், அன்பான சேவையும், மகிழ்ச்சியான வாடிக்கையாளர்களும் சேரும்போது ஒவ்வொரு நாளும் ஒரு திருவிழாதான்! ✨\n\n"
            "இப்போது உங்கள் சமீபத்திய மதிப்புரைகளைப் பார்க்கலாமா?"
        ),
        "hi": (
            "{rest} के लिए एक छोटी सी कविता: जब गरम स्वाद और प्यार भरी सेवा मिल जाए, तो हर ग्राहक मुस्कुराता हुआ वापस आए! ✨\n\n"
            "क्या मैं अब आपके ताज़ा रिव्यू देखूँ?"
        ),
        "te": (
            "{rest} కోసం ఒక చిన్న కవిత: మంచి రుచి, చిరునవ్వుతో కూడిన సేవ కలిస్తే ప్రతి కస్టమర్ ఆనందంగా తిరిగి వస్తారు! ✨\n\n"
            "ఇప్పుడు మీ తాజా రివ్యూలను చూడమంటారా?"
        ),
        "kn": (
            "{rest} ಗಾಗಿ ಒಂದು ಪುಟ್ಟ ಕವಿತೆ: ರುಚಿಯಾದ ಆಹಾರ ಮತ್ತು ಪ್ರೀತಿಯ ಸೇವೆ ಸೇರಿದಾಗ, ಪ್ರತಿಯೊಬ್ಬ ಗ್ರಾಹಕರೂ ನಗುತ್ತಾ ಮರಳಿ ಬರುತ್ತಾರೆ! ✨\n\n"
            "ಈಗ ನಿಮ್ಮ ಇತ್ತೀಚಿನ ವಿಮರ್ಶೆಗಳನ್ನು ನೋಡೋಣವೇ?"
        ),
    },
}

_GENERAL_OFFTOPIC_REPLIES: Dict[str, str] = {
    "en": "That's a fun question outside restaurant analytics, and I'm always happy to chat! Whenever you're ready, I can check {rest}'s ratings, worst reviews, offers, or nearby competitors. 😊",
    "ta": "அது உணவக பகுப்பாய்விற்கு அப்பாற்பட்ட சுவாரஸ்யமான கேள்வி! உங்களுக்குத் தேவைப்படும்போது {rest} மதிப்பீடுகள், புகார்கள், சலுகைகள் அல்லது போட்டியாளர்களை நான் உடனே காட்டத் தயாராக இருக்கிறேன். 😊",
    "hi": "यह रेस्टोरेंट एनालिटिक्स से बाहर का एक दिलचस्प सवाल है! जब भी आप चाहें, मैं {rest} की रेटिंग, शिकायतें, ऑफर या प्रतिस्पर्धियों की जानकारी तुरंत दिखा सकती हूँ। 😊",
    "te": "ఇది రెస్టారెంట్ అనలిటిక్స్‌కు వెలుపల ఉన్న ఆసక్తికరమైన ప్రశ్న! మీరు ఎప్పుడు కోరుకున్నా {rest} రేటింగ్‌లు, ఫిర్యాదులు, ఆఫర్లు లేదా పోటీదారుల వివరాలు చూపించడానికి నేను సిద్ధంగా ఉన్నాను. 😊",
    "kn": "ಇದು ರೆಸ್ಟೋರೆಂಟ್ ಅನಾಲಿಟಿಕ್ಸ್‌ನ ಹೊರಗಿನ ಆಸಕ್ತಿದಾಯಕ ಪ್ರಶ್ನೆ! ನಿಮಗೆ ಬೇಕಾದಾಗ {rest} ರೇಟಿಂಗ್, ದೂರುಗಳು, ಆಫರ್‌ಗಳು ಅಥವಾ ಪ್ರತಿಸ್ಪರ್ಧಿಗಳ ಮಾಹಿತಿಯನ್ನು ತೋರಿಸಲು ನಾನು ಸಿದ್ಧಳಿದ್ದೇನೆ. 😊",
}

_SUGGESTION_CHIPS: Dict[str, List[str]] = {
    "en": ["What is my rating?", "Show worst reviews", "Who are my competitors?"],
    "ta": ["என் மதிப்பீடு என்ன?", "மோசமான மதிப்புரைகள் காட்டு", "போட்டியாளர்கள் யார்?"],
    "hi": ["मेरी रेटिंग क्या है?", "सबसे खराब रिव्यू दिखाओ", "प्रतिस्पर्धी कौन हैं?"],
    "te": ["నా రేటింగ్ ఎంత?", "చెడ్డ రివ్యూలు చూపించు", "పోటీదారులు ఎవరు?"],
    "kn": ["ನನ್ನ ರೇಟಿಂಗ್ ಎಷ್ಟು?", "ಕೆಟ್ಟ ವಿಮರ್ಶೆಗಳು ತೋರಿಸು", "ಪ್ರತಿಸ್ಪರ್ಧಿಗಳು ಯಾರು?"],
}


def _classify_intent(question: str, restaurant_name: str) -> str:
    q_low = (question or "").strip().lower()
    if any(k in q_low for k in _SMALL_TALK_NAME):
        return "small_talk_name"
    if any(k in q_low for k in _SMALL_TALK_PURPOSE):
        return "small_talk_purpose"
    if any(k in q_low for k in _SMALL_TALK_THANKS):
        return "small_talk_thanks"
    if q_low in _SMALL_TALK_GREET or any(
        re.search(rf"(^|\s){re.escape(g)}(\s|[!?.]|$)", q_low) for g in _SMALL_TALK_GREET if len(g) >= 2
    ):
        return "small_talk_greet"
    if any(k in q_low for k in _SONG_KEYWORDS):
        return "entertainment_song"
    if any(k in q_low for k in _JOKE_KEYWORDS):
        return "entertainment_joke"
    if any(k in q_low for k in _POEM_STORY_KEYWORDS):
        return "entertainment_poem"
    if _is_gibberish(question):
        return "unclear"
    rest_tokens = [tok for tok in (restaurant_name or "").lower().split() if len(tok) >= 4]
    if any(k in q_low for k in _ANALYTICS_KEYWORDS) or any(rt in q_low for rt in rest_tokens):
        return "restaurant_analytics"
    return "general_offtopic"


def _match_non_analytics_intent(
    question: str,
    restaurant_name: str,
    language: str,
) -> Optional[tuple[str, List[str]]]:
    intent = _classify_intent(question, restaurant_name)
    chips = _SUGGESTION_CHIPS.get(language, _SUGGESTION_CHIPS["en"])
    if intent == "small_talk_name":
        return _SMALL_TALK_REPLIES["name"].get(language, _SMALL_TALK_REPLIES["name"]["en"]).format(rest=restaurant_name), chips
    if intent == "small_talk_purpose":
        return _SMALL_TALK_REPLIES["purpose"].get(language, _SMALL_TALK_REPLIES["purpose"]["en"]).format(rest=restaurant_name), chips
    if intent == "small_talk_thanks":
        return _SMALL_TALK_REPLIES["thanks"].get(language, _SMALL_TALK_REPLIES["thanks"]["en"]).format(rest=restaurant_name), chips
    if intent == "small_talk_greet":
        return _SMALL_TALK_REPLIES["greet"].get(language, _SMALL_TALK_REPLIES["greet"]["en"]).format(rest=restaurant_name), chips
    if intent == "entertainment_song":
        return _ENTERTAINMENT_REPLIES["song"].get(language, _ENTERTAINMENT_REPLIES["song"]["en"]).format(rest=restaurant_name), chips
    if intent == "entertainment_joke":
        return _ENTERTAINMENT_REPLIES["joke"].get(language, _ENTERTAINMENT_REPLIES["joke"]["en"]).format(rest=restaurant_name), chips
    if intent == "entertainment_poem":
        return _ENTERTAINMENT_REPLIES["poem"].get(language, _ENTERTAINMENT_REPLIES["poem"]["en"]).format(rest=restaurant_name), chips
    if intent == "unclear":
        return _SMALL_TALK_REPLIES["unclear"].get(language, _SMALL_TALK_REPLIES["unclear"]["en"]).format(rest=restaurant_name), chips
    if intent == "general_offtopic":
        return _GENERAL_OFFTOPIC_REPLIES.get(language, _GENERAL_OFFTOPIC_REPLIES["en"]).format(rest=restaurant_name), chips
    return None


def _execute_assistant_query(
    db: Session,
    restaurant: Restaurant,
    question: str,
    t0: float,
    language: str = "en",
) -> AssistantQueryOut:
    language, script_style = _detect_question_language_and_style(question, language)
    non_analytics = _match_non_analytics_intent(question, restaurant.short_name, language)
    if non_analytics:
        reply_text, chips = non_analytics
        elapsed_ms = max(1, round((time.perf_counter() - t0) * 1000))
        return AssistantQueryOut(
            question=question,
            restaurant_name=restaurant.short_name,
            latency=f"{elapsed_ms}ms",
            hits=0,
            total_reviews=0,
            sections=[
                AssistantSectionOut(
                    heading=_format_answer_heading(question, language=language, script_style=script_style),
                    body=reply_text,
                )
            ],
            excerpts=[],
            suggestions=chips,
        )
    norm_q = _normalize_question(question)
    cache_key = (restaurant.id, norm_q, language, script_style)
    now_mono = time.monotonic()
    cached_entry = _query_cache.get(cache_key)
    if cached_entry is not None:
        expires_at, cached_payload = cached_entry
        if now_mono < expires_at:
            elapsed_ms = max(1, round((time.perf_counter() - t0) * 1000))
            return AssistantQueryOut(
                question=question,
                restaurant_name=cached_payload.restaurant_name,
                latency=f"{elapsed_ms}ms",
                hits=cached_payload.hits,
                sections=cached_payload.sections,
                excerpts=cached_payload.excerpts,
            )
        _query_cache.pop(cache_key, None)

    reviews = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail))
            .where(*scoped_review_filters(restaurant.id))
            .order_by(Review.id.desc())
        )
        .unique()
        .all()
    )

    if language == "en" and is_health_advisor_question(question):
        adv = answer_health_question(db=db, restaurant=restaurant, question=question)
        ev_txt = "\n".join(
            f"- [{q['review_code']} | {q['rating']}★] \"{q['quote']}\""
            for q in adv.get("customer_evidence", [])
        ) or "No direct customer quotes retrieved."
        sections = [
            AssistantSectionOut(heading="Direct Answer", body=adv["direct_answer"]),
            AssistantSectionOut(heading="Customer Evidence", body=ev_txt),
        ]
        if adv.get("competitor_data"):
            sections.append(AssistantSectionOut(heading="Competitor Data", body=adv["competitor_data"]))
        sections.append(
            AssistantSectionOut(
                heading="AI Assumptions",
                body="\n".join(f"- {a}" for a in (adv.get("assumptions") or [])) or "No assumptions recorded.",
            )
        )
        sections.append(
            AssistantSectionOut(
                heading="AI Suggestions",
                body="\n".join(f"- {s}" for s in (adv.get("ai_suggestions") or [])) or "No suggestions available.",
            )
        )
        if adv.get("not_enough_data"):
            sections.append(
                AssistantSectionOut(heading="Data Note", body=adv.get("not_enough_data_note", "Not enough data."))
            )
        excerpts = [
            AssistantExcerptOut(
                id=q["review_code"],
                rating=f"{q['rating']:.1f}★",
                date="",
                quote=q["quote"],
            )
            for q in adv.get("customer_evidence", [])
        ]
        elapsed_ms = max(1, round((time.perf_counter() - t0) * 1000))
        return AssistantQueryOut(
            question=question,
            restaurant_name=restaurant.short_name,
            latency=f"{elapsed_ms}ms",
            hits=len(adv.get("review_ids", [])),
            total_reviews=len(reviews),
            sections=sections,
            excerpts=excerpts,
        )

    if language == "en" and is_ambience_question(question):
        amb = answer_ambience_question(db=db, restaurant=restaurant, question=question)
        said = amb["what_customers_said"]
        quotes_txt = "\n".join(
            f"- [{q['review_code']} | {q['sentiment']}] \"{q['quote']}\""
            for q in said.get("quotes", [])
        ) or "No matching customer quotes found."
        sections = [
            AssistantSectionOut(heading="Direct Answer", body=amb["direct_answer"]),
            AssistantSectionOut(
                heading="What Customers Said",
                body=f"{said['total_mentions']} matching mentions ({said['positive_count']} positive, {said['negative_count']} negative).\n{quotes_txt}",
            ),
            AssistantSectionOut(heading="AI Suggestion", body=amb["ai_suggestion"]),
        ]
        if amb.get("not_enough_data"):
            sections.append(
                AssistantSectionOut(heading="Data Note", body=amb.get("not_enough_data_note", "Not enough data."))
            )
        excerpts = [
            AssistantExcerptOut(
                id=q["review_code"],
                rating=f"{q['rating']:.1f}★",
                date=q.get("review_date") or "",
                quote=q["quote"],
            )
            for q in said.get("quotes", [])
        ]
        elapsed_ms = max(1, round((time.perf_counter() - t0) * 1000))
        return AssistantQueryOut(
            question=question,
            restaurant_name=restaurant.short_name,
            latency=f"{elapsed_ms}ms",
            hits=said["total_mentions"],
            total_reviews=len(reviews),
            sections=sections,
            excerpts=excerpts,
        )

    if not reviews:
        elapsed_ms = max(1, round((time.perf_counter() - t0) * 1000))
        return AssistantQueryOut(
            question=question,
            restaurant_name=restaurant.short_name,
            latency=f"{elapsed_ms}ms",
            hits=0,
            sections=[
                AssistantSectionOut(
                    heading="ವಿಮರ್ಶೆಗಳು ಲಭ್ಯವಿಲ್ಲ" if language == "kn" else "No reviews available",
                    body=(
                        "ಈ ರೆಸ್ಟೋರೆಂಟ್‌ಗೆ ಯಾವುದೇ ವಿಮರ್ಶೆಗಳು ಲಭ್ಯವಿಲ್ಲ."
                        if language == "kn"
                        else "No reviews available for this restaurant."
                    ),
                )
            ],
            excerpts=[],
        )

    q_lower = _expand_bilingual_query(question)
    tokens = [
        w
        for w in re.findall(r"[a-z0-9]+", q_lower)
        if len(w) > 2 and w not in STOPWORDS
    ]
    kn_tokens = [
        w
        for w in re.findall(r"[\u0C80-\u0CFF]+", question or "")
        if len(w) >= 2 and not any(hint in w for hint in _KANNADA_QUERY_HINTS)
    ]

    target_aspects = [
        asp
        for asp, kws in ASPECT_KEYWORDS.items()
        if _matches_phrase(q_lower, asp.lower()) or any(_matches_phrase(q_lower, kw) for kw in kws)
    ]

    matched_intents = []
    expanded_keywords = set()
    preferred_sentiment: Optional[str] = None
    for intent_name, triggers, expansions, pref_sent in _INTENT_RULES:
        if any(_matches_phrase(q_lower, tr) for tr in triggers):
            matched_intents.append(intent_name)
            expanded_keywords.update(expansions)
            if pref_sent and preferred_sentiment is None:
                preferred_sentiment = pref_sent

    asking_problems = "complaints" in matched_intents or any(
        w in q_lower for w in ("problem", "complain", "issue", "worst", "bad", "negative", "solve", "improve")
    )
    asking_praise = "retention" in matched_intents or "festival" in matched_intents or any(
        w in q_lower for w in ("appreciate", "best", "good", "positive", "love", "like", "dish", "favorite", "favourite")
    )
    is_broad_question = (
        bool(matched_intents)
        or asking_problems
        or asking_praise
        or (len(tokens) == 0 and len(kn_tokens) == 0)
    )

    scored = []
    for r in reviews:
        text_lower = r.review_text.lower()
        score = 0.0
        for tok in tokens:
            if tok in text_lower:
                score += 3.0
        for kw in expanded_keywords:
            if kw in text_lower:
                score += 2.2
        for asp in target_aspects:
            if asp in (r.aspects or []):
                score += 2.8
        if preferred_sentiment == "Negative" and r.sentiment == "Negative":
            score += 2.4
        elif preferred_sentiment == "Positive" and r.sentiment == "Positive":
            score += 2.0
        elif asking_problems and r.sentiment == "Negative":
            score += 1.8
        elif asking_praise and r.sentiment == "Positive":
            score += 1.5
        if score > 0:
            scored.append((score, r))

    scored.sort(key=lambda item: (item[0], item[1].id), reverse=True)
    matched = [r for _, r in scored]

    # Gather restaurant-wide real data context
    all_total = len(reviews)
    all_avg_rating = (
        round(sum(r.rating_detail.overall_rating if r.rating_detail else 3.0 for r in reviews) / all_total, 1)
        if all_total
        else 0.0
    )
    all_pos = sum(1 for r in reviews if r.sentiment == "Positive")
    all_neg = sum(1 for r in reviews if r.sentiment == "Negative")
    all_pos_pct = round((all_pos / all_total) * 100) if all_total else 0
    all_neg_pct = round((all_neg / all_total) * 100) if all_total else 0

    pos_theme_counter = Counter()
    neg_theme_counter = Counter()
    for r in reviews:
        for asp in r.aspects or []:
            if r.sentiment == "Positive":
                pos_theme_counter[asp] += 1
            elif r.sentiment == "Negative":
                neg_theme_counter[asp] += 1
    top_pos_themes = [f"{a} ({c})" for a, c in pos_theme_counter.most_common(3)]
    top_neg_themes = [f"{a} ({c})" for a, c in neg_theme_counter.most_common(3)]
    top_pos_label = ", ".join(top_pos_themes) if top_pos_themes else "Food Quality & Taste"
    top_neg_label = ", ".join(top_neg_themes) if top_neg_themes else "Service & Cleanliness"

    if not matched and not is_broad_question:
        elapsed_ms = max(1, round((time.perf_counter() - t0) * 1000))
        headings = {
            "kn": "ವಿಮರ್ಶೆಗಳಲ್ಲಿ ಉಲ್ಲೇಖವಿಲ್ಲ",
            "ta": "மதிப்புரைகளில் நேரடி குறிப்பு இல்லை",
            "hi": "रिव्यू में सीधा उल्लेख नहीं है",
            "te": "రివ్యూలలో నేరుగా ప్రస్తావన లేదు",
            "en": "Not Mentioned in Reviews",
        }
        heading = headings.get(language, "Not Mentioned in Reviews") if script_style == "native" else "Not Mentioned in Reviews"
        if language == "kn" and script_style == "native":
            body = (
                f"'{question.strip()}' ಕುರಿತು ವಿಮರ್ಶೆಗಳಲ್ಲಿ ನೇರ ಉಲ್ಲೇಖ ಕಂಡುಬಂದಿಲ್ಲ, ಆದರೆ {restaurant.name} ಗೆ ಒಟ್ಟು "
                f"{all_total} ವಿಮರ್ಶೆಗಳಿವೆ (ಸರಾಸರಿ {all_avg_rating}★, {all_pos_pct}% ಧನಾತ್ಮಕ, {all_neg_pct}% ಋಣಾತ್ಮಕ). "
                f"ಗ್ರಾಹಕರು {top_pos_label} ಅನ್ನು ಮೆಚ್ಚುತ್ತಾರೆ ಮತ್ತು {top_neg_label} ಕುರಿತು ಸುಧಾರಣೆ ಬಯಸುತ್ತಾರೆ."
            )
        elif language == "ta" and script_style == "native":
            body = (
                f"'{question.strip()}' குறித்து {restaurant.name} மதிப்புரைகளில் நேரடி குறிப்பு இல்லை. "
                f"மொத்த தரவு: {all_total} மதிப்புரைகள் (சராசரி {all_avg_rating}★, {all_pos_pct}% நேர்மறை, {all_neg_pct}% எதிர்மறை). "
                f"வாடிக்கையாளர்கள் {top_pos_label} ஆகியவற்றை பாராட்டுகிறார்கள்."
            )
        elif language == "hi" and script_style == "native":
            body = (
                f"'{question.strip()}' का {restaurant.name} के {all_total} रिव्यू में सीधा उल्लेख नहीं मिला। "
                f"कुल डेटा: औसत रेटिंग {all_avg_rating}★ ({all_pos_pct}% सकारात्मक, {all_neg_pct}% नकारात्मक)। "
                f"ग्राहक {top_pos_label} को पसंद करते हैं।"
            )
        elif language == "te" and script_style == "native":
            body = (
                f"'{question.strip()}' గురించి {restaurant.name} రివ్యూలలో నేరుగా ప్రస్తావన లేదు. "
                f"మొత్తం డేటా: {all_total} రివ్యూలు (సగటు {all_avg_rating}★, {all_pos_pct}% పాజిటివ్, {all_neg_pct}% నెగెటివ్). "
                f"కస్టమర్లు {top_pos_label} ను ఇష్టపడుతున్నారు."
            )
        else:
            body = (
                f"No direct mentions of '{question.strip()}' appear in the {all_total} reviews for {restaurant.name}. "
                f"Overall data shows {all_avg_rating}★ avg ({all_pos_pct}% positive, {all_neg_pct}% negative), "
                f"with guests praising {top_pos_label} and flagging {top_neg_label}."
            )
        return AssistantQueryOut(
            question=question,
            restaurant_name=restaurant.short_name,
            latency=f"{elapsed_ms}ms",
            hits=0,
            total_reviews=all_total,
            sections=[AssistantSectionOut(heading=heading, body=body)],
            excerpts=[],
        )

    if not matched:
        if asking_problems:
            matched = [r for r in reviews if r.sentiment == "Negative"] or reviews[:8]
        elif asking_praise:
            matched = [r for r in reviews if r.sentiment == "Positive"] or reviews[:8]
        else:
            matched = reviews[:8]

    pos_count = sum(1 for r in matched if r.sentiment == "Positive")
    neg_count = sum(1 for r in matched if r.sentiment == "Negative")
    neu_count = sum(1 for r in matched if r.sentiment == "Neutral")

    aspect_counter = Counter()
    for r in matched:
        for asp in r.aspects or []:
            aspect_counter[asp] += 1
    top_aspects = [f"{asp} ({cnt})" for asp, cnt in aspect_counter.most_common(3)]

    evidence = matched[:8]

    # Build grounded live context (offers + competitors) for the LLM & fallback
    from app.models.engagement import RestaurantOffer
    from app.api.insights import _compute_competitor_rows

    active_offers = db.scalars(
        select(RestaurantOffer)
        .where(RestaurantOffer.restaurant_id == restaurant.id, RestaurantOffer.is_paused.is_(False))
        .limit(3)
    ).all()
    offers_text = (
        "; ".join(f"{o.title} ({o.price_or_discount})" for o in active_offers)
        if active_offers
        else "No active offers"
    )
    try:
        comp_rows = [c for c in _compute_competitor_rows(db, restaurant) if not c.is_self][:3]
        comps_text = (
            "; ".join(f"{c.name} ({c.avg_rating}★, {c.review_count} reviews)" for c in comp_rows)
            if comp_rows
            else "No peers found"
        )
    except Exception:
        comps_text = "Unavailable"

    context_summary = (
        f"Total reviews: {all_total} | Avg rating: {all_avg_rating}★ | "
        f"Positive: {all_pos_pct}% | Negative: {all_neg_pct}% | "
        f"Top praised aspects: {top_pos_label} | Top complaints: {top_neg_label} | "
        f"Active offers: {offers_text} | Top nearby competitors: {comps_text}"
    )

    groq_answer = _try_groq_synthesis(
        restaurant.name,
        question,
        evidence,
        language=language,
        script_style=script_style,
        context_summary=context_summary,
    )
    answer_heading = _format_answer_heading(question, language=language, script_style=script_style)

    if groq_answer:
        sections = [
            AssistantSectionOut(
                heading=answer_heading,
                body=groq_answer,
            )
        ]
    elif language in ("ta", "hi", "te", "kn"):
        pos_hits = [r for r in evidence if r.sentiment == "Positive"]
        neg_hits = [r for r in evidence if r.sentiment == "Negative"]
        pos_cite = ", ".join(f"[{r.review_code}]" for r in pos_hits[:2]) or f"[{evidence[0].review_code}]"
        neg_cite = ", ".join(f"[{r.review_code}]" for r in neg_hits[:2]) or f"[{evidence[0].review_code}]"

        if script_style == "romanized":
            roman_templates = {
                "ta": (
                    f"{restaurant.name} ku total {all_total} reviews irukku, average rating {all_avg_rating}★ "
                    f"({all_pos_pct}% positive, {all_neg_pct}% negative). "
                    f"Customers {top_pos_label} romba pidichirukku; {top_neg_label} la improvement venum. "
                    f"Nearby competitors: {comps_text}. Offers: {offers_text}.\n\n"
                    f"**Next Steps**\n"
                    f"- {top_pos_label} ({pos_cite}) dishes-a menu & offers la highlight pannunga.\n"
                    f"- {top_neg_label} ({neg_cite}) complaints-a peak hours la check panni fix pannunga.\n"
                    f"- Pudhu reviews ku quick-aa reply pannunga."
                ),
                "hi": (
                    f"{restaurant.name} ke paas total {all_total} reviews hain aur average rating {all_avg_rating}★ hai "
                    f"({all_pos_pct}% positive, {all_neg_pct}% negative). "
                    f"Customers {top_pos_label} pasand karte hain, aur {top_neg_label} mein sudhar chahiye. "
                    f"Nearby competitors: {comps_text}. Offers: {offers_text}.\n\n"
                    f"**Next Steps**\n"
                    f"- {top_pos_label} ({pos_cite}) ko menu aur offers mein highlight karein.\n"
                    f"- {top_neg_label} ({neg_cite}) ki complaints par peak hours mein dhyan dein.\n"
                    f"- Naye reviews par regular reply karein."
                ),
                "te": (
                    f"{restaurant.name} ki total {all_total} reviews unnayi, average rating {all_avg_rating}★ "
                    f"({all_pos_pct}% positive, {all_neg_pct}% negative). "
                    f"Customers ki {top_pos_label} baaga nachayi; {top_neg_label} lo improvement kavali. "
                    f"Nearby competitors: {comps_text}. Offers: {offers_text}.\n\n"
                    f"**Next Steps**\n"
                    f"- {top_pos_label} ({pos_cite}) items ni menu & offers lo highlight cheyandi.\n"
                    f"- {top_neg_label} ({neg_cite}) complaints ni peak hours lo check chesi fix cheyandi.\n"
                    f"- Kotha reviews ki thondaraga reply ivvandi."
                ),
                "kn": (
                    f"{restaurant.name} ge total {all_total} reviews ide, average rating {all_avg_rating}★ "
                    f"({all_pos_pct}% positive, {all_neg_pct}% negative). "
                    f"Customers ge {top_pos_label} tumba ishta; {top_neg_label} bagge sudharane beku. "
                    f"Nearby competitors: {comps_text}. Offers: {offers_text}.\n\n"
                    f"**Next Steps**\n"
                    f"- {top_pos_label} ({pos_cite}) items na menu & offers alli highlight maadi.\n"
                    f"- {top_neg_label} ({neg_cite}) complaints na peak hours alli fix maadi.\n"
                    f"- Hosa reviews ge quick aagi reply maadi."
                ),
            }
            body_text = roman_templates[language]
        else:
            native_templates = {
                "ta": (
                    f"{restaurant.name} உணவகத்திற்கு மொத்தம் {all_total} மதிப்புரைகள் உள்ளன; சராசரி மதிப்பீடு {all_avg_rating}★ "
                    f"({all_pos_pct}% நேர்மறை, {all_neg_pct}% எதிர்மறை). "
                    f"வாடிக்கையாளர்கள் {top_pos_label} ஆகியவற்றை பாராட்டுகிறார்கள்; {top_neg_label} பகுதியில் கவனம் தேவை. "
                    f"போட்டியாளர்கள்: {comps_text}. சலுகைகள்: {offers_text}.\n\n"
                    f"**அடுத்த படிகள்**\n"
                    f"- {top_pos_label} ({pos_cite}) சிறப்பம்சங்களை மெனு மற்றும் சலுகைகளில் முன்னிலைப்படுத்துங்கள்.\n"
                    f"- {top_neg_label} ({neg_cite}) தொடர்பான புகார்களை உடனடியாக சரிசெய்யுங்கள்.\n"
                    f"- புதிய மதிப்புரைகளுக்கு விரைவாக பதிலளியுங்கள்."
                ),
                "hi": (
                    f"{restaurant.name} के कुल {all_total} रिव्यू हैं और औसत रेटिंग {all_avg_rating}★ है "
                    f"({all_pos_pct}% सकारात्मक, {all_neg_pct}% नकारात्मक)। "
                    f"ग्राहकों को {top_pos_label} पसंद है, जबकि {top_neg_label} में सुधार की जरूरत है। "
                    f"प्रतिस्पर्धी: {comps_text}। ऑफर: {offers_text}।\n\n"
                    f"**अगले कदम**\n"
                    f"- {top_pos_label} ({pos_cite}) को मेन्यू और ऑफर में प्रमुखता से दिखाएं।\n"
                    f"- {top_neg_label} ({neg_cite}) से जुड़ी शिकायतों को पीक आवर्स में ठीक करें।\n"
                    f"- नए रिव्यू पर नियमित रूप से जवाब दें।"
                ),
                "te": (
                    f"{restaurant.name} కు మొత్తం {all_total} రివ్యూలు ఉన్నాయి, సగటు రేటింగ్ {all_avg_rating}★ "
                    f"({all_pos_pct}% పాజిటివ్, {all_neg_pct}% నెగెటివ్). "
                    f"కస్టమర్లు {top_pos_label} ను ఇష్టపడుతున్నారు; {top_neg_label} పై దృష్టి పెట్టాలి. "
                    f"పోటీదారులు: {comps_text}. ఆఫర్లు: {offers_text}.\n\n"
                    f"**తదుపరి చర్యలు**\n"
                    f"- {top_pos_label} ({pos_cite}) అంశాలను మెనూ మరియు ఆఫర్లలో హైలైట్ చేయండి.\n"
                    f"- {top_neg_label} ({neg_cite}) ఫిర్యాదులను పీక్ అవర్స్‌లో పరిష్కరించండి.\n"
                    f"- కొత్త రివ్యూలకు త్వరగా స్పందించండి."
                ),
                "kn": (
                    f"{restaurant.name} ಗೆ ಒಟ್ಟು {all_total} ವಿಮರ್ಶೆಗಳಿದ್ದು ಸರಾಸರಿ ರೇಟಿಂಗ್ {all_avg_rating}★ ಆಗಿದೆ "
                    f"({all_pos_pct}% ಧನಾತ್ಮಕ, {all_neg_pct}% ಋಣಾತ್ಮಕ). "
                    f"ಪ್ರಮುಖ ಮೆಚ್ಚುಗೆಯ ಅಂಶಗಳು: {top_pos_label}; ಸುಧಾರಿಸಬೇಕಾದ ಅಂಶಗಳು: {top_neg_label}. "
                    f"ಪ್ರತಿಸ್ಪರ್ಧಿಗಳು: {comps_text}. ಆಫರ್‌ಗಳು: {offers_text}.\n\n"
                    f"**ಮುಂದಿನ ಕ್ರಮಗಳು**\n"
                    f"- {top_pos_label} ({pos_cite}) ವಿಭಾಗದ ಜನಪ್ರಿಯ ಖಾದ್ಯಗಳನ್ನು ಮೆನು ಹಾಗೂ ಆಫರ್‌ಗಳಲ್ಲಿ ಹೈಲೈಟ್ ಮಾಡಿ.\n"
                    f"- {top_neg_label} ({neg_cite}) ಕುರಿತು ಬಂದಿರುವ ದೂರುಗಳನ್ನು ಆದ್ಯತೆಯ ಮೇಲೆ ಸರಿಪಡಿಸಿ.\n"
                    f"- ಹೊಸ ವಿಮರ್ಶೆಗಳಿಗೆ ಸಾರ್ವಜನಿಕವಾಗಿ ಉತ್ತರಿಸಿ."
                ),
            }
            body_text = native_templates[language]

        sections = [
            AssistantSectionOut(
                heading=answer_heading,
                body=body_text,
            )
        ]
    else:
        cite_ids = ", ".join(f"[{r.review_code}]" for r in evidence[:4])
        top_aspect_text = ", ".join(top_aspects) if top_aspects else top_pos_label
        neg_hits = [r for r in matched if r.sentiment == "Negative"]
        pos_hits = [r for r in matched if r.sentiment == "Positive"]
        neg_cite = ", ".join(f"[{r.review_code}]" for r in neg_hits[:2]) or cite_ids
        pos_cite = ", ".join(f"[{r.review_code}]" for r in pos_hits[:2]) or cite_ids

        if "recommendations" in matched_intents or "improve" in q_lower or "promote" in q_lower:
            direct = (
                f"Across {all_total} reviews ({all_avg_rating}★ avg, {all_pos_pct}% positive, {all_neg_pct}% negative), "
                f"guests praise {top_pos_label} ({pos_cite}) while complaints center on {top_neg_label} ({neg_cite})."
            )
            actions = [
                f"- Promote your top-praised strengths in {top_pos_label} ({pos_cite}) via specials and combo offers.",
                f"- Fix recurring friction in {top_neg_label} cited in {neg_cite}.",
                "- Reply publicly to unanswered negative reviews with an apology and a concrete fix.",
                "- Run a pre-rush quality and cleanliness check to keep ratings consistent.",
            ]
        elif "complaints" in matched_intents:
            direct = (
                f"Across {len(matched)} relevant reviews for {restaurant.name} ({all_avg_rating}★ overall), {neg_count} highlight complaints "
                f"around {top_aspect_text} ({neg_cite})."
            )
            actions = [
                f"- Address the recurring friction noted in {neg_cite} ({top_aspect_text}).",
                "- Train staff on calm, fast resolution during busy meal periods.",
                "- Reply publicly to affected reviewers to invite them back.",
            ]
        elif "pricing" in matched_intents:
            direct = (
                f"Out of {len(matched)} pricing-related reviews, {pos_count} view value positively while {neg_count} raise cost or portion concerns ({cite_ids})."
            )
            actions = [
                f"- Highlight high-value combos alongside your praised dishes ({pos_cite}).",
                "- Review portion-to-price balance on items flagged in negative reviews.",
                "- Test a weekday value offer via the Offers page.",
            ]
        elif "service" in matched_intents:
            direct = (
                f"In {len(matched)} service-related reviews, {pos_count} praise staff/service while {neg_count} report delays or staff issues ({cite_ids})."
            )
            actions = [
                f"- Audit order-to-table pacing during peak slots ({neg_cite}).",
                "- Coach staff on warm greetings and proactive table check-ins.",
                "- Reply promptly to service complaints.",
            ]
        else:
            direct = (
                f"For {restaurant.name} ({all_total} reviews, {all_avg_rating}★ avg, {all_pos_pct}% positive / {all_neg_pct}% negative): "
                f"top praised themes are {top_pos_label} ({pos_cite}) and main improvement areas are {top_neg_label} ({neg_cite})."
            )
            actions = [
                f"- Double down on what guests already praise in {pos_cite} ({top_pos_label}).",
                f"- Address recurring friction noted in {neg_cite} ({top_neg_label}).",
                "- Maintain consistent service speed and cleanliness across peak hours.",
            ]

        quick_win = (
            f"Review {neg_hits[0].review_code if neg_hits else evidence[0].review_code} with your team today and act on that feedback this week."
        )
        fallback_md = (
            f"**Direct Answer**\n{direct}\n\n"
            f"**Recommended Actions**\n" + "\n".join(actions) + "\n\n"
            f"**Quick Win This Week**\n{quick_win}"
        )
        sections = [
            AssistantSectionOut(
                heading=answer_heading,
                body=fallback_md,
            )
        ]

    excerpts = [
        AssistantExcerptOut(
            id=r.review_code,
            rating=f"{(r.rating_detail.overall_rating if r.rating_detail else 3.0):.1f}★",
            date="",
            quote=r.review_text[:320] + ("..." if len(r.review_text) > 320 else ""),
        )
        for r in evidence
    ]

    elapsed_ms = max(1, round((time.perf_counter() - t0) * 1000))
    result = AssistantQueryOut(
        question=question,
        restaurant_name=restaurant.short_name,
        latency=f"{elapsed_ms}ms",
        hits=len(matched),
        total_reviews=len(reviews),
        sections=sections,
        excerpts=excerpts,
    )
    if len(_query_cache) >= _QUERY_CACHE_MAX_ENTRIES:
        _query_cache.clear()
    _query_cache[cache_key] = (time.monotonic() + _QUERY_CACHE_TTL_S, result)
    return result


@router.post("/public-query", response_model=AssistantQueryOut)
def public_query_assistant(
    payload: AssistantQueryIn,
    request: Request,
    db: Session = Depends(get_db),
) -> AssistantQueryOut:
    """Rate-limited public assistant endpoint (no account or owner details)."""
    client_ip = request.client.host if request.client else "unknown"
    _check_public_rate_limit(client_ip)
    t0 = time.perf_counter()

    restaurant = _resolve_restaurant(db, payload.restaurant_id, payload.question)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    return _execute_assistant_query(db, restaurant, payload.question, t0, language=payload.language)


@router.post("/query", response_model=AssistantQueryOut)
def query_assistant(
    payload: AssistantQueryIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AssistantQueryOut:
    """Retrieve grounded review evidence strictly from the selected Zomato restaurant."""
    del current_user
    t0 = time.perf_counter()

    restaurant = _resolve_restaurant(db, payload.restaurant_id, payload.question)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    return _execute_assistant_query(db, restaurant, payload.question, t0, language=payload.language)



@router.post("/tts")
def text_to_speech(
    payload: TtsRequestIn,
    request: Request,
) -> StreamingResponse:
    """Generate spoken MP3 audio (gTTS) for Kannada or English fallback."""
    client_ip = request.client.host if request.client else "unknown"
    _check_public_rate_limit(client_ip)
    try:
        from gtts import gTTS

        buf = io.BytesIO()
        tts = gTTS(text=payload.text.strip(), lang=payload.lang)
        tts.write_to_fp(buf)
        buf.seek(0)
        return StreamingResponse(buf, media_type="audio/mpeg")
    except Exception as exc:
        logger.warning("Text-to-speech (/api/assistant/tts) failed (%s): %s", type(exc).__name__, exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Text-to-speech audio is currently unavailable ({type(exc).__name__}).",
        ) from exc
