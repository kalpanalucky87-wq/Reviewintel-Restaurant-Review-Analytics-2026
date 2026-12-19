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


def _format_answer_heading(question: str, language: str = "en") -> str:
    cleaned = re.sub(r"\s+", " ", (question or "").strip())
    if len(cleaned) > 84:
        cleaned = cleaned[:81].rstrip() + "..."
    if language == "kn":
        return f"ಉತ್ತರ: {cleaned}" if cleaned else "ಉತ್ತರ"
    return f"Answer: {cleaned}" if cleaned else "Answer"


class AssistantQueryIn(BaseModel):
    restaurant_id: Optional[int] = None
    question: str = Field(..., min_length=2, max_length=1000)
    language: str = Field(default="en", pattern="^(en|kn)$")


class TtsRequestIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=600)
    lang: str = Field(default="kn", pattern="^(en|kn)$")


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


def _try_groq_synthesis(
    restaurant_name: str,
    question: str,
    evidence: List[Review],
    language: str = "en",
) -> Optional[str]:
    """Delegate grounded review synthesis to the shared LLM client."""
    return synthesize_reviews(restaurant_name, question, evidence, language=language)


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
}


def _detect_question_language(question: str, requested_language: str) -> str:
    if re.search(r"[\u0C80-\u0CFF]", question or ""):
        return "kn"
    return requested_language if requested_language in ("en", "kn") else "en"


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


def _execute_assistant_query(
    db: Session,
    restaurant: Restaurant,
    question: str,
    t0: float,
    language: str = "en",
) -> AssistantQueryOut:
    language = _detect_question_language(question, language)
    norm_q = _normalize_question(question)
    cache_key = (restaurant.id, norm_q, language)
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
        heading = "ವಿಮರ್ಶೆಗಳಲ್ಲಿ ಉಲ್ಲೇಖವಿಲ್ಲ" if language == "kn" else "Not Mentioned in Reviews"
        if language == "kn":
            body = (
                f"'{question.strip()}' ಕುರಿತು ವಿಮರ್ಶೆಗಳಲ್ಲಿ ನೇರ ಉಲ್ಲೇಖ ಕಂಡುಬಂದಿಲ್ಲ, ಆದರೆ {restaurant.name} ಗೆ ಒಟ್ಟು "
                f"{all_total} ವಿಮರ್ಶೆಗಳಿವೆ (ಸರಾಸರಿ {all_avg_rating}★, {all_pos_pct}% ಧನಾತ್ಮಕ, {all_neg_pct}% ಋಣಾತ್ಮಕ). "
                f"ಗ್ರಾಹಕರು {top_pos_label} ಅನ್ನು ಮೆಚ್ಚುತ್ತಾರೆ ಮತ್ತು {top_neg_label} ಕುರಿತು ಸುಧಾರಣೆ ಬಯಸುತ್ತಾರೆ. "
                f"ವಿಮರ್ಶೆ ಪ್ರತ್ಯುತ್ತರಗಳಲ್ಲಿ ಗ್ರಾಹಕರಿಗೆ ಈ ಸೌಲಭ್ಯದ ಬಗ್ಗೆ ಪ್ರತಿಕ್ರಿಯೆ ಕೇಳುವುದು ಉತ್ತಮ ಅಭ್ಯಾಸ."
            )
        else:
            body = (
                f"No direct mentions of '{question.strip()}' appear in the {all_total} reviews for {restaurant.name}. "
                f"Overall data shows {all_avg_rating}★ avg ({all_pos_pct}% positive, {all_neg_pct}% negative), "
                f"with guests praising {top_pos_label} and flagging {top_neg_label}. "
                f"Best practice: mention this clearly on your listing and invite guests to share feedback on it in review replies."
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
    groq_answer = _try_groq_synthesis(restaurant.name, question, evidence, language=language)
    answer_heading = _format_answer_heading(question, language=language)

    if groq_answer:
        sections = [
            AssistantSectionOut(
                heading=answer_heading,
                body=groq_answer,
            )
        ]
    elif language == "kn":
        pos_hits = [r for r in evidence if r.sentiment == "Positive"]
        neg_hits = [r for r in evidence if r.sentiment == "Negative"]
        pos_cite = ", ".join(f"[{r.review_code}]" for r in pos_hits[:2]) or f"[{evidence[0].review_code}]"
        neg_cite = ", ".join(f"[{r.review_code}]" for r in neg_hits[:2]) or f"[{evidence[0].review_code}]"
        rec_lines = [
            f"- {top_pos_label} ವಿಭಾಗದಲ್ಲಿ ಗ್ರಾಹಕರು ಮೆಚ್ಚಿದ ಖಾದ್ಯಗಳನ್ನು ({pos_cite}) ಮೆನು ಹಾಗೂ ಆಫರ್‌ಗಳಲ್ಲಿ ಹೈಲೈಟ್ ಮಾಡಿ.",
            f"- {top_neg_label} ಕುರಿತು ಬಂದಿರುವ ದೂರುಗಳನ್ನು ({neg_cite}) ಆದ್ಯತೆಯ ಮೇಲೆ ಸರಿಪಡಿಸಿ.",
            "- ಹೊಸ ವಿಮರ್ಶೆಗಳಿಗೆ ಸಾರ್ವಜನಿಕವಾಗಿ ಉತ್ತರಿಸಿ ಮತ್ತು ಗುಣಮಟ್ಟವನ್ನು ನಿರಂತರವಾಗಿ ಪರಿಶೀಲಿಸಿ.",
            "- ಪೀಕ್ ಸಮಯದಲ್ಲಿ ಸೇವಾ ವೇಗ ಮತ್ತು ಸ್ವಚ್ಛತೆಯನ್ನು ನಿಯಮಿತವಾಗಿ ತಪಾಸಣೆ ಮಾಡಿ.",
        ]
        summary_kn = (
            f"{restaurant.name} ಗೆ ಒಟ್ಟು {all_total} ವಿಮರ್ಶೆಗಳಿದ್ದು ಸರಾಸರಿ ರೇಟಿಂಗ್ {all_avg_rating}★ ಆಗಿದೆ "
            f"({all_pos_pct}% ಧನಾತ್ಮಕ, {all_neg_pct}% ಋಣಾತ್ಮಕ). "
            f"ಪ್ರಮುಖ ಮೆಚ್ಚುಗೆಯ ಅಂಶಗಳು: {top_pos_label}; ಸುಧಾರಿಸಬೇಕಾದ ಅಂಶಗಳು: {top_neg_label}.\n\n"
            f"**ಪ್ರಮುಖ ಸಲಹೆಗಳು**\n" + "\n".join(rec_lines)
        )
        sections = [
            AssistantSectionOut(
                heading=answer_heading,
                body=summary_kn,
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
