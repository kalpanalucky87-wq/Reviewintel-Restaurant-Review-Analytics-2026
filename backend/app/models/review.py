from datetime import date, datetime, timezone
from typing import List, Optional

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Review(Base):
    """Customer review record scoped to a restaurant."""

    __tablename__ = "reviews"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    review_code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    review_text: Mapped[str] = mapped_column(Text, nullable=False)
    sentiment: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    aspects: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    quality_status: Mapped[str] = mapped_column(
        String(40), nullable=False, default="Verified"
    )
    review_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    is_sample: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="0"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    restaurant = relationship("Restaurant", back_populates="reviews")
    rating_detail: Mapped[Optional["ReviewRating"]] = relationship(
        "ReviewRating",
        back_populates="review",
        uselist=False,
        cascade="all, delete-orphan",
    )
