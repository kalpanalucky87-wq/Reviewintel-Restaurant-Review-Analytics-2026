from datetime import date, datetime, timezone
import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import Text, cast, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import CustomerFeedback, Restaurant, Review, ReviewAiState, ReviewRating, ReviewReply
from app.schemas.review import (
    ReviewCreate,
    ReviewListResponse,
    ReviewOut,
    ReviewUpdate,
)
from app.services.nlp_sentiment import (
    analyze_review_sentiment,
    calculate_overall_rating,
)
from app.services.review_metrics import scoped_review_filters
from app.services.review_reply_agent import (
    analyze_and_generate_reply,
    upsert_review_ai_state,
)

router = APIRouter(prefix="/api/reviews", tags=["Reviews"])


def _infer_sentiment(rating: float) -> str:
    if rating >= 4.0:
        return "Positive"
    if rating <= 2.5:
        return "Negative"
    return "Neutral"


def _serialize_review(
    review: Review,
    ai_state: Optional[ReviewAiState] = None,
) -> ReviewOut:
    rating_obj = review.rating_detail
    overall = rating_obj.overall_rating if rating_obj else 3.0
    aspects = list(review.aspects or [])
    food_val = rating_obj.food_score if rating_obj else None
    service_val = rating_obj.service_score if rating_obj else None
    clean_val = rating_obj.cleanliness_score if rating_obj else None
    rest_name = review.restaurant.name if getattr(review, "restaurant", None) else None

    return ReviewOut(
        id=review.id,
        review_code=review.review_code,
        restaurant_id=review.restaurant_id,
        restaurant_name=rest_name,
        review_text=review.review_text,
        rating=overall,
        overall_rating=overall,
        sentiment=review.sentiment,
        aspects=aspects,
        aspect_summary=", ".join(aspects) if aspects else "General",
        quality_status=review.quality_status,
        review_date=getattr(review, "review_date", None),
        food_score=food_val,
        service_score=service_val,
        cleanliness_score=clean_val,
        wait_time_score=rating_obj.wait_time_score if rating_obj else None,
        food_quality=food_val,
        service_quality=service_val,
        cleanliness=clean_val,
        ai_classification=ai_state.classification if ai_state else None,
        ai_reply_draft=ai_state.draft_reply if ai_state else None,
        ai_topics=list(ai_state.topics or []) if ai_state else [],
        ai_language=ai_state.language if ai_state else None,
        ai_is_posted=bool(ai_state.is_posted) if ai_state else False,
    )


def _get_zomato_restaurant(db: Session, restaurant_id: int) -> Restaurant:
    restaurant = db.scalar(
        select(Restaurant).where(
            Restaurant.id == restaurant_id,
            Restaurant.slug.like("zomato-%"),
        )
    )
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    return restaurant


def _query_and_filter_reviews(
    rows: List[Review],
    search: str,
    sentiment: str,
    aspect: str,
    min_rating: Optional[float],
    sort_by: str,
    sort_order: str,
    page: int,
    page_size: int,
    rating_bucket: Optional[int] = None,
    reply_status: str = "All",
    replied_ids: Optional[set] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    review_ids_filter: Optional[set] = None,
    ai_states_by_review: Optional[Dict[int, ReviewAiState]] = None,
) -> ReviewListResponse:
    replied_set = replied_ids or set()
    ai_map = ai_states_by_review or {}

    def _effective_sentiment(rev: Review) -> str:
        st = ai_map.get(rev.id)
        return st.classification if st and st.classification else rev.sentiment

    needs_reply_count = sum(
        1
        for r in rows
        if r.id not in replied_set
        and _effective_sentiment(r) != "Spam"
        and (
            _effective_sentiment(r) == "Negative"
            or (r.rating_detail is not None and r.rating_detail.overall_rating <= 2.5)
        )
    )
    sentiment_counts = {
        "All": len(rows),
        "Positive": sum(1 for r in rows if _effective_sentiment(r) == "Positive"),
        "Negative": sum(1 for r in rows if _effective_sentiment(r) == "Negative"),
        "Neutral": sum(1 for r in rows if _effective_sentiment(r) == "Neutral"),
        "Spam": sum(1 for r in rows if _effective_sentiment(r) == "Spam"),
        "needs_reply": needs_reply_count,
    }

    q = search.strip().lower()
    filtered = []
    for r in rows:
        if review_ids_filter is not None and r.id not in review_ids_filter:
            continue
        if sentiment != "All" and _effective_sentiment(r) != sentiment:
            continue
        if aspect and aspect != "All Aspects (8)":
            review_aspects = r.aspects or []
            if aspect == "Hygiene":
                if "Hygiene" not in review_aspects and "Cleanliness" not in review_aspects:
                    continue
            elif aspect not in review_aspects:
                continue
        rating_val = r.rating_detail.overall_rating if r.rating_detail else 0.0
        if min_rating is not None and rating_val < min_rating:
            continue
        if rating_bucket is not None:
            if max(1, min(5, int(round(rating_val)))) != rating_bucket:
                continue
        if reply_status == "Replied" and r.id not in replied_set:
            continue
        if reply_status == "Not replied" and r.id in replied_set:
            continue
        r_date = getattr(r, "review_date", None)
        if start_date is not None and (r_date is None or r_date < start_date):
            continue
        if end_date is not None and (r_date is None or r_date > end_date):
            continue
        if q:
            rest_name = r.restaurant.name if getattr(r, "restaurant", None) else ""
            hay = f"{r.review_code} {r.review_text} {rest_name} {' '.join(r.aspects or [])}".lower()
            if q not in hay:
                continue
        filtered.append(r)

    reverse = sort_order == "desc"
    if sort_by in ("rating", "highest_rated", "lowest_rated"):
        rev = True if sort_by == "highest_rated" else (False if sort_by == "lowest_rated" else reverse)
        filtered.sort(
            key=lambda r: (
                r.rating_detail.overall_rating if r.rating_detail else 0.0,
                r.id,
            ),
            reverse=rev,
        )
    elif sort_by in ("newest", "oldest", "date"):
        rev = True if sort_by == "newest" else (False if sort_by == "oldest" else reverse)
        filtered.sort(
            key=lambda r: (
                getattr(r, "review_date", None) or date.min,
                r.id,
            ),
            reverse=rev,
        )
    else:
        filtered.sort(key=lambda r: r.id, reverse=reverse)

    total = len(filtered)
    start = (page - 1) * page_size
    paged = filtered[start : start + page_size]

    return ReviewListResponse(
        items=[_serialize_review(r, ai_map.get(r.id)) for r in paged],
        total=total,
        page=page,
        page_size=page_size,
        sentiment_counts=sentiment_counts,
    )


