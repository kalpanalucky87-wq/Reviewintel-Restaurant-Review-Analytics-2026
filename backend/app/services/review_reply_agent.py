"""AI Review Reply Agent for classifying reviews (including Spam) and drafting owner replies."""

from __future__ import annotations

import json
import re
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import CustomerFeedback, Restaurant, Review, ReviewAiState, ReviewReply
from app.services.llm_client import generate_chat_completion
from app.services.review_metrics import scoped_review_filters

ALLOWED_TOPICS = (
    "Food Quality",
    "Taste",
    "Staff Behaviour",
    "Service Speed",
    "Price",
    "Cleanliness",
)

_ASPECT_TO_TOPIC = {
    "food quality": "Food Quality",
    "taste": "Taste",
    "staff behaviour": "Staff Behaviour",
    "waiting time": "Service Speed",
    "delivery": "Service Speed",
    "service speed": "Service Speed",
    "price": "Price",
    "cleanliness": "Cleanliness",
    "ambience": "Cleanliness",
}

_TOPIC_KEYWORDS: Dict[str, tuple[str, ...]] = {
    "Food Quality": ("food", "dish", "biryani", "dosa", "idli", "meal", "fresh", "stale", "cold", "hot", "portion", "quality"),
    "Taste": ("taste", "tasty", "delicious", "flavour", "flavor", "spicy", "bland", "yummy", "salty", "sweet"),
    "Staff Behaviour": ("staff", "waiter", "server", "manager", "polite", "rude", "friendly", "courteous", "behaviour", "behavior", "attitude"),
    "Service Speed": ("slow", "fast", "quick", "wait", "waiting", "delay", "late", "delivery", "time", "minutes", "speed"),
    "Price": ("price", "expensive", "overpriced", "cheap", "affordable", "value", "money", "worth", "cost", "bill"),
    "Cleanliness": ("clean", "hygiene", "hygienic", "dirty", "mess", "table", "washroom", "ambience", "neat", "spotless"),
}

_SCRIPT_RANGES = (
    ("Kannada", re.compile(r"[\u0C80-\u0CFF]")),
    ("Hindi", re.compile(r"[\u0900-\u097F]")),
    ("Tamil", re.compile(r"[\u0B80-\u0BFF]")),
    ("Telugu", re.compile(r"[\u0C00-\u0C7F]")),
)

_URL_RE = re.compile(r"(https?://|www\.|\b[a-z0-9-]+\.(com|in|net|org|io|ly|co)\b)", re.IGNORECASE)
_PHONE_RE = re.compile(r"(?:\+?\d[\d\s\-()]{8,}\d)")
_PROMO_RE = re.compile(
    r"\b(promo\s*code|discount\s*code|earn\s*money|work\s*from\s*home|crypto|bitcoin|forex|casino|betting|"
    r"click\s*here|visit\s*my\s*profile|dm\s*me|whatsapp\s*me|subscribe\s*to\s*my|follow\s*for\s*follow|"
    r"free\s*followers|buy\s*now|limited\s*offer\s*link|loan\s*approved)\b",
    re.IGNORECASE,
)
_REPEATED_CHAR_RE = re.compile(r"(.)\1{5,}")


def detect_review_language(text: str) -> str:
    """Detect review language among English, Kannada, Hindi, Tamil, and Telugu."""
    sample = (text or "").strip()
    if not sample:
        return "English"
    for lang, pattern in _SCRIPT_RANGES:
        if pattern.search(sample):
            return lang
    return "English"


def normalize_for_duplicate_check(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\u0900-\u0CFF]+", " ", (text or "").lower())).strip()


