"""AI Review Reply Agent for analyzing a review and drafting an owner reply."""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

from app.models import Review
from app.services.llm_client import generate_chat_completion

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


def detect_review_language(text: str) -> str:
    """Detect review language among English, Kannada, Hindi, Tamil, and Telugu."""
    sample = (text or "").strip()
    if not sample:
        return "English"
    for lang, pattern in _SCRIPT_RANGES:
        if pattern.search(sample):
            return lang
    return "English"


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
) -> str:
    """Deterministic 2-4 sentence fallback reply when LLM is unavailable."""
    topic_str = ", ".join(topics[:2]) if topics else "your experience"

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

    # English default
    if sentiment == "Positive":
        return (
            f"Thank you so much for dining with us at {restaurant_name} and sharing your kind words! "
            f"We are truly grateful that you enjoyed our {topic_str.lower()} during your visit. "
            "Our team looks forward to welcoming you back again soon."
        )
    if sentiment == "Negative":
        return (
            f"We sincerely apologize for the experience you had at {restaurant_name}. "
            f"We take full responsibility for the issue with {topic_str.lower()} and are addressing it with our team right away so it does not happen again. "
            "We would be grateful for another chance to welcome you back and serve you better."
        )
    return (
        f"Thank you for taking the time to share your balanced feedback about {restaurant_name}. "
        f"We appreciate what you enjoyed and have noted your points regarding {topic_str.lower()} so our team can improve. "
        "We hope to welcome you again soon for an even better experience."
    )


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
) -> Dict[str, Any]:
    """Analyze a review's sentiment/topics/language and generate an owner reply."""
    rating = float(review.rating_detail.overall_rating) if review.rating_detail else 3.0
    sentiment = resolve_sentiment(rating, review.sentiment)
    topics = extract_review_topics(review)
    language = detect_review_language(review.review_text)
    restaurant_name = review.restaurant.short_name if review.restaurant else "our restaurant"

    system_prompt = (
        "You are an AI review-reply agent writing public replies on behalf of a restaurant owner.\n"
        "Analyze the review's sentiment (Positive, Neutral, or Negative), rating (1-5), "
        "and main topics from ONLY: Food Quality, Taste, Staff Behaviour, Service Speed, Price, Cleanliness.\n\n"
        "Strict Reply Rules:\n"
        "1. If POSITIVE (rating 4-5): write a warm thank-you reply, mention the specific things the customer praised (e.g. dish or staff), say we are grateful, and invite them to visit again.\n"
        "2. If NEGATIVE (rating 1-2): write a sincere apology, mention the specific problem they raised, take responsibility without making excuses, say what we will do to improve, and invite them back. Never be defensive or argue.\n"
        "3. If NEUTRAL (rating 3): thank them for the feedback, acknowledge both the good and the bad points, and promise to improve.\n"
        "4. Length: 2-4 sentences, polite, professional, and personal. Use the reviewer's first name only if it appears in the review. Do NOT copy the review text word-for-word, and do NOT promise refunds, discounts, or freebies.\n"
        "5. Language: reply in the exact same language as the review (English, Kannada, Hindi, Tamil, or Telugu).\n\n"
        "Return ONLY valid JSON with keys:\n"
        '{"sentiment":"Positive|Neutral|Negative","topics":["..."],"language":"English|Kannada|Hindi|Tamil|Telugu","reply":"..."}'
    )
    user_prompt = (
        f"Restaurant: {restaurant_name}\n"
        f"Rating: {rating:.1f}/5\n"
        f"Detected Language: {language}\n"
        f"Initial Topics: {', '.join(topics)}\n"
        f"Review Text: {review.review_text.strip()[:1200]}\n"
        + ("Please use fresh, varied wording." if regenerate else "")
    )

    raw_llm = generate_chat_completion(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        temperature=0.68 if regenerate else 0.45,
        max_tokens=420,
    )
    parsed = _parse_agent_json(raw_llm)

    if parsed and isinstance(parsed.get("reply"), str) and parsed["reply"].strip():
        llm_sent = str(parsed.get("sentiment") or "").strip().capitalize()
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
        # Ensure non-English script reviews actually get a reply in that script
        if final_lang != "English":
            script_pat = dict(_SCRIPT_RANGES).get(final_lang)
            if script_pat and not script_pat.search(reply_text):
                reply_text = _build_fallback_reply(
                    sentiment=final_sentiment,
                    topics=final_topics,
                    language=final_lang,
                    restaurant_name=restaurant_name,
                )
        return {
            "review_id": review.id,
            "sentiment": final_sentiment,
            "rating": round(rating, 1),
            "topics": final_topics,
            "language": final_lang,
            "reply": reply_text,
            "used_llm": True,
        }

    return {
        "review_id": review.id,
        "sentiment": sentiment,
        "rating": round(rating, 1),
        "topics": topics,
        "language": language,
        "reply": _build_fallback_reply(
            sentiment=sentiment,
            topics=topics,
            language=language,
            restaurant_name=restaurant_name,
        ),
        "used_llm": False,
    }