@router.get("/public", response_model=ReviewListResponse)
def list_public_reviews(
    restaurant_id: Optional[int] = Query(default=None),
    search: str = Query(default=""),
    sentiment: str = Query(default="All"),
    aspect: str = Query(default="All Aspects (8)"),
    min_rating: Optional[float] = Query(default=None, ge=1.0, le=5.0),
    sort_by: str = Query(default="rating", pattern="^(newest|highest_rated|date|rating|id)$"),
    sort_order: str = Query(default="desc", pattern="^(asc|desc)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
) -> ReviewListResponse:
    """Publicly retrieve Zomato customer reviews with search, filters, and sorting."""
    base_where = [
        Review.quality_status != "Excluded Duplicate",
        Restaurant.slug.like("zomato-%"),
    ]
    if restaurant_id is not None:
        base_where.append(Review.restaurant_id == restaurant_id)

    count_rows = db.execute(
        select(Review.sentiment, func.count(Review.id))
        .join(Restaurant, Restaurant.id == Review.restaurant_id)
        .where(*base_where)
        .group_by(Review.sentiment)
    ).all()
    counts_map = {row[0]: int(row[1]) for row in count_rows}
    sentiment_counts = {
        "All": sum(counts_map.values()),
        "Positive": counts_map.get("Positive", 0),
        "Negative": counts_map.get("Negative", 0),
        "Neutral": counts_map.get("Neutral", 0),
    }

    stmt = (
        select(Review)
        .options(joinedload(Review.rating_detail), joinedload(Review.restaurant))
        .outerjoin(ReviewRating, ReviewRating.review_id == Review.id)
        .join(Restaurant, Restaurant.id == Review.restaurant_id)
        .where(*base_where)
    )
    if sentiment != "All":
        stmt = stmt.where(Review.sentiment == sentiment)
    if aspect and aspect != "All Aspects (8)":
        if aspect == "Hygiene":
            stmt = stmt.where(
                or_(
                    cast(Review.aspects, Text).ilike('%"Hygiene"%'),
                    cast(Review.aspects, Text).ilike('%"Cleanliness"%'),
                )
            )
        else:
            stmt = stmt.where(cast(Review.aspects, Text).ilike(f'%"{aspect}"%'))
    if min_rating is not None:
        stmt = stmt.where(func.coalesce(ReviewRating.overall_rating, 0.0) >= min_rating)
    q = search.strip()
    if q:
        pat = f"%{q}%"
        stmt = stmt.where(
            or_(
                Review.review_code.ilike(pat),
                Review.review_text.ilike(pat),
                Restaurant.name.ilike(pat),
                cast(Review.aspects, Text).ilike(pat),
            )
        )

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0

    is_desc = sort_order == "desc"
    if sort_by in ("rating", "highest_rated"):
        rating_col = func.coalesce(ReviewRating.overall_rating, 0.0)
        if sort_by == "highest_rated" or is_desc:
            stmt = stmt.order_by(rating_col.desc(), Review.id.desc())
        else:
            stmt = stmt.order_by(rating_col.asc(), Review.id.asc())
    else:
        stmt = stmt.order_by(Review.id.desc() if is_desc else Review.id.asc())

    rows = (
        db.scalars(stmt.offset((page - 1) * page_size).limit(page_size))
        .unique()
        .all()
    )
    return ReviewListResponse(
        items=[_serialize_review(r) for r in rows],
        total=total,
        page=page,
        page_size=page_size,
        sentiment_counts=sentiment_counts,
    )


@router.get("", response_model=ReviewListResponse)
def list_reviews(
    restaurant_id: Optional[int] = Query(default=None),
    search: str = Query(default=""),
    sentiment: str = Query(default="All"),
    aspect: str = Query(default="All Aspects (8)"),
    min_rating: Optional[float] = Query(default=None, ge=1.0, le=5.0),
    rating_bucket: Optional[int] = Query(default=None, ge=1, le=5),
    reply_status: str = Query(default="All"),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    review_ids: Optional[str] = Query(default=None),
    sort_by: str = Query(default="rating", pattern="^(newest|oldest|highest_rated|lowest_rated|date|rating|id)$"),
    sort_order: str = Query(default="desc", pattern="^(asc|desc)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewListResponse:
    del current_user
    if restaurant_id is not None:
        _get_zomato_restaurant(db, restaurant_id)
        rows = (
            db.scalars(
                select(Review)
                .options(joinedload(Review.rating_detail), joinedload(Review.restaurant))
                .where(*scoped_review_filters(restaurant_id))
            )
            .unique()
            .all()
        )
        replied_ids = set(
            db.scalars(
                select(ReviewReply.review_id).where(ReviewReply.restaurant_id == restaurant_id)
            ).all()
        )
        ai_rows = db.scalars(
            select(ReviewAiState).where(ReviewAiState.restaurant_id == restaurant_id)
        ).all()
        ai_states_by_review = {st.review_id: st for st in ai_rows}
        parsed_review_ids = None
        if review_ids:
            parsed_review_ids = {
                int(tok.strip())
                for tok in review_ids.split(",")
                if tok.strip().isdigit()
            }
        return _query_and_filter_reviews(
            rows,
            search,
            sentiment,
            aspect,
            min_rating,
            sort_by,
            sort_order,
            page,
            page_size,
            rating_bucket=rating_bucket,
            reply_status=reply_status,
            replied_ids=replied_ids,
            start_date=start_date,
            end_date=end_date,
            review_ids_filter=parsed_review_ids,
            ai_states_by_review=ai_states_by_review,
        )

    # Fallback when no restaurant_id supplied: query paginated across Zomato reviews
    return list_public_reviews(
        restaurant_id=None,
        search=search,
        sentiment=sentiment,
        aspect=aspect,
        min_rating=min_rating,
        sort_by=sort_by,
        sort_order=sort_order,
        page=page,
        page_size=page_size,
        db=db,
    )


@router.post("", response_model=ReviewOut, status_code=status.HTTP_201_CREATED)
def create_review(
    payload: ReviewCreate,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewOut:
    owner_name = str(current_user.get("full_name") or current_user.get("email") or "Owner").strip()
    restaurant = _get_zomato_restaurant(db, payload.restaurant_id)

    food_q = payload.food_quality if payload.food_quality is not None else payload.food_score
    service_q = payload.service_quality if payload.service_quality is not None else payload.service_score
    clean_q = payload.cleanliness if payload.cleanliness is not None else payload.cleanliness_score

    overall = calculate_overall_rating(
        food_quality=food_q,
        service_quality=service_q,
        cleanliness=clean_q,
        ambience=payload.ambience,
        value_for_money=payload.value_for_money,
        fallback_overall=payload.overall_rating,
    )

    clean_text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", payload.review_text).strip()
    if len(clean_text) < 5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Review text must contain at least 5 non-whitespace characters.",
        )

    nlp = analyze_review_sentiment(clean_text, overall_rating=overall)
    sentiment = payload.sentiment or nlp["sentiment"] or _infer_sentiment(overall)
    aspects = payload.aspects if payload.aspects else nlp["aspects"]
    primary_category = (
        payload.category.strip()
        if payload.category and payload.category.strip()
        else (aspects[0] if aspects else "Food Quality")
    )
    clean_customer_name = (
        re.sub(r"[\x00-\x1f]", "", payload.customer_name).strip()
        if payload.customer_name and payload.customer_name.strip()
        else None
    )

    max_id = db.scalar(select(func.max(Review.id))) or 0
    next_num = max(1300, max_id + 1)
    code = f"Z-U{next_num}"
    while db.scalar(select(Review).where(Review.review_code == code)):
        next_num += 1
        code = f"Z-U{next_num}"

    review = Review(
        review_code=code,
        restaurant_id=payload.restaurant_id,
        review_text=clean_text,
        sentiment=sentiment,
        aspects=aspects,
        quality_status="Verified",
        review_date=payload.review_date or date.today(),
    )
    db.add(review)
    db.flush()

    rating_row = ReviewRating(
        review_id=review.id,
        overall_rating=overall,
        food_score=food_q,
        service_score=service_q,
        cleanliness_score=clean_q,
        wait_time_score=payload.wait_time_score,
    )
    db.add(rating_row)

    # Also store linked entry in customer_feedback for unified Excel/PDF feedback reporting
    db.add(
        CustomerFeedback(
            restaurant_id=payload.restaurant_id,
            review_id=review.id,
            customer_name=clean_customer_name,
            rating=overall,
            comment_text=clean_text,
            sentiment=sentiment,
            category=primary_category,
            submitted_at=datetime.now(timezone.utc),
        )
    )
    db.commit()
    db.refresh(review)
    db.refresh(rating_row)
    review.rating_detail = rating_row
    review.restaurant = restaurant

    # Automatically classify and generate a reply whenever a new review arrives
    ai_res = analyze_and_generate_reply(
        review,
        regenerate=False,
        use_llm=True,
        reviewer_name=clean_customer_name,
    )
    ai_state = upsert_review_ai_state(db, review, ai_res, commit=False)
    if not ai_res["is_spam"] and ai_res["reply"].strip():
        now_ts = datetime.now(timezone.utc)
        db.add(
            ReviewReply(
                review_id=review.id,
                restaurant_id=review.restaurant_id,
                owner_name=owner_name,
                reply_text=ai_res["reply"].strip(),
                offer_id=None,
                replied_at=now_ts,
                updated_at=now_ts,
            )
        )
        ai_state.is_posted = True
    db.commit()
    db.refresh(ai_state)

    serialized = _serialize_review(review, ai_state)
    serialized.ambience = payload.ambience
    serialized.value_for_money = payload.value_for_money
    return serialized


@router.patch("/{review_id}", response_model=ReviewOut)
def update_review(
    review_id: int,
    payload: ReviewUpdate,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewOut:
    del current_user
    review = db.scalar(
        select(Review)
        .options(joinedload(Review.rating_detail), joinedload(Review.restaurant))
        .join(Restaurant, Review.restaurant_id == Restaurant.id)
        .where(Review.id == review_id, Restaurant.slug.like("zomato-%"))
    )
    if not review:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found.",
        )

    if payload.review_text is not None:
        review.review_text = payload.review_text.strip()
    if payload.sentiment is not None:
        review.sentiment = payload.sentiment
    if payload.aspects is not None:
        review.aspects = payload.aspects
    if payload.quality_status is not None:
        review.quality_status = payload.quality_status
    if payload.review_date is not None:
        review.review_date = payload.review_date

    food_q = payload.food_quality
    service_q = payload.service_quality
    clean_q = payload.cleanliness
    has_category_update = any(
        v is not None
        for v in (food_q, service_q, clean_q, payload.ambience, payload.value_for_money)
    )

    if has_category_update:
        new_overall = calculate_overall_rating(
            food_quality=food_q if food_q is not None else (review.rating_detail.food_score if review.rating_detail else None),
            service_quality=service_q if service_q is not None else (review.rating_detail.service_score if review.rating_detail else None),
            cleanliness=clean_q if clean_q is not None else (review.rating_detail.cleanliness_score if review.rating_detail else None),
            ambience=payload.ambience,
            value_for_money=payload.value_for_money,
            fallback_overall=payload.overall_rating,
        )
    elif payload.overall_rating is not None:
        new_overall = round(float(payload.overall_rating), 2)
    else:
        new_overall = None

    if new_overall is not None:
        if review.rating_detail:
            review.rating_detail.overall_rating = new_overall
            if food_q is not None:
                review.rating_detail.food_score = food_q
            if service_q is not None:
                review.rating_detail.service_score = service_q
            if clean_q is not None:
                review.rating_detail.cleanliness_score = clean_q
        else:
            db.add(
                ReviewRating(
                    review_id=review.id,
                    overall_rating=new_overall,
                    food_score=food_q,
                    service_score=service_q,
                    cleanliness_score=clean_q,
                )
            )
        if payload.sentiment is None:
            review.sentiment = _infer_sentiment(new_overall)

    db.commit()
    db.refresh(review)
    return _serialize_review(review)


@router.delete("/{review_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_review(
    review_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    del current_user
    review = db.scalar(
        select(Review)
        .join(Restaurant, Review.restaurant_id == Restaurant.id)
        .where(Review.id == review_id, Restaurant.slug.like("zomato-%"))
    )
    if not review:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found.",
        )
    db.delete(review)
    db.commit()
