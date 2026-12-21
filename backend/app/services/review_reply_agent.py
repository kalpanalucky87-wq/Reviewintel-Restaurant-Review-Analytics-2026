"""AI Review Reply Agent for classifying reviews (including Spam) and writing unique, review-grounded replies."""

from __future__ import annotations

import json
import re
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

_STYLE_ANGLES = (
    "Start with a warm, direct note about a specific dish or detail they mentioned; end with an upbeat invitation.",
    "Open by appreciating their visit and highlighting the exact moment or item from their review; close with a friendly sign-off.",
    "Begin with a personal, conversational greeting using their first name if available; focus on the kitchen or service detail they noted.",
    "Lead with gratitude for their candid note, reference their exact feedback point, and close warmly without clichés.",
    "Start by acknowledging the specific experience they described, keep the middle concrete, and end with a fresh, welcoming line.",
)


def detect_review_language(text: str) -> str:
    """Detect review language among English, Kannada, Hindi, Tamil, and Telugu."""
    sample = (text or "").strip()
    if not sample:
        return "English"
    for lang, pattern in _SCRIPT_RANGES:
        if pattern.search(sample):
            return lang
    return "English"


def is_heuristic_spam(review: Review) -> bool:
    """Detect obvious spam: links, phone numbers, ads/promos, or gibberish."""
    text = (review.review_text or "").strip()
    if len(text) < 4:
        return True
    if _URL_RE.search(text) or _PHONE_RE.search(text) or _PROMO_RE.search(text):
        return True
    if _REPEATED_CHAR_RE.search(text):
        return True
    alpha_chars = sum(1 for ch in text if ch.isalpha())
    if len(text) >= 8 and alpha_chars / max(1, len(text)) < 0.35:
        return True
    if (review.quality_status or "").strip().lower() in ("spam", "suspected fake"):
        return True
    return False


def extract_review_topics(review: Review) -> List[str]:
    """Extract canonical topics for metadata display only."""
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


def _token_set(text: str) -> Set[str]:
    return set(re.findall(r"[a-z0-9\u0900-\u0CFF]{2,}", (text or "").lower()))


def is_too_similar(candidate: str, existing_replies: List[str], threshold: float = 0.62) -> bool:
    """Return True if candidate reply shares too much wording with any existing reply."""
    cand_norm = re.sub(r"\s+", " ", (candidate or "").strip().lower())
    if not cand_norm:
        return False
    cand_tokens = _token_set(cand_norm)
    if not cand_tokens:
        return False
    for prev in existing_replies:
        prev_norm = re.sub(r"\s+", " ", (prev or "").strip().lower())
        if not prev_norm:
            continue
        if cand_norm == prev_norm:
            return True
        prev_tokens = _token_set(prev_norm)
        if not prev_tokens:
            continue
        overlap = len(cand_tokens & prev_tokens) / max(1, len(cand_tokens | prev_tokens))
        if overlap >= threshold:
            return True
    return False


def _extract_specific_detail(review_text: str) -> str:
    """Extract a concrete dish, timing, packaging, or dining detail from review text for fallback use."""
    text = (review_text or "").strip()
    patterns = (
        r"\b\d+\s*[- ]?(?:min|minute|minutes)\s+delivery\b",
        r"\bzero\s+wait\s+time\b",
        r"\bspill[- ]?proof\s+packaging\b",
        r"\bclean\s+dining\s+area\b",
        r"\bmasala\s+dosa\b",
        r"\bfilter\s+coffee\b",
        r"\bidli\s+vada\b",
        r"\brava\s+idli\b",
        r"\bkesari\s+bath\b",
        r"\bchole\s+bhature\b",
        r"\bbutter\s+chicken\b",
        r"\bpaneer\s+\w+\b",
        r"\bchicken\s+biryani\b",
        r"\bveg\s+biryani\b",
        r"\bthali\b",
        r"\bcoffee\b",
        r"\bdosa\b",
        r"\bidli\b",
        r"\bvada\b",
        r"\bbiryani\b",
        r"\bpackaging\b",
        r"\bdelivery\b",
        r"\bservice\b",
        r"\bambience\b",
    )
    for pat in patterns:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            return m.group(0).strip()
    # Fallback: take a short meaningful phrase from the review
    words = [w for w in re.findall(r"[A-Za-z0-9'-]+", text) if len(w) > 2]
    if len(words) >= 3:
        return " ".join(words[:4])
    return "your visit"


