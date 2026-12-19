from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class AmbienceSuggestion(Base):
    """Owner's persisted ambience improvement list (To do / In progress / Done)."""

    __tablename__ = "ambience_suggestions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    suggestion_text: Mapped[str] = mapped_column(Text, nullable=False)
    source_question: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    area_or_aspect: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    review_ids: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=list)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="To do"
    )  # To do | In progress | Done
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, onupdate=_utc_now, nullable=False
    )
