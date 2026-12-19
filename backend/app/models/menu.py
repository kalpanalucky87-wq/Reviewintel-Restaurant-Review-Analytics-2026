from datetime import date, datetime, timezone
from typing import List, Optional

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class MenuItem(Base):
    """Per-restaurant menu item catalog, structured menu entries, and owner overrides."""

    __tablename__ = "menu_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    canonical_name: Mapped[str] = mapped_column(String(140), nullable=False, index=True)
    cuisine: Mapped[str] = mapped_column(String(40), nullable=False, default="Other", index=True)
    source: Mapped[str] = mapped_column(
        String(32), nullable=False, default="nlp_override"
    )  # structured_menu | nlp_override
    is_hidden: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    merged_into: Mapped[Optional[str]] = mapped_column(String(140), nullable=True)
    aliases: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, onupdate=_utc_now, nullable=False
    )


class MenuReviewState(Base):
    """Tracks incremental dish-extraction watermark per review and model version."""

    __tablename__ = "menu_review_states"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    review_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("reviews.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    model_version: Mapped[str] = mapped_column(String(40), nullable=False)
    dish_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    processed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )


class ReviewDishExtraction(Base):
    """Extracted dish mention with dish-level sentiment and attribute signals."""

    __tablename__ = "review_dish_extractions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    review_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("reviews.id", ondelete="CASCADE"), nullable=False, index=True
    )
    canonical_dish: Mapped[str] = mapped_column(String(140), nullable=False, index=True)
    matched_text: Mapped[str] = mapped_column(String(140), nullable=False)
    cuisine: Mapped[str] = mapped_column(String(40), nullable=False, default="Other", index=True)
    sentiment: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    confidence: Mapped[float] = mapped_column(Float, nullable=False, default=0.7)
    attributes: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    model_version: Mapped[str] = mapped_column(String(40), nullable=False)
    processed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )


class MenuExtractionJob(Base):
    """Background extraction job tracker for large datasets."""

    __tablename__ = "menu_extraction_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="pending"
    )  # pending | running | completed | failed
    total_reviews: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    processed_reviews: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    skipped_unchanged: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    dishes_found: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    model_version: Mapped[str] = mapped_column(String(40), nullable=False)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class CustomerRequestState(Base):
    """Owner workflow status, note, and action date for a grouped customer request."""

    __tablename__ = "customer_request_states"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    request_key: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="New"
    )  # New | Considering | Trying it | Done | Not doing
    owner_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    action_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, onupdate=_utc_now, nullable=False
    )


class MenuDishIdea(Base):
    """Owner's 'My ideas' list for new dishes and recipe changes from customer requests."""

    __tablename__ = "menu_dish_ideas"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    request_key: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    request_type: Mapped[str] = mapped_column(String(64), nullable=False)
    dish_name: Mapped[Optional[str]] = mapped_column(String(140), nullable=True)
    direction: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    support_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )
