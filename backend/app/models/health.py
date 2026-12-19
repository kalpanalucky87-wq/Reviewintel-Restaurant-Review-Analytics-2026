from datetime import date, datetime, timezone
from typing import List, Optional

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class BusinessAssumptionState(Base):
    """Owner verification state (Correct / Wrong) and note for an AI assumption."""

    __tablename__ = "business_assumption_states"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    assumption_key: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    owner_verdict: Mapped[str] = mapped_column(
        String(32), nullable=False, default="Unreviewed"
    )  # Unreviewed | Correct | Wrong
    owner_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, onupdate=_utc_now, nullable=False
    )


class BusinessActionTask(Base):
    """Executor action plan task scoped to logged-in owner and restaurant."""

    __tablename__ = "business_action_tasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    owner_email: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    linked_risk: Mapped[Optional[str]] = mapped_column(String(140), nullable=True)
    linked_suggestion: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    assigned_to: Mapped[str] = mapped_column(String(100), nullable=False, default="Owner")
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    priority: Mapped[str] = mapped_column(String(24), nullable=False, default="Medium")
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="To do"
    )  # To do | In progress | Done | Blocked
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    review_ids: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=list)
    completed_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, onupdate=_utc_now, nullable=False
    )


class BusinessChecklistItem(Base):
    """Optional weekly checklist item per restaurant."""

    __tablename__ = "business_checklist_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    restaurant_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_key: Mapped[str] = mapped_column(String(100), nullable=False)
    label: Mapped[str] = mapped_column(String(200), nullable=False)
    is_checked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, onupdate=_utc_now, nullable=False
    )
