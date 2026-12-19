"""Core business report generation, comparison, and customer feedback services."""

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import re
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.services.llm_client import synthesize_reviews as _try_groq_synthesis
from app.api.insights import ASPECT_ACTIONS
from app.models import (
    BusinessReport,
    CustomerFeedback,
    Restaurant,
    Review,
    ReviewRating,
)
from app.services.agentic_ai import clean_display_text
from app.services.nlp_sentiment import analyze_review_sentiment
from app.services.review_metrics import compute_review_metrics

FOOD_ASPECTS = {"Food Quality", "Taste", "Cleanliness"}
SERVICE_ASPECTS = {"Staff Behaviour", "Waiting Time", "Delivery"}


def resolve_zomato_restaurant(db: Session, restaurant_id: Optional[int]) -> Optional[Restaurant]:
    if restaurant_id is not None:
        return db.scalar(
            select(Restaurant).where(
                Restaurant.id == restaurant_id,
                Restaurant.slug.like("zomato-%"),
            )
        )
    return db.scalar(
        select(Restaurant)
        .where(Restaurant.slug.like("zomato-%"), Restaurant.name.ilike("Mane Thindi"))
        .order_by(Restaurant.id.asc())
    ) or db.scalar(
        select(Restaurant)
        .where(Restaurant.slug.like("zomato-%"))
        .order_by(Restaurant.id.asc())
    )


def resolve_date_range(
    report_type: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    anchor_date: Optional[date] = None,
) -> Tuple[date, date, date, date]:
    """Return (start_date, end_date, prev_start_date, prev_end_date) and validate ranges."""
    ref = anchor_date or date.today()

    if report_type == "daily":
        s_date, e_date = ref, ref
    elif report_type == "weekly":
        e_date = ref
        s_date = ref - timedelta(days=6)
    elif report_type == "monthly":
        e_date = ref
        s_date = ref - timedelta(days=29)
    elif report_type == "custom":
        if start_date is None or end_date is None:
            raise ValueError("Custom reports require both start_date and end_date.")
        if start_date > end_date:
            raise ValueError("start_date cannot be after end_date.")
        if (end_date - start_date).days > 730:
            raise ValueError("Custom date range cannot exceed 730 days.")
        s_date, e_date = start_date, end_date
    else:
        raise ValueError(f"Unsupported report_type: {report_type}")

    span_days = (e_date - s_date).days + 1
    prev_end = s_date - timedelta(days=1)
    prev_start = prev_end - timedelta(days=span_days - 1)
    return s_date, e_date, prev_start, prev_end


def query_reviews_in_range(
    db: Session, restaurant_id: int, start_date: date, end_date: date
) -> List[Review]:
    """Load verified reviews for a restaurant within [start_date, end_date]."""
    return (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail), joinedload(Review.restaurant))
            .where(
                Review.restaurant_id == restaurant_id,
                Review.quality_status != "Excluded Duplicate",
                Review.review_date >= start_date,
                Review.review_date <= end_date,
            )
            .order_by(Review.review_date.desc(), Review.id.desc())
        )
        .unique()
        .all()
    )


def query_feedback_in_range(
    db: Session, restaurant_id: int, start_date: date, end_date: date
) -> List[Dict[str, Any]]:
    """Query latest customer_feedback rows from PostgreSQL respecting the selected date range."""
    rows = db.execute(
        select(CustomerFeedback, Review.review_code, Review.review_date)
        .outerjoin(Review, Review.id == CustomerFeedback.review_id)
        .where(CustomerFeedback.restaurant_id == restaurant_id)
        .order_by(CustomerFeedback.submitted_at.desc(), CustomerFeedback.id.desc())
    ).all()

    results: List[Dict[str, Any]] = []
    for fb, rev_code, rev_date in rows:
        effective_date = rev_date or fb.submitted_at.date()
        if effective_date < start_date or effective_date > end_date:
            continue
        results.append(
            {
                "id": fb.id,
                "restaurant_id": fb.restaurant_id,
                "review_id": fb.review_id,
                "review_code": rev_code,
                "customer_name": fb.customer_name,
                "rating": float(fb.rating),
                "comment_text": clean_display_text(fb.comment_text),
                "sentiment": fb.sentiment,
                "category": fb.category,
                "submitted_at": fb.submitted_at.isoformat(),
            }
        )
    return results


