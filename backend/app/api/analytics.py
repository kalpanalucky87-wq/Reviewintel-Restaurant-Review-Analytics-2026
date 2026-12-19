from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta
import re
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import Restaurant, Review
from app.models.engagement import ReviewReply
from app.services.review_metrics import scoped_review_filters

router = APIRouter(prefix="/api/analytics", tags=["Time-Travel Analytics"])

_STOPWORDS = {
    "the", "and", "was", "for", "with", "that", "this", "but", "not", "are",
    "have", "had", "they", "you", "very", "here", "from", "were", "just",
    "good", "great", "best", "nice", "food", "place", "order", "ordered",
    "really", "also", "been", "all", "out", "one", "get", "got", "its",
    "too", "more", "some", "can", "will", "what", "when", "there", "their",
    "about", "only", "much", "even", "well", "time", "service",
}

_TOKEN_RE = re.compile(r"[a-zA-Z]{3,}")

# Cache key: restaurant_id -> (signature_tuple, precomputed_payload)
_TIMELINE_CACHE: Dict[int, Tuple[Tuple[int, int], Dict[str, Any]]] = {}


def _resolve_zomato_restaurant(db: Session, restaurant_id: Optional[int]) -> Restaurant:
    if restaurant_id is not None:
        restaurant = db.scalar(
            select(Restaurant).where(
                Restaurant.id == restaurant_id,
                Restaurant.slug.like("zomato-%"),
            )
        )
    else:
        restaurant = db.scalar(
            select(Restaurant)
            .where(Restaurant.slug.like("zomato-%"), Restaurant.name.ilike("Mane Thindi"))
            .order_by(Restaurant.id.asc())
        ) or db.scalar(
            select(Restaurant)
            .where(Restaurant.slug.like("zomato-%"))
            .order_by(Restaurant.id.asc())
        )
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    return restaurant


def _build_precomputed(db: Session, restaurant: Restaurant) -> Dict[str, Any]:
    sig_row = db.execute(
        select(func.count(Review.id), func.coalesce(func.max(Review.id), 0)).where(
            *scoped_review_filters(restaurant.id),
            Review.review_date.isnot(None),
        )
    ).one()
    signature = (int(sig_row[0] or 0), int(sig_row[1] or 0))

    cached = _TIMELINE_CACHE.get(restaurant.id)
    if cached and cached[0] == signature:
        return cached[1]

    reviews = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail))
            .where(
                *scoped_review_filters(restaurant.id),
                Review.review_date.isnot(None),
            )
            .order_by(Review.review_date.asc(), Review.id.asc())
        )
        .unique()
        .all()
    )

    if not reviews:
        payload = {
            "restaurant_id": restaurant.id,
            "restaurant_name": restaurant.short_name or restaurant.name,
            "first_date": None,
            "last_date": None,
            "total_days": 0,
            "total_reviews": 0,
            "days": [],
            "daily_index": {},
            "cumulative_series": [],
        }
        _TIMELINE_CACHE[restaurant.id] = (signature, payload)
        return payload

    by_day: Dict[date, List[Review]] = defaultdict(list)
    for r in reviews:
        by_day[r.review_date].append(r)

    first_date = min(by_day.keys())
    last_date = max(by_day.keys())
    total_days = (last_date - first_date).days + 1

    days_list: List[Dict[str, Any]] = []
    cumulative_series: List[Dict[str, Any]] = []
    daily_index: Dict[date, int] = {}

    cum_reviews = 0
    cum_rating_sum = 0.0
    cum_rating_cnt = 0
    cum_pos = 0
    cum_neu = 0
    cum_neg = 0
    cum_complaints: Counter[str] = Counter()
    cum_keywords: Counter[str] = Counter()

    cur = first_date
    idx = 0
    while cur <= last_date:
        day_reviews = by_day.get(cur, [])
        day_pos = 0
        day_neu = 0
        day_neg = 0

        for rev in day_reviews:
            cum_reviews += 1
            sent = (rev.sentiment or "neutral").lower()
            if sent == "positive":
                cum_pos += 1
                day_pos += 1
            elif sent == "negative":
                cum_neg += 1
                day_neg += 1
            else:
                cum_neu += 1
                day_neu += 1

            rating_val = (
                rev.rating_detail.overall_rating
                if getattr(rev, "rating_detail", None) is not None
                else None
            )
            if rating_val is not None:
                cum_rating_sum += float(rating_val)
                cum_rating_cnt += 1

            aspects = rev.aspects if isinstance(rev.aspects, list) else []
            if sent == "negative":
                for asp in aspects:
                    if isinstance(asp, str) and asp.strip():
                        cum_complaints[asp.strip()] += 1

            if rev.review_text:
                seen_tokens = set()
                for tok in _TOKEN_RE.findall(rev.review_text.lower()):
                    if tok not in _STOPWORDS and tok not in seen_tokens:
                        seen_tokens.add(tok)
                        cum_keywords[tok] += 1

        avg_rating = round(cum_rating_sum / cum_rating_cnt, 2) if cum_rating_cnt else 0.0
        pos_pct = round((cum_pos / cum_reviews) * 100, 1) if cum_reviews else 0.0
        neu_pct = round((cum_neu / cum_reviews) * 100, 1) if cum_reviews else 0.0
        neg_pct = round((cum_neg / cum_reviews) * 100, 1) if cum_reviews else 0.0

        iso = cur.isoformat()
        days_list.append({"date": iso, "count": len(day_reviews)})
        daily_index[cur] = idx
        cumulative_series.append(
            {
                "date": iso,
                "new_reviews": len(day_reviews),
                "total_reviews": cum_reviews,
                "avg_rating": avg_rating,
                "positive_count": cum_pos,
                "neutral_count": cum_neu,
                "negative_count": cum_neg,
                "positive_pct": pos_pct,
                "neutral_pct": neu_pct,
                "negative_pct": neg_pct,
                "day_positive": day_pos,
                "day_neutral": day_neu,
                "day_negative": day_neg,
                "top_complaints": [
                    {"topic": k, "count": v} for k, v in cum_complaints.most_common(6)
                ],
                "top_keywords": [
                    {"keyword": k, "count": v} for k, v in cum_keywords.most_common(10)
                ],
            }
        )
        cur += timedelta(days=1)
        idx += 1

    payload = {
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.short_name or restaurant.name,
        "first_date": first_date.isoformat(),
        "last_date": last_date.isoformat(),
        "total_days": total_days,
        "total_reviews": cum_reviews,
        "days": days_list,
        "daily_index": daily_index,
        "cumulative_series": cumulative_series,
    }
    _TIMELINE_CACHE[restaurant.id] = (signature, payload)
    return payload


