"""Shared review metric aggregations reused across Dashboard and Business Reports."""

from collections import defaultdict
from datetime import date
from typing import Any, Dict, List

from sqlalchemy import or_

from app.models import Review


def scoped_review_filters(restaurant_id: int):
    """Canonical review scope filter shared across Dashboard, Reviews, and Ask AI."""
    return (
        Review.restaurant_id == restaurant_id,
        or_(Review.quality_status.is_(None), Review.quality_status != "Excluded Duplicate"),
    )


def compute_review_metrics(reviews: List[Review]) -> Dict[str, Any]:
    """Compute core review counts, sentiment shares, rating distribution, and aspect highlights."""
    total = len(reviews)
    pos_count = sum(1 for r in reviews if r.sentiment == "Positive")
    neg_count = sum(1 for r in reviews if r.sentiment == "Negative")
    neu_count = sum(1 for r in reviews if r.sentiment == "Neutral")

    avg_rating = (
        round(
            sum(
                r.rating_detail.overall_rating if r.rating_detail else 3.0
                for r in reviews
            )
            / total,
            1,
        )
        if total > 0
        else 0.0
    )

    if total > 0:
        pos_pct = round((pos_count / total) * 100)
        neg_pct = round((neg_count / total) * 100)
        if pos_pct + neg_pct > 100:
            neg_pct = max(0, 100 - pos_pct)
        neu_pct = max(0, 100 - pos_pct - neg_pct)
    else:
        pos_pct = 0
        neg_pct = 0
        neu_pct = 0

    star_counts = {5: 0, 4: 0, 3: 0, 2: 0, 1: 0}
    for r in reviews:
        val = r.rating_detail.overall_rating if r.rating_detail else 3.0
        bucket = max(1, min(5, int(round(val))))
        star_counts[bucket] += 1

    rating_distribution = [
        {
            "star": f"{star}★",
            "count": star_counts[star],
            "pct": round((star_counts[star] / total) * 100) if total else 0,
        }
        for star in (5, 4, 3, 2, 1)
    ]

    aspect_stats = defaultdict(
        lambda: {"total": 0, "pos": 0, "neu": 0, "neg": 0, "rating_sum": 0.0}
    )
    for r in reviews:
        rating_val = r.rating_detail.overall_rating if r.rating_detail else 3.0
        for asp in r.aspects or []:
            aspect_stats[asp]["total"] += 1
            aspect_stats[asp]["rating_sum"] += float(rating_val)
            if r.sentiment == "Positive":
                aspect_stats[asp]["pos"] += 1
            elif r.sentiment == "Negative":
                aspect_stats[asp]["neg"] += 1
            else:
                aspect_stats[asp]["neu"] += 1

    appreciated = sorted(
        [
            {
                "name": asp,
                "pct": round((st["pos"] / st["total"]) * 100),
                "count": st["pos"],
            }
            for asp, st in aspect_stats.items()
            if st["total"] > 0 and st["pos"] > 0
        ],
        key=lambda x: (x["pct"], x["count"]),
        reverse=True,
    )[:3]

    complained = sorted(
        [
            {
                "name": asp,
                "pct": round((st["neg"] / st["total"]) * 100),
                "count": st["neg"],
            }
            for asp, st in aspect_stats.items()
            if st["total"] > 0 and st["neg"] > 0
        ],
        key=lambda x: (x["pct"], x["count"]),
        reverse=True,
    )[:3]

    aspect_scores = sorted(
        [
            {
                "name": asp,
                "total": st["total"],
                "positive_pct": round((st["pos"] / st["total"]) * 100),
                "neutral_pct": round((st["neu"] / st["total"]) * 100),
                "negative_pct": max(
                    0,
                    100
                    - round((st["pos"] / st["total"]) * 100)
                    - round((st["neu"] / st["total"]) * 100),
                ),
                "avg_rating": round(st["rating_sum"] / st["total"], 2),
            }
            for asp, st in aspect_stats.items()
            if st["total"] > 0
        ],
        key=lambda x: x["total"],
        reverse=True,
    )

    return {
        "total_reviews": total,
        "avg_rating": avg_rating,
        "positive_count": pos_count,
        "negative_count": neg_count,
        "neutral_count": neu_count,
        "positive_pct": pos_pct,
        "negative_pct": neg_pct,
        "neutral_pct": neu_pct,
        "rating_distribution": rating_distribution,
        "appreciated_aspects": appreciated,
        "complained_aspects": complained,
        "aspect_scores": aspect_scores,
    }


def compute_sentiment_trends(reviews: List[Review], granularity: str = "month") -> List[Dict[str, Any]]:
    """Aggregate positive and negative review counts by week or month."""
    buckets: Dict[str, Dict[str, Any]] = {}
    for r in reviews:
        d: date = getattr(r, "review_date", None) or (r.created_at.date() if getattr(r, "created_at", None) else None)
        if not d:
            continue
        if granularity == "week":
            iso_year, iso_week, _ = d.isocalendar()
            sort_key = f"{iso_year:04d}-W{iso_week:02d}"
            label = f"W{iso_week:02d} {d.strftime('%b')}"
        else:
            sort_key = d.strftime("%Y-%m")
            label = d.strftime("%b %y")
        if sort_key not in buckets:
            buckets[sort_key] = {"label": label, "positive": 0, "negative": 0}
        if r.sentiment == "Positive":
            buckets[sort_key]["positive"] += 1
        elif r.sentiment == "Negative":
            buckets[sort_key]["negative"] += 1

    return [
        {
            "month": buckets[k]["label"],
            "positive": buckets[k]["positive"],
            "negative": buckets[k]["negative"],
        }
        for k in sorted(buckets.keys())
    ]


def compute_monthly_rating_trends(reviews: List[Review]) -> List[Dict[str, Any]]:
    """Group reviews by month and compute review count and average rating (1 decimal)."""
    buckets: Dict[str, Dict[str, Any]] = {}
    for r in reviews:
        d: Optional[date] = getattr(r, "review_date", None) or (
            r.created_at.date() if getattr(r, "created_at", None) else None
        )
        if not d:
            continue
        sort_key = d.strftime("%Y-%m")
        label = d.strftime("%b %y")
        if sort_key not in buckets:
            buckets[sort_key] = {
                "month": label,
                "month_key": sort_key,
                "count": 0,
                "rating_sum": 0.0,
                "rating_cnt": 0,
            }
        buckets[sort_key]["count"] += 1
        rating_val = (
            float(r.rating_detail.overall_rating)
            if getattr(r, "rating_detail", None) is not None
            else None
        )
        if rating_val is not None:
            buckets[sort_key]["rating_sum"] += rating_val
            buckets[sort_key]["rating_cnt"] += 1

    out: List[Dict[str, Any]] = []
    for k in sorted(buckets.keys()):
        b = buckets[k]
        avg = round(b["rating_sum"] / b["rating_cnt"], 1) if b["rating_cnt"] > 0 else 0.0
        out.append(
            {
                "month": b["month"],
                "month_key": b["month_key"],
                "count": b["count"],
                "avg_rating": avg,
            }
        )
    return out
