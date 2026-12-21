from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import Notification
from app.services.notifications import (
    evaluate_notifications_for_owner,
    get_or_create_preferences,
)

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])


class NotificationOut(BaseModel):
    id: int
    restaurant_id: Optional[int] = None
    category: str
    severity: str
    title: str
    description: str
    link: str
    is_read: bool
    event_key: str
    created_at: datetime

    model_config = {"from_attributes": True}


class NotificationListOut(BaseModel):
    items: List[NotificationOut]
    unread_count: int
    total_count: int


class NotificationPreferenceOut(BaseModel):
    negative_trend_enabled: bool
    recurring_complaints_enabled: bool
    pending_tasks_enabled: bool

    model_config = {"from_attributes": True}


class NotificationPreferenceIn(BaseModel):
    negative_trend_enabled: Optional[bool] = None
    recurring_complaints_enabled: Optional[bool] = None
    pending_tasks_enabled: Optional[bool] = None


@router.get("", response_model=NotificationListOut)
def list_notifications(
    filter: str = Query(default="all", pattern="^(all|unread|critical|insights)$"),
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationListOut:
    evaluate_notifications_for_owner(db, current_user, restaurant_id=restaurant_id)
    owner_id = int(current_user["id"])

    stmt = select(Notification).where(Notification.owner_id == owner_id)
    if filter == "unread":
        stmt = stmt.where(Notification.is_read.is_(False))
    elif filter == "critical":
        stmt = stmt.where(Notification.severity == "critical")
    elif filter == "insights":
        stmt = stmt.where(
            Notification.category.in_(("negative_trend", "recurring_complaints"))
        )

    rows = db.scalars(
        stmt.order_by(Notification.is_read.asc(), Notification.created_at.desc(), Notification.id.desc())
    ).all()

    unread_count = (
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.owner_id == owner_id,
                Notification.is_read.is_(False),
            )
        )
        or 0
    )
    total_count = (
        db.scalar(
            select(func.count(Notification.id)).where(Notification.owner_id == owner_id)
        )
        or 0
    )
    return NotificationListOut(
        items=[NotificationOut.model_validate(r) for r in rows],
        unread_count=int(unread_count),
        total_count=int(total_count),
    )


@router.get("/unread-count")
def get_unread_count(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, int]:
    evaluate_notifications_for_owner(db, current_user, restaurant_id=restaurant_id)
    owner_id = int(current_user["id"])
    unread_count = (
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.owner_id == owner_id,
                Notification.is_read.is_(False),
            )
        )
        or 0
    )
    return {"unread_count": int(unread_count)}


@router.get("/preferences", response_model=NotificationPreferenceOut)
def get_preferences(
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationPreferenceOut:
    pref = get_or_create_preferences(db, int(current_user["id"]))
    return NotificationPreferenceOut.model_validate(pref)


@router.put("/preferences", response_model=NotificationPreferenceOut)
def update_preferences(
    payload: NotificationPreferenceIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationPreferenceOut:
    pref = get_or_create_preferences(db, int(current_user["id"]))
    if payload.negative_trend_enabled is not None:
        pref.negative_trend_enabled = payload.negative_trend_enabled
    if payload.recurring_complaints_enabled is not None:
        pref.recurring_complaints_enabled = payload.recurring_complaints_enabled
    if payload.pending_tasks_enabled is not None:
        pref.pending_tasks_enabled = payload.pending_tasks_enabled
    db.commit()
    db.refresh(pref)
    return NotificationPreferenceOut.model_validate(pref)


@router.patch("/{notification_id}/read", response_model=NotificationOut)
def mark_notification_read(
    notification_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationOut:
    owner_id = int(current_user["id"])
    row = db.scalar(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.owner_id == owner_id,
        )
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found."
        )
    row.is_read = True
    db.commit()
    db.refresh(row)
    return NotificationOut.model_validate(row)


@router.post("/mark-all-read")
def mark_all_notifications_read(
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, int]:
    owner_id = int(current_user["id"])
    res = db.execute(
        update(Notification)
        .where(Notification.owner_id == owner_id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    db.commit()
    return {"updated": int(res.rowcount or 0)}


@router.delete("/{notification_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_notification(
    notification_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    owner_id = int(current_user["id"])
    row = db.scalar(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.owner_id == owner_id,
        )
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found."
        )
    db.delete(row)
    db.commit()