def is_heuristic_spam(review: Review) -> bool:
    """Detect obvious spam: links, phone numbers, ads/promos, or gibberish."""
    text = (review.review_text or "").strip()
    if len(text) < 4:
        return True
    if _URL_RE.search(text) or _PHONE_RE.search(text) or _PROMO_RE.search(text):
        return True
    if _REPEATED_CHAR_RE.search(text):
        return True
    # Mostly punctuation/symbols or random keyboard smash
    alpha_chars = sum(1 for ch in text if ch.isalpha())
    if len(text) >= 8 and alpha_chars / max(1, len(text)) < 0.35:
        return True
    if (review.quality_status or "").strip().lower() in ("spam", "suspected fake"):
        return True
    return False


def extract_review_topics(review: Review) -> List[str]:
    """Extract main topics from the 6 canonical categories using stored aspects and text."""
    found: List[str] = []
    for asp in review.aspects or []:
        mapped = _ASPECT_TO_TOPIC.get(str(asp).strip().lower())
        if mapped and mapped not in found:
            found.append(mapped)

    lower_text = (review.review_text or "").lower()
    for topic, keywords in _TOPIC_KEYWORDS.items():
        if any(kw in lower_text for kw in keywords) and topic not in found:
            found.append(topic)

    return found[:4] if found else ["Food Quality"]


def resolve_sentiment(rating: float, stored_sentiment: Optional[str]) -> str:
    """Map rating (1-5) to Positive, Neutral, or Negative."""
    if rating >= 4.0:
        return "Positive"
    if rating <= 2.5:
        return "Negative"
    if 2.5 < rating < 4.0:
        return "Neutral"
    s = (stored_sentiment or "").strip().capitalize()
    return s if s in ("Positive", "Neutral", "Negative") else "Neutral"


