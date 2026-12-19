from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import DateTime, Float, ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class ReviewRating(Base):
    """Structured overall and aspect-level ratings for a customer review."""

    __tablename__ = "review_ratings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    review_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("reviews.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    overall_rating: Mapped[float] = mapped_column(Float, nullable=False)
    food_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    service_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    cleanliness_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    wait_time_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    review = relationship("Review", back_populates="rating_detail")
