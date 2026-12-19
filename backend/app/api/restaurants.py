from typing import Any, Dict, List

from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.cache import api_cache
from app.db.session import get_db
from app.models import Restaurant, Review, ReviewRating
from app.schemas.review import RestaurantOut, RestaurantSearchItemOut

router = APIRouter(prefix="/api/restaurants", tags=["Restaurants"])


def _zomato_filter():
    return Restaurant.slug.like("zomato-%")


@router.get("/search", response_model=List[RestaurantSearchItemOut])
def search_restaurants(
    q: str = Query(default="", description="Search restaurant name or area"),
    region: str = Query(default="", description="Filter by city or neighborhood"),
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
) -> List[RestaurantSearchItemOut]:
    """Search across real Zomato restaurants with live review & rating summaries."""
    stmt = select(Restaurant).where(_zomato_filter())
    q_norm = q.strip()
    region_norm = region.strip()
    cache_key = ("restaurants_search", str(db.get_bind().url), q_norm.lower(), region_norm.lower(), limit)
    cached = api_cache.get(cache_key)
    if cached is not None:
        return cached
    if q_norm:
        pattern = f"%{q_norm}%"
        stmt = stmt.where(
            or_(
                Restaurant.name.ilike(pattern),
                Restaurant.short_name.ilike(pattern),
                Restaurant.region.ilike(pattern),
            )
        )
    if region_norm:
        stmt = stmt.where(Restaurant.region.ilike(f"%{region_norm}%"))

    matched = db.scalars(stmt.order_by(Restaurant.name.asc()).limit(limit)).all()
    if not matched:
        return []

    rest_ids = [r.id for r in matched]
    stats_rows = db.execute(
        select(
            Review.restaurant_id,
            func.count(Review.id).label("cnt"),
            func.avg(func.coalesce(ReviewRating.overall_rating, 3.0)).label("avg_r"),
            func.sum(case((Review.sentiment == "Positive", 1), else_=0)).label("pos_cnt"),
        )
        .outerjoin(ReviewRating, ReviewRating.review_id == Review.id)
        .where(
            Review.restaurant_id.in_(rest_ids),
            Review.quality_status != "Excluded Duplicate",
        )
        .group_by(Review.restaurant_id)
    ).all()

    stats_by_rest = {
        row.restaurant_id: (
            int(row.cnt or 0),
            round(float(row.avg_r or 0.0), 2),
            int(row.pos_cnt or 0),
        )
        for row in stats_rows
    }

    results: List[RestaurantSearchItemOut] = []
    for r in matched:
        count, avg, pos_count = stats_by_rest.get(r.id, (0, 0.0, 0))
        pos_pct = round((pos_count / count) * 100) if count else 0
        results.append(
            RestaurantSearchItemOut(
                id=r.id,
                slug=r.slug,
                name=r.name,
                short_name=r.short_name,
                region=r.region,
                review_count=count,
                avg_rating=avg,
                positive_pct=pos_pct,
            )
        )
    api_cache.set(cache_key, results, ttl=30.0)
    return results


@router.get("", response_model=List[RestaurantOut])
def list_restaurants(
    q: str = Query(default="", description="Optional filter by restaurant name or area"),
    limit: int = Query(default=60, ge=1, le=200),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[RestaurantOut]:
    """List real Zomato restaurants (Mane Thindi + top reviewed + zero-review examples)."""
    del current_user
    q_norm = q.strip()
    if not q_norm:
        cache_key = ("restaurants_default", str(db.get_bind().url), limit)
        cached = api_cache.get(cache_key)
        if cached is not None:
            return cached
    if q_norm:
        pat = f"%{q_norm}%"
        rows = db.scalars(
            select(Restaurant)
            .where(
                _zomato_filter(),
                or_(
                    Restaurant.name.ilike(pat),
                    Restaurant.short_name.ilike(pat),
                    Restaurant.region.ilike(pat),
                ),
            )
            .order_by(Restaurant.name.asc())
            .limit(limit)
        ).all()
        return [RestaurantOut.model_validate(r) for r in rows]

    # Put Mane Thindi first if present, followed by top-reviewed Zomato restaurants,
    # plus a few zero-review Zomato restaurants so empty-review state is easy to inspect.
    selected: List[Restaurant] = []
    seen_ids = set()

    mane = db.scalars(
        select(Restaurant)
        .where(_zomato_filter(), Restaurant.name.ilike("Mane Thindi"))
        .order_by(Restaurant.id.asc())
        .limit(3)
    ).all()
    for r in mane:
        if r.id not in seen_ids:
            selected.append(r)
            seen_ids.add(r.id)

    top_reviewed = db.scalars(
        select(Restaurant)
        .join(Review, Review.restaurant_id == Restaurant.id)
        .where(_zomato_filter())
        .group_by(Restaurant.id)
        .order_by(func.count(Review.id).desc(), Restaurant.id.asc())
        .limit(max(1, limit - 5))
    ).all()
    for r in top_reviewed:
        if r.id not in seen_ids:
            selected.append(r)
            seen_ids.add(r.id)

    zero_rev = db.scalars(
        select(Restaurant)
        .outerjoin(Review, Review.restaurant_id == Restaurant.id)
        .where(_zomato_filter(), Review.id.is_(None))
        .order_by(Restaurant.id.asc())
        .limit(5)
    ).all()
    for r in zero_rev:
        if r.id not in seen_ids and len(selected) < limit:
            selected.append(r)
            seen_ids.add(r.id)

    result = [RestaurantOut.model_validate(r) for r in selected]
    api_cache.set(("restaurants_default", str(db.get_bind().url), limit), result, ttl=60.0)
    return result