def _build_fallback_reply(
    *,
    sentiment: str,
    topics: List[str],
    language: str,
    restaurant_name: str,
    reviewer_name: Optional[str] = None,
    variant: int = 0,
) -> str:
    """Deterministic, varied 2-4 sentence fallback reply when LLM is unavailable."""
    topic_str = ", ".join(topics[:2]) if topics else "your experience"
    first_name = reviewer_name.strip().split()[0] if reviewer_name and reviewer_name.strip() else ""
    greeting = f"Hi {first_name}, " if first_name else ""

    if language == "Kannada":
        if sentiment == "Positive":
            return (
                f"{restaurant_name} ಗೆ ಭೇಟಿ ನೀಡಿ ಉತ್ತಮ ಪ್ರತಿಕ್ರಿಯೆ ನೀಡಿದ್ದಕ್ಕಾಗಿ ಧನ್ಯವಾದಗಳು. "
                f"{topic_str} ನಿಮಗೆ ಇಷ್ಟವಾಗಿರುವುದು ನಮಗೆ ತುಂಬಾ ಸಂತೋಷ ತಂದಿದೆ. "
                "ನಮ್ಮ ತಂಡವು ಇದೇ ಗುಣಮಟ್ಟವನ್ನು ಕಾಪಾಡಿಕೊಳ್ಳಲು ಶ್ರಮಿಸುತ್ತದೆ, ಮುಂದಿನ ಭೇಟಿಗಾಗಿ ಸ್ವಾಗತ!"
            )
        if sentiment == "Negative":
            return (
                f"{restaurant_name} ನಲ್ಲಿ ನಿಮಗಾದ ಅನಾನುಕೂಲಕ್ಕಾಗಿ ನಾವು ಮನಃಪೂರ್ವಕವಾಗಿ ಕ್ಷಮೆಯಾಚಿಸುತ್ತೇವೆ. "
                f"{topic_str} ಕುರಿತ ನಿಮ್ಮ ಸಮಸ್ಯೆಯನ್ನು ನಾವು ಗಂಭೀರವಾಗಿ ಪರಿಗಣಿಸಿದ್ದೇವೆ ಮತ್ತು ತಕ್ಷಣ ಸರಿಪಡಿಸಲು ಕ್ರಮ ಕೈಗೊಳ್ಳುತ್ತಿದ್ದೇವೆ. "
                "ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಭೇಟಿ ನೀಡಿ, ನಿಮಗೆ ಉತ್ತಮ ಸೇವೆ ನೀಡಲು ಅವಕಾಶ ನೀಡಿ."
            )
        return (
            f"{restaurant_name} ಕುರಿತು ನಿಮ್ಮ ಪ್ರಾಮಾಣಿಕ ಪ್ರತಿಕ್ರಿಯೆಗೆ ಧನ್ಯವಾದಗಳು. "
            f"{topic_str} ಕುರಿತ ನಿಮ್ಮ ಸಲಹೆಗಳನ್ನು ನಾವು ಗಮನಿಸಿದ್ದೇವೆ ಮತ್ತು ಸುಧಾರಣೆಗೆ ಕೆಲಸ ಮಾಡುತ್ತಿದ್ದೇವೆ. "
            "ಮುಂದಿನ ಬಾರಿ ನಿಮಗೆ ಇನ್ನಷ್ಟು ಉತ್ತಮ ಅನುಭವ ನೀಡಲು ಎದುರು ನೋಡುತ್ತಿದ್ದೇವೆ."
        )

    if language == "Hindi":
        if sentiment == "Positive":
            return (
                f"{restaurant_name} आने और अपना अनुभव साझा करने के लिए आपका बहुत-बहुत धन्यवाद। "
                f"यह जानकर हमें बेहद खुशी हुई कि आपको हमारा {topic_str} पसंद आया। "
                "हम आपके आभारी हैं और जल्द ही आपका फिर से स्वागत करने की उम्मीद करते हैं।"
            )
        if sentiment == "Negative":
            return (
                f"{restaurant_name} में आपके अनुभव के लिए हम दिल से माफी चाहते हैं। "
                f"{topic_str} से जुड़ी समस्या की हम पूरी जिम्मेदारी लेते हैं और इसे तुरंत सुधारने के लिए काम कर रहे हैं। "
                "कृपया हमें एक और मौका दें ताकि हम आपको बेहतर सेवा दे सकें।"
            )
        return (
            f"{restaurant_name} पर अपनी राय देने के लिए आपका धन्यवाद। "
            f"हमने {topic_str} को लेकर आपके सकारात्मक और सुधार योग्य दोनों बिंदुओं पर ध्यान दिया है और सेवा को बेहतर बनाने का प्रयास कर रहे हैं। "
            "अगली बार आपको और भी अच्छा अनुभव देने के लिए हम तत्पर हैं।"
        )

    if language == "Tamil":
        if sentiment == "Positive":
            return (
                f"{restaurant_name}-க்கு வருகை தந்து உங்கள் கருத்தைப் பகிர்ந்ததற்கு மிக்க நன்றி. "
                f"{topic_str} உங்களுக்குப் பிடித்திருந்தது என்பதில் எங்களுக்குப் பெரும் மகிழ்ச்சி. "
                "உங்கள் ஆதரவிற்கு நன்றி, மீண்டும் உங்களை வரவேற்க ஆவலுடன் காத்திருக்கிறோம்."
            )
        if sentiment == "Negative":
            return (
                f"{restaurant_name}-இல் ஏற்பட்ட சிரமத்திற்கு எங்கள் மனமார்ந்த வருத்தத்தைத் தெரிவித்துக் கொள்கிறோம். "
                f"{topic_str} தொடர்பான உங்கள் குறையை நாங்கள் முழுமையாக ஏற்றுக்கொண்டு, அதை உடனடியாக சரிசெய்ய நடவடிக்கை எடுத்து வருகிறோம். "
                "தயவுசெய்து மீண்டும் ஒருமுறை வருகை தந்து எங்களுக்கு ஒரு வாய்ப்பு அளிக்கவும்."
            )
        return (
            f"{restaurant_name} குறித்த உங்கள் நேர்மையான கருத்திற்கு நன்றி. "
            f"{topic_str} பற்றிய உங்கள் பாராட்டுகளையும் மேம்படுத்த வேண்டிய கருத்துகளையும் நாங்கள் கவனத்தில் கொண்டுள்ளோம். "
            "அடுத்த முறை இன்னும் சிறந்த அனுபவத்தை வழங்கத் தொடர்ந்து முயற்சிப்போம்."
        )

    if language == "Telugu":
        if sentiment == "Positive":
            return (
                f"{restaurant_name}ను సందర్శించి మీ అభిప్రాయాన్ని పంచుకున్నందుకు హృదయపూర్వక ధన్యవాదాలు. "
                f"{topic_str} మీకు నచ్చినందుకు మాకు చాలా సంతోషంగా ఉంది. "
                "మీ ఆదరణకు కృతజ్ఞతలు, త్వరలోనే మిమ్మల్ని మళ్లీ ఆహ్వానించడానికి ఎదురుచూస్తున్నాము."
            )
        if sentiment == "Negative":
            return (
                f"{restaurant_name}లో మీకు కలిగిన అసౌకర్యానికి మేము మనస్పూర్తిగా క్షమాపణలు కోరుతున్నాము. "
                f"{topic_str} గురించి మీరు చెప్పిన సమస్యకు మేము పూర్తి బాధ్యత వహిస్తూ, వెంటనే మెరుగుపరచడానికి చర్యలు తీసుకుంటున్నాము. "
                "దయచేసి మరొకసారి మాకు అవకాశం ఇచ్చి మళ్లీ సందర్శించండి."
            )
        return (
            f"{restaurant_name}పై మీ విలువైన అభిప్రాయానికి ధన్యవాదాలు. "
            f"{topic_str} విషయంలో మీరు చెప్పిన మంచి అంశాలను మరియు మెరుగుపరచాల్సిన అంశాలను మేము గమనించాము. "
            "తదుపరి సారి మీకు మరింత మెరుగైన అనుభవాన్ని అందించడానికి కృషి చేస్తాము."
        )

    if sentiment == "Positive":
        pos_variants = [
            (
                f"{greeting}thank you so much for dining with us at {restaurant_name} and sharing your kind words! "
                f"We are truly grateful that you enjoyed our {topic_str.lower()} during your visit. "
                "Our team looks forward to welcoming you back again soon."
            ),
            (
                f"{greeting}we really appreciate you taking the time to review {restaurant_name}. "
                f"It means a lot to our team to hear that our {topic_str.lower()} stood out to you. "
                "We cannot wait to serve you again on your next visit!"
            ),
            (
                f"{greeting}thanks a ton for the wonderful feedback about {restaurant_name}! "
                f"Hearing that you loved our {topic_str.lower()} brightens our day. "
                "Hope to see you back at our tables very soon."
            ),
        ]
        return pos_variants[variant % len(pos_variants)]
    if sentiment == "Negative":
        neg_variants = [
            (
                f"{greeting}we sincerely apologize for the experience you had at {restaurant_name}. "
                f"We take full responsibility for the issue with {topic_str.lower()} and are addressing it with our team right away so it does not happen again. "
                "We would be grateful for another chance to welcome you back and serve you better."
            ),
            (
                f"{greeting}thank you for bringing this to our attention, and please accept our sincere apologies. "
                f"Your feedback regarding {topic_str.lower()} at {restaurant_name} is being reviewed with our kitchen and service leads immediately. "
                "We hope you will give us another opportunity to provide the experience you deserve."
            ),
            (
                f"{greeting}we are truly sorry that your visit to {restaurant_name} fell short of expectations. "
                f"We own the shortcoming in {topic_str.lower()} and are taking concrete steps with our staff to fix it. "
                "Please visit us again so we can make this right."
            ),
        ]
        return neg_variants[variant % len(neg_variants)]
    neu_variants = [
        (
            f"{greeting}thank you for taking the time to share your balanced feedback about {restaurant_name}. "
            f"We appreciate what you enjoyed and have noted your points regarding {topic_str.lower()} so our team can improve. "
            "We hope to welcome you again soon for an even better experience."
        ),
        (
            f"{greeting}we appreciate your honest review of {restaurant_name}. "
            f"Thank you for highlighting both what worked well and where our {topic_str.lower()} can be better—we are actively working on it. "
            "Looking forward to delighting you on your next visit."
        ),
    ]
    return neu_variants[variant % len(neu_variants)]