def _compute_food_and_service_scores(reviews: List[Review]) -> Dict[str, Any]:
    if not reviews:
        return {
            "food_quality_score": 0.0,
            "food_quality_pct": 0,
            "service_score": 0.0,
            "service_pct": 0,
        }

    food_ratings: List[float] = []
    food_total = 0
    food_pos = 0
    service_ratings: List[float] = []
    service_total = 0
    service_pos = 0

    for r in reviews:
        overall = float(r.rating_detail.overall_rating) if r.rating_detail else 3.0
        aspects = set(r.aspects or [])

        if (r.rating_detail and r.rating_detail.food_score is not None) or (
            aspects & FOOD_ASPECTS
        ):
            score_val = (
                float(r.rating_detail.food_score)
                if (r.rating_detail and r.rating_detail.food_score is not None)
                else overall
            )
            food_ratings.append(score_val)
            food_total += 1
            if r.sentiment == "Positive":
                food_pos += 1

        if (r.rating_detail and r.rating_detail.service_score is not None) or (
            aspects & SERVICE_ASPECTS
        ):
            score_val = (
                float(r.rating_detail.service_score)
                if (r.rating_detail and r.rating_detail.service_score is not None)
                else overall
            )
            service_ratings.append(score_val)
            service_total += 1
            if r.sentiment == "Positive":
                service_pos += 1

    return {
        "food_quality_score": round(sum(food_ratings) / len(food_ratings), 2)
        if food_ratings
        else 0.0,
        "food_quality_pct": round((food_pos / food_total) * 100) if food_total else 0,
        "service_score": round(sum(service_ratings) / len(service_ratings), 2)
        if service_ratings
        else 0.0,
        "service_pct": round((service_pos / service_total) * 100)
        if service_total
        else 0,
    }


def _compute_customer_satisfaction(metrics: Dict[str, Any]) -> Tuple[int, str]:
    total = metrics["total_reviews"]
    if total == 0:
        return 0, "No Data"
    score = round(
        (float(metrics["avg_rating"]) / 5.0) * 50.0 + float(metrics["positive_pct"]) * 0.5
    )
    score = max(0, min(100, score))
    if score >= 75:
        label = "Strong"
    elif score >= 55:
        label = "Moderate"
    else:
        label = "Needs Attention"
    return score, label


def _build_rating_trend(
    reviews: List[Review], start_date: date, end_date: date
) -> List[Dict[str, Any]]:
    if not reviews:
        return []
    span_days = (end_date - start_date).days + 1
    buckets: Dict[str, List[Review]] = defaultdict(list)

    for r in reviews:
        if span_days > 90:
            key = r.review_date.strftime("%Y-%m")
        elif span_days > 21:
            week_start = r.review_date - timedelta(days=r.review_date.weekday())
            key = week_start.isoformat()
        else:
            key = r.review_date.isoformat()
        buckets[key].append(r)

    trend = []
    for key in sorted(buckets.keys()):
        group = buckets[key]
        avg_r = round(
            sum(
                float(item.rating_detail.overall_rating) if item.rating_detail else 3.0
                for item in group
            )
            / len(group),
            2,
        )
        trend.append(
            {
                "label": key,
                "avg_rating": avg_r,
                "review_count": len(group),
                "positive_count": sum(1 for item in group if item.sentiment == "Positive"),
                "negative_count": sum(1 for item in group if item.sentiment == "Negative"),
            }
        )
    return trend


def _build_recommendations(
    restaurant: Restaurant,
    reviews: List[Review],
    metrics: Dict[str, Any],
) -> List[str]:
    if not reviews:
        return []

    negative_reviews = [r for r in reviews if r.sentiment == "Negative"]
    evidence_sample = (negative_reviews or reviews)[:5]
    groq_text = _try_groq_synthesis(
        restaurant.name,
        (
            f"Based on {metrics['total_reviews']} reviews (avg rating {metrics['avg_rating']}, "
            f"{metrics['positive_pct']}% positive, {metrics['negative_pct']}% negative), "
            "give 3 concise actionable improvement recommendations citing review codes."
        ),
        evidence_sample,
    )
    if groq_text:
        lines = [
            re.sub(r"^[-*\d.)\s]+", "", line).strip()
            for line in groq_text.splitlines()
            if line.strip()
        ]
        if lines:
            return lines[:4]

    recs: List[str] = []
    complained = metrics.get("complained_aspects") or []
    for item in complained[:3]:
        asp = item["name"]
        actions = ASPECT_ACTIONS.get(asp, [f"Review negative customer mentions around {asp}."])
        matching_code = next(
            (r.review_code for r in negative_reviews if asp in (r.aspects or [])),
            None,
        )
        cite = f" (cited in {matching_code})" if matching_code else ""
        recs.append(
            f"{asp} ({item['pct']}% negative across {item['count']} mentions{cite}): {actions[0]}"
        )

    appreciated = metrics.get("appreciated_aspects") or []
    if appreciated:
        top = appreciated[0]
        recs.append(
            f"Sustain {top['name']} strength ({top['pct']}% positive across {top['count']} mentions) across all shifts."
        )

    if not recs:
        recs.append(
            f"Maintain quality consistency across the {metrics['total_reviews']} reviewed orders (avg rating {metrics['avg_rating']:.1f}★)."
        )
    return recs


