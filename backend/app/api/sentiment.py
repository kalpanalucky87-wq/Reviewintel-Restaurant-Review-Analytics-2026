from collections import defaultdict
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models import Restaurant, Review
from app.schemas.review import (
    AspectSentimentOut,
    ComplaintHighlightOut,
    SentimentAnalyzeIn,
    SentimentAnalyzeOut,
    SentimentSummaryOut,
)
from app.services.nlp_sentiment import ASPECT_KEYWORDS, analyze_review_sentiment

router = APIRouter(prefix="/api/sentiment", tags=["Sentiment Analysis"])


@router.post("/analyze", response_model=SentimentAnalyzeOut)
def analyze_text(payload: SentimentAnalyzeIn) -> SentimentAnalyzeOut:
    """Run Python NLP sentiment and aspect classification on review text."""
    result = analyze_review_sentiment(
        payload.review_text, overall_rating=payload.overall_rating
    )
    return SentimentAnalyzeOut(**result)


@router.get("/summary", response_model=SentimentSummaryOut)
def get_sentiment_summary(
    restaurant_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
) -> SentimentSummaryOut:
    """Compute overall, 8-aspect sentiment distribution, and real recurring complaints."""
    stmt = (
        select(Review)
        .join(Restaurant, Restaurant.id == Review.restaurant_id)
        .where(
            Review.quality_status != "Excluded Duplicate",
            Restaurant.slug.like("zomato-%"),
        )
    )
    if restaurant_id is not None:
        stmt = stmt.where(Review.restaurant_id == restaurant_id)

    reviews = db.scalars(stmt).all()
    total = len(reviews)

    pos_total = sum(1 for r in reviews if r.sentiment == "Positive")
    neu_total = sum(1 for r in reviews if r.sentiment == "Neutral")
    neg_total = sum(1 for r in reviews if r.sentiment == "Negative")

    aspect_counts = defaultdict(lambda: {"total": 0, "pos": 0, "neu": 0, "neg": 0})
    neg_examples_by_aspect = defaultdict(list)

    for r in reviews:
        for asp in r.aspects or []:
            aspect_counts[asp]["total"] += 1
            if r.sentiment == "Positive":
                aspect_counts[asp]["pos"] += 1
            elif r.sentiment == "Negative":
                aspect_counts[asp]["neg"] += 1
                neg_examples_by_aspect[asp].append(r)
            else:
                aspect_counts[asp]["neu"] += 1

    ordered_aspects = list(ASPECT_KEYWORDS.keys())
    for extra in aspect_counts:
        if extra not in ordered_aspects:
            ordered_aspects.append(extra)

    aspect_items = []
    for name in ordered_aspects:
        st = aspect_counts[name]
        t = st["total"]
        if t == 0:
            aspect_items.append(
                AspectSentimentOut(
                    name=name, total=0, positive_pct=0, neutral_pct=0, negative_pct=0
                )
            )
            continue
        p_pct = round((st["pos"] / t) * 100)
        n_pct = round((st["neg"] / t) * 100)
        m_pct = max(0, 100 - p_pct - n_pct)
        aspect_items.append(
            AspectSentimentOut(
                name=name,
                total=t,
                positive_pct=p_pct,
                neutral_pct=m_pct,
                negative_pct=n_pct,
            )
        )

    recurring_complaints = []
    sorted_neg_aspects = sorted(
        neg_examples_by_aspect.items(),
        key=lambda kv: len(kv[1]),
        reverse=True,
    )[:3]
    for asp, neg_list in sorted_neg_aspects:
        sample = neg_list[0]
        snippet = sample.review_text[:180].strip()
        if len(sample.review_text) > 180:
            snippet += "..."
        recurring_complaints.append(
            ComplaintHighlightOut(
                title=f"{asp} Issues",
                mentions=len(neg_list),
                tone="negative",
                aspect=asp,
                description=f'"{snippet}"',
                sample_review_code=sample.review_code,
            )
        )

    pos_pct = round((pos_total / total) * 100) if total else 0
    neg_pct = round((neg_total / total) * 100) if total else 0
    neu_pct = max(0, 100 - pos_pct - neg_pct) if total else 0

    return SentimentSummaryOut(
        total_reviews=total,
        positive_pct=pos_pct,
        neutral_pct=neu_pct,
        negative_pct=neg_pct,
        aspects=aspect_items,
        recurring_complaints=recurring_complaints,
    )