def _parse_agent_json(raw: Optional[str]) -> Optional[Dict[str, Any]]:
    if not raw:
        return None
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if not match:
            return None
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except Exception:
            return None


def analyze_and_generate_reply(
    review: Review,
    *,
    regenerate: bool = False,
    use_llm: bool = True,
    reviewer_name: Optional[str] = None,
    variation_hint: int = 0,
) -> Dict[str, Any]:
    """Classify a review (Positive/Neutral/Negative/Spam) and generate an owner reply when not Spam."""
    rating = float(review.rating_detail.overall_rating) if review.rating_detail else 3.0
    topics = extract_review_topics(review)
    language = detect_review_language(review.review_text)
    restaurant_name = review.restaurant.short_name if review.restaurant else "our restaurant"

    if is_heuristic_spam(review):
        return {
            "review_id": review.id,
            "sentiment": "Spam",
            "classification": "Spam",
            "is_spam": True,
            "rating": round(rating, 1),
            "topics": [],
            "language": language,
            "reply": "",
            "used_llm": False,
        }

    sentiment = resolve_sentiment(rating, review.sentiment)

    if use_llm:
        system_prompt = (
            "You are an AI review-reply agent writing public replies on behalf of a restaurant owner.\n"
            "First classify the review into ONE of: Positive, Neutral, Negative, or Spam.\n"
            "Spam means: ads or promotions, links or phone numbers, random or meaningless text, or off-topic content not about the restaurant.\n"
            "Note: Real customers sometimes write short or similar phrases; do NOT mark normal restaurant reviews as Spam just because phrasing is common.\n"
            "If Spam: set sentiment=\"Spam\", reply=\"\", and topics=[].\n"
            "If NOT Spam, extract main topics from ONLY: Food Quality, Taste, Staff Behaviour, Service Speed, Price, Cleanliness, and follow these reply rules:\n"
            "1. POSITIVE (rating 4-5): warm thank-you reply mentioning what the customer praised, expressing gratitude, and inviting them back.\n"
            "2. NEUTRAL (rating 3): thank them, acknowledge both the good and the bad points, and promise to improve.\n"
            "3. NEGATIVE (rating 1-2): sincere apology mentioning their specific problem, taking responsibility without excuses, saying how we will improve, and inviting them back. Never be defensive or argue.\n"
            "4. Length: 2-4 sentences, polite, professional, and personal. Use the reviewer's name if available in the review. Do NOT copy the review text word-for-word, and do NOT promise refunds or discounts.\n"
            "5. Language: reply in the exact same language as the review (English, Kannada, Hindi, Tamil, or Telugu).\n\n"
            "Return ONLY valid JSON with keys:\n"
            '{"sentiment":"Positive|Neutral|Negative|Spam","topics":["..."],"language":"English|Kannada|Hindi|Tamil|Telugu","reply":"..."}'
        )
        user_prompt = (
            f"Restaurant: {restaurant_name}\n"
            + (f"Reviewer Name: {reviewer_name}\n" if reviewer_name else "")
            + f"Rating: {rating:.1f}/5\n"
            f"Detected Language: {language}\n"
            f"Initial Topics: {', '.join(topics)}\n"
            f"Review Text: {review.review_text.strip()[:1200]}\n"
            + (
                f"Write a unique reply using fresh phrasing (variation #{variation_hint or review.id or 1}) so it does not sound identical to other replies."
                if (regenerate or variation_hint > 0)
                else ""
            )
        )

        raw_llm = generate_chat_completion(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.72 if (regenerate or variation_hint > 0) else 0.5,
            max_tokens=420,
        )
        parsed = _parse_agent_json(raw_llm)

        if parsed:
            llm_sent = str(parsed.get("sentiment") or "").strip().capitalize()
            if llm_sent == "Spam":
                return {
                    "review_id": review.id,
                    "sentiment": "Spam",
                    "classification": "Spam",
                    "is_spam": True,
                    "rating": round(rating, 1),
                    "topics": [],
                    "language": language,
                    "reply": "",
                    "used_llm": True,
                }
            if isinstance(parsed.get("reply"), str) and parsed["reply"].strip():
                final_sentiment = llm_sent if llm_sent in ("Positive", "Neutral", "Negative") else sentiment
                raw_topics = parsed.get("topics")
                if isinstance(raw_topics, list):
                    cleaned_topics = [t for t in raw_topics if t in ALLOWED_TOPICS]
                    final_topics = cleaned_topics[:4] if cleaned_topics else topics
                else:
                    final_topics = topics
                llm_lang = str(parsed.get("language") or "").strip().capitalize()
                final_lang = language if language != "English" else (
                    llm_lang if llm_lang in ("English", "Kannada", "Hindi", "Tamil", "Telugu") else language
                )
                reply_text = parsed["reply"].strip()
                if final_lang != "English":
                    script_pat = dict(_SCRIPT_RANGES).get(final_lang)
                    if script_pat and not script_pat.search(reply_text):
                        reply_text = _build_fallback_reply(
                            sentiment=final_sentiment,
                            topics=final_topics,
                            language=final_lang,
                            restaurant_name=restaurant_name,
                            reviewer_name=reviewer_name,
                            variant=review.id or 0,
                        )
                return {
                    "review_id": review.id,
                    "sentiment": final_sentiment,
                    "classification": final_sentiment,
                    "is_spam": False,
                    "rating": round(rating, 1),
                    "topics": final_topics,
                    "language": final_lang,
                    "reply": reply_text,
                    "used_llm": True,
                }

    return {
        "review_id": review.id,
        "sentiment": sentiment,
        "classification": sentiment,
        "is_spam": False,
        "rating": round(rating, 1),
        "topics": topics,
        "language": language,
        "reply": _build_fallback_reply(
            sentiment=sentiment,
            topics=topics,
            language=language,
            restaurant_name=restaurant_name,
            reviewer_name=reviewer_name,
            variant=review.id or 0,
        ),
        "used_llm": False,
    }