def build_report_payload(
    db: Session,
    restaurant: Restaurant,
    report_type: str,
    start_date: date,
    end_date: date,
    prev_start: date,
    prev_end: date,
) -> Dict[str, Any]:
    """Build complete structured analytics payload for a report and comparison window."""
    reviews = query_reviews_in_range(db, restaurant.id, start_date, end_date)
    prev_reviews = query_reviews_in_range(db, restaurant.id, prev_start, prev_end)

    metrics = compute_review_metrics(reviews)
    prev_metrics = compute_review_metrics(prev_reviews)
    domain_scores = _compute_food_and_service_scores(reviews)
    sat_score, sat_label = _compute_customer_satisfaction(metrics)
    trend = _build_rating_trend(reviews, start_date, end_date)
    recommendations = _build_recommendations(restaurant, reviews, metrics)
    feedback_items = query_feedback_in_range(db, restaurant.id, start_date, end_date)
    try:
        from app.services.customer_requests import get_customer_requests
        req_data = get_customer_requests(db, restaurant, start_date=start_date, end_date=end_date)
        top_customer_requests = [
            {
                "title": r["title"],
                "request_type": r["request_type"],
                "dish_name": r["dish_name"] or "",
                "customer_count": r["customer_count"],
                "priority": r["priority"],
                "status": r["status"],
            }
            for r in (req_data.get("items") or [])[:10]
        ]
    except Exception:
        top_customer_requests = []

    has_data = metrics["total_reviews"] > 0 or len(feedback_items) > 0
    message = (
        ""
        if has_data
        else f"No review or feedback data available between {start_date.isoformat()} and {end_date.isoformat()}."
    )

    feedback_count = len(feedback_items)
    feedback_avg_rating = (
        round(sum(f["rating"] for f in feedback_items) / feedback_count, 2)
        if feedback_count
        else 0.0
    )

    title_prefix = {
        "daily": "Daily Business Report",
        "weekly": "Weekly Business Report",
        "monthly": "Monthly Business Report",
        "custom": "Custom Range Business Report",
    }.get(report_type, "Business Report")

    return {
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.name,
        "report_type": report_type,
        "title": f"{title_prefix} — {restaurant.short_name}",
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "has_data": has_data,
        "message": message,
        "total_reviews": metrics["total_reviews"],
        "avg_rating": metrics["avg_rating"],
        "positive_count": metrics["positive_count"],
        "negative_count": metrics["negative_count"],
        "neutral_count": metrics["neutral_count"],
        "positive_pct": metrics["positive_pct"],
        "negative_pct": metrics["negative_pct"],
        "neutral_pct": metrics["neutral_pct"],
        **domain_scores,
        "customer_satisfaction_score": sat_score,
        "satisfaction_label": sat_label,
        "rating_distribution": metrics["rating_distribution"],
        "rating_trend": trend,
        "aspect_scores": metrics["aspect_scores"],
        "appreciated_aspects": metrics["appreciated_aspects"],
        "complained_aspects": metrics["complained_aspects"],
        "recommendations": recommendations,
        "top_customer_requests": top_customer_requests,
        "comparison": {
            "prev_start_date": prev_start.isoformat(),
            "prev_end_date": prev_end.isoformat(),
            "prev_total_reviews": prev_metrics["total_reviews"],
            "prev_avg_rating": prev_metrics["avg_rating"],
            "prev_positive_pct": prev_metrics["positive_pct"],
            "delta_reviews": metrics["total_reviews"] - prev_metrics["total_reviews"],
            "delta_rating": round(
                float(metrics["avg_rating"]) - float(prev_metrics["avg_rating"]), 2
            ),
            "delta_positive_pct": metrics["positive_pct"] - prev_metrics["positive_pct"],
        },
        "feedback_count": feedback_count,
        "feedback_avg_rating": feedback_avg_rating,
    }


def _latest_review_date(db: Session, restaurant_id: int) -> Optional[date]:
    """Return the most recent non-excluded review date for a restaurant, if any."""
    return db.scalar(
        select(func.max(Review.review_date)).where(
            Review.restaurant_id == restaurant_id,
            Review.quality_status != "Excluded Duplicate",
        )
    )


