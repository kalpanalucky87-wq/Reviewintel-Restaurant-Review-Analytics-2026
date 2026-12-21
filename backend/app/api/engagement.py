from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import Restaurant, RestaurantOffer, Review, ReviewAiState, ReviewReply
from app.services.review_reply_agent import (
    analyze_and_generate_reply,
    process_reviews_batch,
    upsert_review_ai_state,
)

router = APIRouter(tags=["Engagement"])


# ---------- Schemas ----------

class ReplySaveIn(BaseModel):
    review_id: int
    reply_text: str = Field(..., min_length=1, max_length=2000)
    offer_id: Optional[int] = None

    @model_validator(mode="after")
    def validate_non_empty(self):
        if not self.reply_text.strip():
            raise ValueError("Reply text cannot be empty.")
        return self


class ReplyUpdateIn(BaseModel):
    reply_text: str = Field(..., min_length=1, max_length=2000)
    offer_id: Optional[int] = None

    @model_validator(mode="after")
    def validate_non_empty(self):
        if not self.reply_text.strip():
            raise ValueError("Reply text cannot be empty.")
        return self


class ReplyOut(BaseModel):
    id: int
    review_id: int
    restaurant_id: int
    owner_name: str
    reply_text: str
    offer_id: Optional[int] = None
    replied_at: datetime
    updated_at: datetime


class OfferCreateIn(BaseModel):
    restaurant_id: int
    title: str = Field(..., min_length=2, max_length=160)
    description: str = Field(..., min_length=2, max_length=1000)
    price_or_discount: str = Field(..., min_length=1, max_length=100)
    festival_name: Optional[str] = Field(default=None, max_length=100)
    start_date: date
    end_date: date
    terms: Optional[str] = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_dates(self):
        if self.end_date < self.start_date:
            raise ValueError("End date cannot be before start date.")
        return self


class OfferUpdateIn(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=160)
    description: Optional[str] = Field(default=None, min_length=2, max_length=1000)
    price_or_discount: Optional[str] = Field(default=None, min_length=1, max_length=100)
    festival_name: Optional[str] = Field(default=None, max_length=100)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    terms: Optional[str] = Field(default=None, max_length=1000)
    is_paused: Optional[bool] = None


class OfferOut(BaseModel):
    id: int
    restaurant_id: int
    restaurant_name: str
    title: str
    description: str
    price_or_discount: str
    festival_name: Optional[str] = None
    start_date: date
    end_date: date
    terms: Optional[str] = None
    is_paused: bool
    status: str
    countdown_label: str
    used_in_replies_count: int = 0
    created_at: datetime
    updated_at: datetime


# ---------- Helpers ----------

def _compute_offer_status_and_countdown(offer: RestaurantOffer, today: Optional[date] = None) -> tuple[str, str]:
    ref = today or date.today()
    if offer.is_paused:
        return "Paused", "Paused by owner"
    if ref < offer.start_date:
        days = (offer.start_date - ref).days
        return "Upcoming", ("Starts tomorrow" if days == 1 else f"Starts in {days} days")
    if ref <= offer.end_date:
        days_left = (offer.end_date - ref).days
        if days_left == 0:
            return "Active", "Ends today"
        return "Active", ("Ends tomorrow" if days_left == 1 else f"{days_left} days left")
    days_ago = (ref - offer.end_date).days
    return "Expired", ("Ended yesterday" if days_ago == 1 else f"Ended {days_ago} days ago")


def _serialize_offer(
    offer: RestaurantOffer,
    restaurant_name: str,
    used_in_replies_count: int = 0,
) -> OfferOut:
    status_str, countdown = _compute_offer_status_and_countdown(offer)
    return OfferOut(
        id=offer.id,
        restaurant_id=offer.restaurant_id,
        restaurant_name=restaurant_name,
        title=offer.title,
        description=offer.description,
        price_or_discount=offer.price_or_discount,
        festival_name=offer.festival_name,
        start_date=offer.start_date,
        end_date=offer.end_date,
        terms=offer.terms,
        is_paused=offer.is_paused,
        status=status_str,
        countdown_label=countdown,
        used_in_replies_count=used_in_replies_count,
        created_at=offer.created_at,
        updated_at=offer.updated_at,
    )


# ---------- Review Reply Endpoints ----------

@router.get("/api/replies", response_model=List[ReplyOut])
def list_replies(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ReplyOut]:
    del current_user
    stmt = select(ReviewReply)
    if restaurant_id is not None:
        stmt = stmt.where(ReviewReply.restaurant_id == restaurant_id)
    rows = db.scalars(stmt.order_by(ReviewReply.replied_at.desc())).all()
    return [ReplyOut.model_validate(r, from_attributes=True) for r in rows]