@router.get("/timeline")
def get_analytics_timeline(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = _resolve_zomato_restaurant(db, restaurant_id)
    data = _build_precomputed(db, restaurant)
    return {
        "restaurant_id": data["restaurant_id"],
        "restaurant_name": data["restaurant_name"],
        "first_date": data["first_date"],
        "last_date": data["last_date"],
        "total_days": data["total_days"],
        "total_reviews": data["total_reviews"],
        "days": data["days"],
    }


@router.get("/snapshot")
def get_analytics_snapshot(
    restaurant_id: Optional[int] = Query(default=None),
    target_date: Optional[date] = Query(default=None, alias="date"),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = _resolve_zomato_restaurant(db, restaurant_id)
    data = _build_precomputed(db, restaurant)

    if not data["cumulative_series"]:
        return {
            "restaurant_id": data["restaurant_id"],
            "date": target_date.isoformat() if target_date else None,
            "has_data": False,
            "new_reviews_on_date": 0,
            "total_reviews": 0,
            "avg_rating": 0.0,
            "positive_count": 0,
            "neutral_count": 0,
            "negative_count": 0,
            "positive_pct": 0.0,
            "neutral_pct": 0.0,
            "negative_pct": 0.0,
            "trend": [],
            "top_complaints": [],
            "top_keywords": [],
            "reply_stats": {
                "has_reply_data": False,
                "total_replies": 0,
                "reply_rate_pct": 0.0,
            },
        }

    first_d = date.fromisoformat(data["first_date"])
    last_d = date.fromisoformat(data["last_date"])
    chosen = target_date or last_d

    if chosen < first_d:
        return {
            "restaurant_id": data["restaurant_id"],
            "date": chosen.isoformat(),
            "has_data": False,
            "new_reviews_on_date": 0,
            "total_reviews": 0,
            "avg_rating": 0.0,
            "positive_count": 0,
            "neutral_count": 0,
            "negative_count": 0,
            "positive_pct": 0.0,
            "neutral_pct": 0.0,
            "negative_pct": 0.0,
            "trend": [],
            "top_complaints": [],
            "top_keywords": [],
            "reply_stats": {
                "has_reply_data": False,
                "total_replies": 0,
                "reply_rate_pct": 0.0,
            },
        }

    clamped = min(chosen, last_d)
    idx = data["daily_index"][clamped]
    entry = data["cumulative_series"][idx]

    end_dt = datetime.combine(clamped, time.max)
    reply_count = int(
        db.scalar(
            select(func.count(ReviewReply.id)).where(
                ReviewReply.restaurant_id == restaurant.id,
                ReviewReply.replied_at.isnot(None),
                ReviewReply.replied_at <= end_dt,
            )
        )
        or 0
    )
    total_revs = entry["total_reviews"]
    reply_rate = round((reply_count / total_revs) * 100, 1) if total_revs and reply_count else 0.0

    trend_points = [
        {
            "date": p["date"],
            "count": p["new_reviews"],
            "cumulative_reviews": p["total_reviews"],
            "avg_rating": p["avg_rating"],
            "positive": p["day_positive"],
            "neutral": p["day_neutral"],
            "negative": p["day_negative"],
        }
        for p in data["cumulative_series"][: idx + 1]
    ]

    return {
        "restaurant_id": data["restaurant_id"],
        "date": clamped.isoformat(),
        "has_data": True,
        "new_reviews_on_date": entry["new_reviews"],
        "total_reviews": entry["total_reviews"],
        "avg_rating": entry["avg_rating"],
        "positive_count": entry["positive_count"],
        "neutral_count": entry["neutral_count"],
        "negative_count": entry["negative_count"],
        "positive_pct": entry["positive_pct"],
        "neutral_pct": entry["neutral_pct"],
        "negative_pct": entry["negative_pct"],
        "trend": trend_points,
        "top_complaints": entry["top_complaints"],
        "top_keywords": entry["top_keywords"],
        "reply_stats": {
            "has_reply_data": reply_count > 0,
            "total_replies": reply_count,
            "reply_rate_pct": reply_rate,
        },
    }
