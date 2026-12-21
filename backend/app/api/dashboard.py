from datetime import date, timedelta
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.api.reviews import _serialize_review
from app.db.session import get_db
from app.models import Restaurant, Review
from app.schemas.review import (
    AspectHighlightOut,
    DashboardSummaryOut,
    DashboardTrendsOut,
    MonthlyRatingTrendOut,
    RatingBucketOut,
    RestaurantOut,
    TrendPointOut,
)
from app.services.review_metrics import (
    compute_monthly_rating_trends,
    compute_review_metrics,
    compute_sentiment_trends,
    scoped_review_filters,
)

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/summary", response_model=DashboardSummaryOut)
def get_dashboard_summary(
    restaurant_id: Optional[int] = Query(default=None),
    date_range: str = Query(default="all", pattern="^(7d|30d|90d|all|custom)$"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardSummaryOut:
    del current_user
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

    all_reviews = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail), joinedload(Review.restaurant))
            .where(*scoped_review_filters(restaurant.id))
            .order_by(Review.id.desc())
        )
        .unique()
        .all()
    )

    reviews = all_reviews
    trends_out = DashboardTrendsOut(has_previous_data=False)

    if date_range != "all" and all_reviews:
        dated = [r for r in all_reviews if getattr(r, "review_date", None) is not None]
        anchor_end = end_date or (max(r.review_date for r in dated) if dated else date.today())
        if date_range == "7d":
            range_start = anchor_end - timedelta(days=6)
            range_end = anchor_end
        elif date_range == "30d":
            range_start = anchor_end - timedelta(days=29)
            range_end = anchor_end
        elif date_range == "90d":
            range_start = anchor_end - timedelta(days=89)
            range_end = anchor_end
        else:  # custom
            range_end = anchor_end
            range_start = start_date or (range_end - timedelta(days=29))
            if range_start > range_end:
                range_start, range_end = range_end, range_start

        reviews = [
            r for r in all_reviews
            if getattr(r, "review_date", None) is not None and range_start <= r.review_date <= range_end
        ]

        span_days = (range_end - range_start).days + 1
        prev_end = range_start - timedelta(days=1)
        prev_start = prev_end - timedelta(days=span_days - 1)
        prev_reviews = [
            r for r in all_reviews
            if getattr(r, "review_date", None) is not None and prev_start <= r.review_date <= prev_end
        ]
        if prev_reviews:
            curr_m = compute_review_metrics(reviews)
            prev_m = compute_review_metrics(prev_reviews)
            trends_out = DashboardTrendsOut(
                has_previous_data=True,
                avg_rating_delta=round(curr_m["avg_rating"] - prev_m["avg_rating"], 1),
                positive_pct_delta=curr_m["positive_pct"] - prev_m["positive_pct"],
                negative_pct_delta=curr_m["negative_pct"] - prev_m["negative_pct"],
                total_reviews_delta=curr_m["total_reviews"] - prev_m["total_reviews"],
            )

    metrics = compute_review_metrics(reviews)
    granularity = "week" if date_range in ("7d", "30d") else "month"
    sentiment_trends = [
        TrendPointOut(**pt)
        for pt in compute_sentiment_trends(reviews, granularity=granularity)
    ]
    monthly_rating_trend = [
        MonthlyRatingTrendOut(**pt)
        for pt in compute_monthly_rating_trends(reviews)
    ]
    rating_distribution = [RatingBucketOut(**row) for row in metrics["rating_distribution"]]
    appreciated = [AspectHighlightOut(**row) for row in metrics["appreciated_aspects"]]
    complained = [AspectHighlightOut(**row) for row in metrics["complained_aspects"]]

    excluded_count = (
        db.scalar(
            select(func.count(Review.id)).where(
                Review.restaurant_id == restaurant.id,
                Review.quality_status == "Excluded Duplicate",
            )
        )
        or 0
    )

    return DashboardSummaryOut(
        restaurant=RestaurantOut.model_validate(restaurant),
        total_reviews=metrics["total_reviews"],
        avg_rating=metrics["avg_rating"],
        positive_pct=metrics["positive_pct"],
        positive_count=metrics["positive_count"],
        negative_pct=metrics["negative_pct"],
        negative_count=metrics["negative_count"],
        neutral_pct=metrics["neutral_pct"],
        neutral_count=metrics["neutral_count"],
        trend_points=[],
        sentiment_trends=sentiment_trends,
        monthly_rating_trend=monthly_rating_trend,
        trends=trends_out,
        excluded_count=int(excluded_count),
        rating_distribution=rating_distribution,
        appreciated_aspects=appreciated,
        complained_aspects=complained,
        recent_reviews=[_serialize_review(r) for r in reviews[:5]],
    )