def upsert_review_ai_state(
    db: Session,
    review: Review,
    result: Dict[str, Any],
    *,
    commit: bool = True,
) -> ReviewAiState:
    """Persist or update the AI classification and draft reply for a review."""
    now = datetime.now(timezone.utc)
    state = db.scalar(select(ReviewAiState).where(ReviewAiState.review_id == review.id))
    if state is None:
        state = ReviewAiState(
            review_id=review.id,
            restaurant_id=review.restaurant_id,
            classification=str(result["classification"]),
            topics=list(result.get("topics") or []),
            language=str(result.get("language") or "English"),
            draft_reply=str(result.get("reply") or ""),
            is_posted=False,
            updated_at=now,
        )
        db.add(state)
    else:
        state.classification = str(result["classification"])
        state.topics = list(result.get("topics") or [])
        state.language = str(result.get("language") or "English")
        state.draft_reply = str(result.get("reply") or "")
        state.updated_at = now
    if commit:
        db.commit()
        db.refresh(state)
    return state


def process_reviews_batch(
    db: Session,
    restaurant_id: int,
    *,
    owner_name: str = "Owner",
    batch_size: int = 10,
    review_ids_filter: Optional[List[int]] = None,
) -> Dict[str, Any]:
    """Reply to up to `batch_size` pending (non-replied, non-spam) reviews across all pages."""
    all_reviews: List[Review] = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail), joinedload(Review.restaurant))
            .where(*scoped_review_filters(restaurant_id))
            .order_by(Review.id.asc())
        )
        .unique()
        .all()
    )
    total_reviews = len(all_reviews)
    if total_reviews == 0:
        return {
            "total_reviews": 0,
            "processed_count": 0,
            "newly_processed": 0,
            "succeeded_count": 0,
            "failed_count": 0,
            "failed_ids": [],
            "remaining": 0,
            "completed": True,
        }

    review_ids = [r.id for r in all_reviews]
    replied_ids = set(
        db.scalars(
            select(ReviewReply.review_id).where(ReviewReply.review_id.in_(review_ids))
        ).all()
    )
    spam_rows = db.scalars(
        select(ReviewAiState).where(
            ReviewAiState.review_id.in_(review_ids),
            ReviewAiState.classification == "Spam",
        )
    ).all()
    by_id = {r.id: r for r in all_reviews}
    spam_ids = {
        st.review_id
        for st in spam_rows
        if st.review_id in by_id and is_heuristic_spam(by_id[st.review_id])
    }
    done_ids = replied_ids | spam_ids

    if review_ids_filter:
        target_set = set(review_ids_filter)
        pending = [r for r in all_reviews if r.id in target_set and r.id not in done_ids]
    else:
        pending = [r for r in all_reviews if r.id not in done_ids]

    if not pending:
        return {
            "total_reviews": total_reviews,
            "processed_count": len(done_ids),
            "newly_processed": 0,
            "succeeded_count": 0,
            "failed_count": 0,
            "failed_ids": [],
            "remaining": 0,
            "completed": True,
        }

    feedback_rows = db.execute(
        select(CustomerFeedback.review_id, CustomerFeedback.customer_name).where(
            CustomerFeedback.review_id.in_([r.id for r in pending])
        )
    ).all()
    reviewer_names = {rid: cname for rid, cname in feedback_rows if rid and cname}

    norm_counts = Counter(normalize_for_duplicate_check(r.review_text) for r in all_reviews)
    duplicate_texts = {txt for txt, cnt in norm_counts.items() if txt and cnt >= 2}

    now = datetime.now(timezone.utc)
    chunk = pending[: max(1, min(50, int(batch_size)))]
    succeeded_count = 0
    failed_ids: List[int] = []

    for idx, rev in enumerate(chunk):
        norm_txt = normalize_for_duplicate_check(rev.review_text)
        var_hint = (rev.id or idx + 1) if norm_txt in duplicate_texts else 0
        ok = False
        for attempt in range(2):
            try:
                res = analyze_and_generate_reply(
                    rev,
                    regenerate=(attempt > 0 or var_hint > 0),
                    use_llm=True,
                    reviewer_name=reviewer_names.get(rev.id),
                    variation_hint=var_hint + attempt,
                )
                state = upsert_review_ai_state(db, rev, res, commit=False)
                if not res["is_spam"] and res["reply"].strip():
                    db.add(
                        ReviewReply(
                            review_id=rev.id,
                            restaurant_id=rev.restaurant_id,
                            owner_name=owner_name or "Owner",
                            reply_text=res["reply"].strip(),
                            offer_id=None,
                            replied_at=now,
                            updated_at=now,
                        )
                    )
                    state.is_posted = True
                ok = True
                break
            except Exception:
                continue
        if ok:
            succeeded_count += 1
        else:
            failed_ids.append(rev.id)

    db.commit()
    processed_count = len(done_ids) + succeeded_count
    remaining = max(0, len(pending) - len(chunk))
    return {
        "total_reviews": total_reviews,
        "processed_count": processed_count,
        "newly_processed": succeeded_count,
        "succeeded_count": succeeded_count,
        "failed_count": len(failed_ids),
        "failed_ids": failed_ids,
        "remaining": remaining,
        "completed": remaining == 0,
    }