def _build_fallback_reply(
    *,
    review_text: str,
    sentiment: str,
    language: str,
    restaurant_name: str,
    reviewer_name: Optional[str] = None,
    variant: int = 0,
) -> str:
    """Varied 2-3 sentence fallback reply grounded in a specific detail from the review text."""
    detail = _extract_specific_detail(review_text)
    first_name = reviewer_name.strip().split()[0] if reviewer_name and reviewer_name.strip() else ""
    name_prefix = f"{first_name}, " if first_name else ""
    hi_prefix = f"Hi {first_name}, " if first_name else ""

    if language == "Kannada":
        if sentiment == "Positive":
            return (
                f"{hi_prefix}{restaurant_name} ನಲ್ಲಿ {detail} ನಿಮಗೆ ಇಷ್ಟವಾಗಿದೆ ಎಂದು ತಿಳಿದು ನಮಗೆ ಸಂತೋಷವಾಯಿತು. "
                "ನಿಮ್ಮ ಪ್ರೋತ್ಸಾಹಕ್ಕೆ ನಮ್ಮ ತಂಡವು ಹೃತ್ಪೂರ್ವಕವಾಗಿ ಕೃತಜ್ಞವಾಗಿದೆ, ಮುಂದಿನ ಬಾರಿ ಮತ್ತೆ ಭೇಟಿ ನೀಡಿ."
            )
        if sentiment == "Negative":
            return (
                f"{hi_prefix}{restaurant_name} ನಲ್ಲಿ {detail} ಕುರಿತು ನಿಮಗಾದ ಅನುಭವಕ್ಕೆ ಕ್ಷಮೆಯಾಚಿಸುತ್ತೇವೆ. "
                "ನಮ್ಮ ತಂಡದೊಂದಿಗೆ ಇದನ್ನು ತಕ್ಷಣ ಸರಿಪಡಿಸುತ್ತಿದ್ದೇವೆ, ದಯವಿಟ್ಟು ಇನ್ನೊಮ್ಮೆ ಅವಕಾಶ ನೀಡಿ."
            )
        return (
            f"{hi_prefix}{restaurant_name} ಕುರಿತು {detail} ಬಗ್ಗೆ ನಿಮ್ಮ ಪ್ರಾಮಾಣಿಕ ಅಭಿಪ್ರಾಯಕ್ಕೆ ಧನ್ಯವಾದಗಳು. "
            "ಸುಧಾರಿಸಬೇಕಾದ ಅಂಶಗಳ ಮೇಲೆ ನಾವು ಕೆಲಸ ಮಾಡುತ್ತಿದ್ದೇವೆ ಮತ್ತು ಮುಂದಿನ ಭೇಟಿಯಲ್ಲಿ ಇನ್ನಷ್ಟು ಉತ್ತಮ ಸೇವೆ ನೀಡುತ್ತೇವೆ."
        )

    if language == "Hindi":
        if sentiment == "Positive":
            return (
                f"{hi_prefix}{restaurant_name} में आपको {detail} पसंद आया, यह पढ़कर बहुत अच्छा लगा। "
                "आपके इस समर्थन के लिए हमारी पूरी टीम आभारी है, जल्द ही फिर पधारें।"
            )
        if sentiment == "Negative":
            return (
                f"{hi_prefix}{restaurant_name} में {detail} से जुड़ी परेशानी के लिए हम दिल से माफी चाहते हैं। "
                "हम अपनी टीम के साथ इसे तुरंत सुधार रहे हैं, कृपया हमें फिर से सेवा का अवसर दें।"
            )
        return (
            f"{hi_prefix}{restaurant_name} पर {detail} को लेकर आपकी राय के लिए शुक्रिया। "
            "हम अच्छे अनुभव को बनाए रखते हुए कमियों को दूर कर रहे हैं, अगली बार और बेहतर सेवा देंगे।"
        )

    if language == "Tamil":
        if sentiment == "Positive":
            return (
                f"{hi_prefix}{restaurant_name}-இல் {detail} உங்களுக்குப் பிடித்திருந்தது என்பதை அறிந்து மகிழ்ச்சி. "
                "உங்கள் அன்பிற்கு நன்றி, மீண்டும் விரைவில் வருகை தாருங்கள்."
            )
        if sentiment == "Negative":
            return (
                f"{hi_prefix}{restaurant_name}-இல் {detail} தொடர்பாக ஏற்பட்ட சிரமத்திற்கு வருந்துகிறோம். "
                "இதை உடனடியாக சரிசெய்ய நடவடிக்கை எடுத்து வருகிறோம், மீண்டும் ஒரு வாய்ப்பு தாருங்கள்."
            )
        return (
            f"{hi_prefix}{restaurant_name} பற்றி {detail} குறித்த உங்கள் கருத்திற்கு நன்றி. "
            "நல்ல விஷயங்களைத் தொடர்ந்து மேம்படுத்த வேண்டியவற்றை சரிசெய்து வருகிறோம்."
        )

    if language == "Telugu":
        if sentiment == "Positive":
            return (
                f"{hi_prefix}{restaurant_name}లో {detail} మీకు నచ్చినందుకు చాలా ఆనందంగా ఉంది. "
                "మీ ఆదరణకు ధన్యవాదాలు, త్వరలో మళ్లీ విచ్చేయండి."
            )
        if sentiment == "Negative":
            return (
                f"{hi_prefix}{restaurant_name}లో {detail} వల్ల కలిగిన అసౌకర్యానికి క్షమించండి. "
                "మా బృందంతో కలిసి దీనిని వెంటనే సరిదిద్దుతున్నాము, దయచేసి మరొకసారి అవకాశం ఇవ్వండి."
            )
        return (
            f"{hi_prefix}{restaurant_name}పై {detail} గురించి మీ అభిప్రాయానికి ధన్యవాదాలు. "
            "మెరుగుపరచాల్సిన అంశాలపై మేము పని చేస్తున్నాము, త్వరలో మళ్లీ కలుద్దాం."
        )

    if sentiment == "Positive":
        pos_variants = [
            (
                f"{hi_prefix}we're thrilled you enjoyed the {detail} at {restaurant_name}! "
                "Our team puts a lot of care into every order, and your note truly made our day. "
                "We'd love to welcome you back whenever you're craving more."
            ),
            (
                f"{name_prefix}it's wonderful to hear that {detail} hit the spot during your visit to {restaurant_name}. "
                "Your kind words mean a lot to everyone in our kitchen and dining room. "
                "Drop by again anytime for another memorable meal."
            ),
            (
                f"{hi_prefix}reading how much you liked the {detail} at {restaurant_name} is the best encouragement our staff could ask for! "
                "We're grateful for your support and look forward to serving you again."
            ),
            (
                f"{name_prefix}glad the {detail} stood out for you at {restaurant_name}! "
                "Feedback like yours keeps our team energized every single day. "
                "See you again soon for another great plate."
            ),
        ]
        return pos_variants[variant % len(pos_variants)]

    if sentiment == "Negative":
        neg_variants = [
            (
                f"{hi_prefix}we're truly sorry that {detail} fell short at {restaurant_name}. "
                "We're reviewing this directly with our kitchen and service leads so we get it right every time. "
                "Please give us another chance to make your next experience much better."
            ),
            (
                f"{name_prefix}please accept our sincere apologies regarding {detail} at {restaurant_name}. "
                "That isn't the standard we hold ourselves to, and we're taking immediate steps to fix it. "
                "We'd appreciate the opportunity to welcome you back and earn your trust."
            ),
            (
                f"{hi_prefix}thank you for calling out the issue with {detail} at {restaurant_name}—we're genuinely sorry for the letdown. "
                "Our team is tightening checks right away so this doesn't repeat. "
                "We hope you'll visit us again so we can serve you properly."
            ),
        ]
        return neg_variants[variant % len(neg_variants)]

    neu_variants = [
        (
            f"{hi_prefix}we appreciate your honest note on {detail} at {restaurant_name}. "
            "While we're glad parts of your visit went well, we're actively working on the areas that fell short. "
            "Next time you stop by, we aim to deliver a 5-star experience."
        ),
        (
            f"{name_prefix}thanks for sharing balanced feedback around {detail} at {restaurant_name}. "
            "Your observations help us fine-tune what needs work while keeping what you liked strong. "
            "We look forward to impressing you more on your next visit."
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
    existing_replies: Optional[List[str]] = None,
    avoid_reply: Optional[str] = None,
) -> Dict[str, Any]:
    """Classify a review and generate a unique 2-3 sentence reply grounded in the review's own text."""
    rating = float(review.rating_detail.overall_rating) if review.rating_detail else 3.0
    topics = extract_review_topics(review)
    language = detect_review_language(review.review_text)
    restaurant_name = review.restaurant.short_name if review.restaurant else "our restaurant"
    first_name = reviewer_name.strip().split()[0] if reviewer_name and reviewer_name.strip() else ""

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
    avoid_list: List[str] = list(existing_replies or [])
    if avoid_reply and avoid_reply.strip():
        avoid_list.append(avoid_reply.strip())

    if use_llm:
        max_attempts = 2 if avoid_list or regenerate else 1
        for attempt in range(max_attempts):
            style_idx = ( (review.id or 0) + variation_hint + attempt ) % len(_STYLE_ANGLES)
            style_guide = _STYLE_ANGLES[style_idx]
            recent_avoid = avoid_list[-3:] if avoid_list else []

            system_prompt = (
                "You are writing a unique, personal public reply on behalf of a restaurant owner.\n"
                "First classify the review into ONE of: Positive, Neutral, Negative, or Spam.\n"
                "Spam means: ads or promotions, links or phone numbers, random or meaningless text, or off-topic content not about the restaurant.\n"
                "Do NOT mark normal short restaurant reviews as Spam.\n"
                "If Spam: set sentiment=\"Spam\", reply=\"\", and topics=[].\n\n"
                "If NOT Spam, write a 2-3 sentence reply grounded directly in the customer's review text:\n"
                "- Mention at least ONE concrete detail from the review (such as Masala Dosa, Filter Coffee, 25-minute delivery, spill-proof packaging, Idli Vada, zero wait time, clean dining area, or whatever they actually wrote).\n"
                "- Do NOT use generic category words like 'Food Quality', 'Taste', or 'Staff Behaviour' as filler.\n"
                "- Vary your opening, structure, and closing every time. NEVER start with 'Thanks a ton' or 'Thank you so much' and NEVER end with 'Hope to see you back'.\n"
                "- Tone: Positive (4-5) = warm and grateful; Neutral (3) = thankful, acknowledging both good and bad points and promising to improve; Negative (1-2) = sincere apology for the specific issue, how we will fix it, and an invitation to return (never defensive).\n"
                "- Use the reviewer's first name if provided. Never promise refunds, discounts, or freebies.\n"
                "- Reply in the exact same language as the review (English, Kannada, Hindi, Tamil, or Telugu).\n"
                "- Also tag 1-3 relevant topics from ONLY: Food Quality, Taste, Staff Behaviour, Service Speed, Price, Cleanliness.\n\n"
                "Return ONLY valid JSON:\n"
                '{"sentiment":"Positive|Neutral|Negative|Spam","topics":["..."],"language":"English|Kannada|Hindi|Tamil|Telugu","reply":"..."}'
            )
            user_prompt = (
                f"Restaurant: {restaurant_name}\n"
                + (f"Reviewer First Name: {first_name}\n" if first_name else "")
                + f"Rating: {rating:.1f}/5 ({sentiment})\n"
                + f"Language: {language}\n"
                + f"Style Direction: {style_guide}\n"
                + f"Full Review Text: {review.review_text.strip()[:1400]}\n"
                + (
                    "Avoid repeating wording from these existing replies:\n- "
                    + "\n- ".join(r[:180] for r in recent_avoid)
                    + "\n"
                    if recent_avoid
                    else ""
                )
            )

            raw_llm = generate_chat_completion(
                [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.95 if (regenerate or attempt > 0) else 0.9,
                max_tokens=420,
            )
            parsed = _parse_agent_json(raw_llm)
            if not parsed:
                continue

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

            reply_text = str(parsed.get("reply") or "").strip()
            if not reply_text:
                continue

            if avoid_list and is_too_similar(reply_text, avoid_list) and attempt < max_attempts - 1:
                avoid_list.append(reply_text)
                continue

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
            if final_lang != "English":
                script_pat = dict(_SCRIPT_RANGES).get(final_lang)
                if script_pat and not script_pat.search(reply_text):
                    reply_text = _build_fallback_reply(
                        review_text=review.review_text,
                        sentiment=final_sentiment,
                        language=final_lang,
                        restaurant_name=restaurant_name,
                        reviewer_name=reviewer_name,
                        variant=(review.id or 0) + variation_hint + attempt,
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
            review_text=review.review_text,
            sentiment=sentiment,
            language=language,
            restaurant_name=restaurant_name,
            reviewer_name=reviewer_name,
            variant=(review.id or 0) + variation_hint,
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
    regenerate_all: bool = False,
    cursor_after_id: int = 0,
) -> Dict[str, Any]:
    """Process up to `batch_size` reviews (pending only, or all non-spam when regenerate_all=True)."""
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
            "next_cursor_id": 0,
            "remaining": 0,
            "completed": True,
        }

    review_ids = [r.id for r in all_reviews]
    existing_reply_rows = db.scalars(
        select(ReviewReply).where(ReviewReply.review_id.in_(review_ids))
    ).all()
    replies_by_id = {rr.review_id: rr for rr in existing_reply_rows}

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

    if review_ids_filter:
        target_set = set(review_ids_filter)
        pending = [r for r in all_reviews if r.id in target_set and r.id not in spam_ids]
    elif regenerate_all:
        pending = [
            r for r in all_reviews
            if r.id > cursor_after_id and r.id not in spam_ids
        ]
    else:
        done_ids = set(replies_by_id.keys()) | spam_ids
        pending = [r for r in all_reviews if r.id not in done_ids]

    if not pending:
        return {
            "total_reviews": total_reviews,
            "processed_count": total_reviews,
            "newly_processed": 0,
            "succeeded_count": 0,
            "failed_count": 0,
            "failed_ids": [],
            "next_cursor_id": cursor_after_id,
            "remaining": 0,
            "completed": True,
        }

    feedback_rows = db.execute(
        select(CustomerFeedback.review_id, CustomerFeedback.customer_name).where(
            CustomerFeedback.review_id.in_([r.id for r in pending])
        )
    ).all()
    reviewer_names = {rid: cname for rid, cname in feedback_rows if rid and cname}

    recent_saved_replies: List[str] = [
        rr.reply_text for rr in existing_reply_rows[-25:] if rr.reply_text
    ]

    now = datetime.now(timezone.utc)
    chunk = pending[: max(1, min(50, int(batch_size)))]
    succeeded_count = 0
    failed_ids: List[int] = []

    for idx, rev in enumerate(chunk):
        old_reply = replies_by_id.get(rev.id)
        ok = False
        for attempt in range(2):
            try:
                res = analyze_and_generate_reply(
                    rev,
                    regenerate=(regenerate_all or attempt > 0),
                    use_llm=True,
                    reviewer_name=reviewer_names.get(rev.id),
                    variation_hint=idx + attempt,
                    existing_replies=recent_saved_replies,
                    avoid_reply=old_reply.reply_text if old_reply else None,
                )
                state = upsert_review_ai_state(db, rev, res, commit=False)
                if not res["is_spam"] and res["reply"].strip():
                    reply_txt = res["reply"].strip()
                    if old_reply is not None:
                        old_reply.reply_text = reply_txt
                        old_reply.owner_name = owner_name or old_reply.owner_name
                        old_reply.updated_at = now
                    else:
                        db.add(
                            ReviewReply(
                                review_id=rev.id,
                                restaurant_id=rev.restaurant_id,
                                owner_name=owner_name or "Owner",
                                reply_text=reply_txt,
                                offer_id=None,
                                replied_at=now,
                                updated_at=now,
                            )
                        )
                    state.is_posted = True
                    recent_saved_replies.append(reply_txt)
                    if len(recent_saved_replies) > 30:
                        recent_saved_replies = recent_saved_replies[-30:]
                ok = True
                break
            except Exception:
                continue
        if ok:
            succeeded_count += 1
        else:
            failed_ids.append(rev.id)

    db.commit()
    next_cursor_id = chunk[-1].id if chunk else cursor_after_id
    remaining = max(0, len(pending) - len(chunk))
    return {
        "total_reviews": total_reviews,
        "processed_count": total_reviews - remaining,
        "newly_processed": succeeded_count,
        "succeeded_count": succeeded_count,
        "failed_count": len(failed_ids),
        "failed_ids": failed_ids,
        "next_cursor_id": next_cursor_id,
        "remaining": remaining,
        "completed": remaining == 0,
    }