def generate_and_save_report(
    db: Session,
    restaurant: Restaurant,
    report_type: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    anchor_date: Optional[date] = None,
    is_scheduled: bool = False,
) -> Dict[str, Any]:
    """Generate a business report from real PostgreSQL data and persist to Report History."""
    effective_anchor = anchor_date
    if effective_anchor is None and report_type in ("daily", "weekly", "monthly"):
        effective_anchor = _latest_review_date(db, restaurant.id) or date.today()

    s_date, e_date, prev_s, prev_e = resolve_date_range(
        report_type=report_type,
        start_date=start_date,
        end_date=end_date,
        anchor_date=effective_anchor,
    )
    payload = build_report_payload(
        db=db,
        restaurant=restaurant,
        report_type=report_type,
        start_date=s_date,
        end_date=e_date,
        prev_start=prev_s,
        prev_end=prev_e,
    )

    record = BusinessReport(
        restaurant_id=restaurant.id,
        report_type=report_type,
        title=payload["title"],
        start_date=s_date,
        end_date=e_date,
        total_reviews=payload["total_reviews"],
        avg_rating=payload["avg_rating"],
        positive_pct=payload["positive_pct"],
        summary_payload=payload,
        is_scheduled=is_scheduled,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return enrich_report_with_live_feedback(db, record)


def enrich_report_with_live_feedback(
    db: Session, record: BusinessReport
) -> Dict[str, Any]:
    """Combine stored BusinessReport with live customer_feedback rows in the same range."""
    data = dict(record.summary_payload or {})
    feedback_items = query_feedback_in_range(
        db, record.restaurant_id, record.start_date, record.end_date
    )
    feedback_count = len(feedback_items)
    feedback_avg = (
        round(sum(item["rating"] for item in feedback_items) / feedback_count, 2)
        if feedback_count
        else 0.0
    )
    data["id"] = record.id
    data["is_scheduled"] = record.is_scheduled
    data["created_at"] = record.created_at
    data["feedback_items"] = feedback_items
    data["feedback_count"] = feedback_count
    data["feedback_avg_rating"] = feedback_avg
    return data


def submit_customer_feedback(
    db: Session,
    restaurant: Restaurant,
    rating: float,
    comment_text: str,
    customer_name: Optional[str] = None,
    category: Optional[str] = None,
) -> Dict[str, Any]:
    """Validate/sanitize feedback, create linked Review + CustomerFeedback rows in PostgreSQL."""
    sanitized_comment = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", comment_text).strip()
    if len(sanitized_comment) < 5:
        raise ValueError("Comment must contain at least 5 non-whitespace characters.")

    sanitized_name = (
        re.sub(r"[\x00-\x1f]", "", customer_name).strip()[:100]
        if customer_name and customer_name.strip()
        else None
    )

    nlp = analyze_review_sentiment(sanitized_comment, overall_rating=rating)
    sentiment = nlp["sentiment"]
    aspects = list(nlp["aspects"] or [])
    if category and category.strip():
        chosen_category = category.strip()[:64]
        if chosen_category not in aspects:
            aspects.insert(0, chosen_category)
    else:
        chosen_category = aspects[0] if aspects else "Food Quality"

    max_id = db.scalar(select(func.max(Review.id))) or 0
    next_num = max(1300, max_id + 1)
    review_code = f"Z-U{next_num}"
    while db.scalar(select(Review).where(Review.review_code == review_code)):
        next_num += 1
        review_code = f"Z-U{next_num}"

    today = date.today()
    now_utc = datetime.now(timezone.utc)

    review = Review(
        review_code=review_code,
        restaurant_id=restaurant.id,
        review_text=sanitized_comment,
        sentiment=sentiment,
        aspects=aspects,
        quality_status="Verified",
        review_date=today,
    )
    db.add(review)
    db.flush()

    rating_row = ReviewRating(
        review_id=review.id,
        overall_rating=round(float(rating), 2),
        food_score=round(float(rating), 2) if chosen_category in FOOD_ASPECTS else None,
        service_score=round(float(rating), 2) if chosen_category in SERVICE_ASPECTS else None,
    )
    db.add(rating_row)

    feedback = CustomerFeedback(
        restaurant_id=restaurant.id,
        review_id=review.id,
        customer_name=sanitized_name,
        rating=round(float(rating), 2),
        comment_text=sanitized_comment,
        sentiment=sentiment,
        category=chosen_category,
        submitted_at=now_utc,
    )
    db.add(feedback)
    db.commit()
    db.refresh(feedback)

    return {
        "id": feedback.id,
        "restaurant_id": feedback.restaurant_id,
        "review_id": feedback.review_id,
        "review_code": review_code,
        "customer_name": feedback.customer_name,
        "rating": float(feedback.rating),
        "comment_text": feedback.comment_text,
        "sentiment": feedback.sentiment,
        "category": feedback.category,
        "submitted_at": feedback.submitted_at,
    }