@router.post("/api/replies", response_model=ReplyOut, status_code=status.HTTP_201_CREATED)
def create_or_replace_reply(
    payload: ReplySaveIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReplyOut:
    review = db.scalar(select(Review).where(Review.id == payload.review_id))
    if not review:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found.")

    owner_name = str(current_user.get("full_name") or current_user.get("email") or "Owner").strip()
    now = datetime.now(timezone.utc)
    existing = db.scalar(select(ReviewReply).where(ReviewReply.review_id == review.id))
    if existing:
        existing.reply_text = payload.reply_text.strip()
        existing.owner_name = owner_name
        existing.offer_id = payload.offer_id
        existing.updated_at = now
        ai_state = db.scalar(select(ReviewAiState).where(ReviewAiState.review_id == review.id))
        if ai_state:
            ai_state.draft_reply = payload.reply_text.strip()
            ai_state.is_posted = True
            ai_state.updated_at = now
        db.commit()
        db.refresh(existing)
        return ReplyOut.model_validate(existing, from_attributes=True)

    reply = ReviewReply(
        review_id=review.id,
        restaurant_id=review.restaurant_id,
        owner_name=owner_name,
        reply_text=payload.reply_text.strip(),
        offer_id=payload.offer_id,
        replied_at=now,
        updated_at=now,
    )
    db.add(reply)
    ai_state = db.scalar(select(ReviewAiState).where(ReviewAiState.review_id == review.id))
    if ai_state:
        ai_state.draft_reply = payload.reply_text.strip()
        ai_state.is_posted = True
        ai_state.updated_at = now
    db.commit()
    db.refresh(reply)
    return ReplyOut.model_validate(reply, from_attributes=True)


@router.patch("/api/replies/{review_id}", response_model=ReplyOut)
def update_reply(
    review_id: int,
    payload: ReplyUpdateIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReplyOut:
    reply = db.scalar(select(ReviewReply).where(ReviewReply.review_id == review_id))
    if not reply:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reply not found.")
    reply.reply_text = payload.reply_text.strip()
    reply.owner_name = str(current_user.get("full_name") or reply.owner_name).strip()
    reply.offer_id = payload.offer_id
    reply.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(reply)
    return ReplyOut.model_validate(reply, from_attributes=True)


class AiReplyIn(BaseModel):
    regenerate: bool = False


class AiReplyOut(BaseModel):
    review_id: int
    sentiment: str
    classification: str = "Neutral"
    is_spam: bool = False
    rating: float
    topics: List[str]
    language: str
    reply: str
    used_llm: bool


class AiBatchIn(BaseModel):
    restaurant_id: int
    batch_size: int = Field(default=10, ge=1, le=50)
    review_ids: Optional[List[int]] = None
    regenerate_all: bool = False
    cursor_after_id: int = Field(default=0, ge=0)


class AiBatchOut(BaseModel):
    total_reviews: int
    processed_count: int
    newly_processed: int
    succeeded_count: int = 0
    failed_count: int = 0
    failed_ids: List[int] = Field(default_factory=list)
    next_cursor_id: int = 0
    remaining: int
    completed: bool


@router.post("/api/reviews/ai-batch", response_model=AiBatchOut)
def run_ai_reviews_batch(
    payload: AiBatchIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AiBatchOut:
    owner_name = str(current_user.get("full_name") or current_user.get("email") or "Owner").strip()
    res = process_reviews_batch(
        db,
        payload.restaurant_id,
        owner_name=owner_name,
        batch_size=payload.batch_size,
        review_ids_filter=payload.review_ids,
        regenerate_all=payload.regenerate_all,
        cursor_after_id=payload.cursor_after_id,
    )
    return AiBatchOut(**res)


@router.post("/api/reviews/{review_id}/ai-reply", response_model=AiReplyOut)
def generate_ai_review_reply(
    review_id: int,
    payload: Optional[AiReplyIn] = None,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AiReplyOut:
    del current_user
    review = db.scalar(
        select(Review)
        .options(joinedload(Review.rating_detail), joinedload(Review.restaurant))
        .where(Review.id == review_id)
    )
    if not review:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found.")

    is_regen = bool(payload.regenerate) if payload else False
    existing_reply_row = db.scalar(select(ReviewReply).where(ReviewReply.review_id == review.id))
    existing_ai = db.scalar(select(ReviewAiState).where(ReviewAiState.review_id == review.id))
    avoid_reply = (
        existing_reply_row.reply_text
        if existing_reply_row and existing_reply_row.reply_text
        else (existing_ai.draft_reply if existing_ai and existing_ai.draft_reply else None)
    )
    recent_replies = db.scalars(
        select(ReviewReply.reply_text)
        .where(ReviewReply.restaurant_id == review.restaurant_id)
        .order_by(ReviewReply.id.desc())
        .limit(15)
    ).all()

    result = analyze_and_generate_reply(
        review,
        regenerate=is_regen,
        existing_replies=[r for r in recent_replies if r],
        avoid_reply=avoid_reply if is_regen else None,
        variation_hint=int(datetime.now(timezone.utc).timestamp()) if is_regen else 0,
    )
    upsert_review_ai_state(db, review, result, commit=True)
    return AiReplyOut(**result)


@router.delete("/api/replies/{review_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_reply(
    review_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    del current_user
    reply = db.scalar(select(ReviewReply).where(ReviewReply.review_id == review_id))
    if not reply:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reply not found.")
    db.delete(reply)
    db.commit()


# ---------- Offers & Promotions Endpoints ----------

@router.get("/api/offers", response_model=List[OfferOut])
def list_offers(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[OfferOut]:
    del current_user
    stmt = select(RestaurantOffer, Restaurant.short_name, Restaurant.name).join(
        Restaurant, Restaurant.id == RestaurantOffer.restaurant_id
    )
    if restaurant_id is not None:
        stmt = stmt.where(RestaurantOffer.restaurant_id == restaurant_id)
    rows = db.execute(stmt.order_by(RestaurantOffer.start_date.asc(), RestaurantOffer.id.desc())).all()
    usage_rows = db.execute(
        select(ReviewReply.offer_id, func.count(ReviewReply.id))
        .where(ReviewReply.offer_id.is_not(None))
        .group_by(ReviewReply.offer_id)
    ).all()
    usage_map = {oid: int(cnt) for oid, cnt in usage_rows}
    return [
        _serialize_offer(offer, short_name or name, used_in_replies_count=usage_map.get(offer.id, 0))
        for offer, short_name, name in rows
    ]


@router.post("/api/offers", response_model=OfferOut, status_code=status.HTTP_201_CREATED)
def create_offer(
    payload: OfferCreateIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OfferOut:
    del current_user
    rest = db.scalar(select(Restaurant).where(Restaurant.id == payload.restaurant_id))
    if not rest:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found.")

    now = datetime.now(timezone.utc)
    offer = RestaurantOffer(
        restaurant_id=rest.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        price_or_discount=payload.price_or_discount.strip(),
        festival_name=payload.festival_name.strip() if payload.festival_name else None,
        start_date=payload.start_date,
        end_date=payload.end_date,
        terms=payload.terms.strip() if payload.terms else None,
        is_paused=False,
        created_at=now,
        updated_at=now,
    )
    db.add(offer)
    db.commit()
    db.refresh(offer)
    return _serialize_offer(offer, rest.short_name or rest.name)


@router.patch("/api/offers/{offer_id}", response_model=OfferOut)
def update_offer(
    offer_id: int,
    payload: OfferUpdateIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OfferOut:
    del current_user
    offer = db.scalar(select(RestaurantOffer).where(RestaurantOffer.id == offer_id))
    if not offer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Offer not found.")

    next_start = payload.start_date if payload.start_date is not None else offer.start_date
    next_end = payload.end_date if payload.end_date is not None else offer.end_date
    if next_end < next_start:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="End date cannot be before start date.",
        )

    if payload.title is not None:
        offer.title = payload.title.strip()
    if payload.description is not None:
        offer.description = payload.description.strip()
    if payload.price_or_discount is not None:
        offer.price_or_discount = payload.price_or_discount.strip()
    if payload.festival_name is not None:
        offer.festival_name = payload.festival_name.strip() or None
    if payload.start_date is not None:
        offer.start_date = payload.start_date
    if payload.end_date is not None:
        offer.end_date = payload.end_date
    if payload.terms is not None:
        offer.terms = payload.terms.strip() or None
    if payload.is_paused is not None:
        offer.is_paused = payload.is_paused
    offer.updated_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(offer)
    rest = db.scalar(select(Restaurant).where(Restaurant.id == offer.restaurant_id))
    return _serialize_offer(offer, (rest.short_name or rest.name) if rest else "Restaurant")


@router.delete("/api/offers/{offer_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_offer(
    offer_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    del current_user
    offer = db.scalar(select(RestaurantOffer).where(RestaurantOffer.id == offer_id))
    if not offer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Offer not found.")
    db.delete(offer)
    db.commit()
