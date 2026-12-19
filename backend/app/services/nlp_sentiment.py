from typing import Dict, List, Optional, Tuple

POSITIVE_WORDS = {
    "amazing", "attentive", "best", "bright", "clean", "comfortable", "cozy",
    "crisp", "delicious", "excellent", "fantastic", "fresh", "friendly",
    "generous", "gleaming", "great", "helpful", "hot", "impressive", "lovely",
    "memorable", "neat", "outstanding", "perfect", "polite", "quick", "rich",
    "spotless", "standout", "steaming", "superb", "unforgettable", "warm", "wonderful",
}

NEGATIVE_WORDS = {
    "awful", "bad", "cold", "crowded", "delay", "delayed", "dirty", "disappointing",
    "expensive", "hard", "horrible", "late", "leaked", "leaking", "long", "loose",
    "lukewarm", "messy", "overpriced", "poor", "pricey", "rude", "slow", "soggy",
    "spilled", "stale", "steep", "terrible", "tilted", "unfriendly", "wait", "waited",
    "waiting", "worst",
}

ASPECT_KEYWORDS: Dict[str, Tuple[str, ...]] = {
    "Food Quality": ("food", "dish", "pasta", "bass", "salmon", "risotto", "octopus", "carrots", "portion", "fresh", "cooked", "duck", "bread", "soup"),
    "Taste": ("taste", "tasted", "flavor", "flavour", "delicious", "seasoning", "focaccia", "tagliatelle", "trout", "savoury", "savory", "bland"),
    "Cleanliness": ("clean", "cleanliness", "spotless", "restroom", "restrooms", "gleaming", "hygiene", "dirty", "messy", "sanitary"),
    "Ambience": ("ambience", "ambiance", "patio", "lighting", "noise", "atmosphere", "cozy", "firepit", "music", "seating", "decor"),
    "Staff Behaviour": ("staff", "server", "host", "hostess", "waiter", "waitress", "service", "hospitality", "manager", "rude", "friendly", "attentive"),
    "Price": ("price", "pricey", "expensive", "value", "bill", "cost", "worth", "overpriced", "steep", "affordable", "portion"),
    "Delivery": ("delivery", "takeout", "courier", "bag", "packaging", "container", "lid", "lids", "leaked", "spilled", "box", "transit"),
    "Waiting Time": ("wait", "waited", "waiting", "minutes", "reservation", "late", "delay", "delayed", "slow", "seating", "queue"),
}


def _tokenize(text: str) -> List[str]:
    return [tok.strip(".,!?;:\"'()[]{}").lower() for tok in text.split() if tok.strip()]


def calculate_overall_rating(
    food_quality: Optional[float] = None,
    service_quality: Optional[float] = None,
    cleanliness: Optional[float] = None,
    ambience: Optional[float] = None,
    value_for_money: Optional[float] = None,
    fallback_overall: Optional[float] = None,
) -> float:
    """Calculate rounded overall rating from provided 1-5 category ratings."""
    scores = [
        float(s)
        for s in (food_quality, service_quality, cleanliness, ambience, value_for_money)
        if s is not None
    ]
    if scores:
        return round(sum(scores) / len(scores), 2)
    return round(float(fallback_overall or 3.0), 2)


def analyze_review_sentiment(
    review_text: str, overall_rating: Optional[float] = None
) -> dict:
    """Classify overall sentiment and extract aspect-level sentiment from review text."""
    tokens = _tokenize(review_text)
    lower_text = review_text.lower()

    pos_hits = sum(1 for tok in tokens if tok in POSITIVE_WORDS)
    neg_hits = sum(1 for tok in tokens if tok in NEGATIVE_WORDS)

    score = pos_hits - neg_hits
    if overall_rating is not None:
        if overall_rating >= 4.0:
            score += 1.5
        elif overall_rating <= 2.5:
            score -= 1.5

    if score > 0.4:
        sentiment = "Positive"
    elif score < -0.4:
        sentiment = "Negative"
    else:
        sentiment = "Neutral"

    total_signal = pos_hits + neg_hits
    confidence = min(0.98, round(0.62 + 0.08 * total_signal, 2))

    detected_aspects: List[str] = []
    aspect_sentiments: Dict[str, str] = {}
    for aspect_name, keywords in ASPECT_KEYWORDS.items():
        if any(kw in tokens or kw in lower_text for kw in keywords):
            detected_aspects.append(aspect_name)
            aspect_sentiments[aspect_name] = sentiment

    if not detected_aspects:
        detected_aspects = ["Food Quality"]
        aspect_sentiments["Food Quality"] = sentiment

    return {
        "sentiment": sentiment,
        "confidence": confidence,
        "aspects": detected_aspects,
        "aspect_sentiments": aspect_sentiments,
        "positive_keywords": pos_hits,
        "negative_keywords": neg_hits,
    }
