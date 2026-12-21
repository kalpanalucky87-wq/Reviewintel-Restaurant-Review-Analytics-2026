"""Owner-scoped smart notification engine using real review & task data only."""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import BusinessActionTask, Notification, NotificationPreference, Restaurant, Review
from app.services.review_metrics import scoped_review_filters

_SEVERITY_RANK = {"info": 1, "warning": 2, "critical": 3}
_THROTTLE_SECONDS = 3600

_THEME_MAP = {
    "Food Quality": "Food Quality",
    "Taste": "Food Quality",
    "Price": "Pricing",
    "Staff Behaviour": "Service",
    "Waiting Time": "Service",
    "Delivery": "Service",
    "Ambience": "Ambience",
    "Cleanliness": "Ambience",
}


def get_or_create_preferences(db: Session, owner_id: int) -> NotificationPreference:
    pref = db.scalar(
        select(NotificationPreference).where(NotificationPreference.owner_id == owner_id)
    )
    if not pref:
        pref = NotificationPreference(
            owner_id=owner_id,
            negative_trend_enabled=True,
            recurring_complaints_enabled=True,
            pending_tasks_enabled=True,
        )
        db.add(pref)
        db.commit()
        db.refresh(pref)
    return pref


def _upsert_notification(
    db: Session,
    *,
    owner_id: int,
    restaurant_id: Optional[int],
    category: str,
    severity: str,
    title: str,
    description: str,
    link: str,
    event_key: str,
    now: datetime,
) -> None:
    existing = db.scalar(
        select(Notification).where(
            Notification.owner_id == owner_id,
            Notification.event_key == event_key,
        )
    )
    if not existing:
        db.add(
            Notification(
                owner_id=owner_id,
                restaurant_id=restaurant_id,
                category=category,
                severity=severity,
                title=title,
                description=description,
                link=link,
                is_read=False,
                event_key=event_key,
                created_at=now,
            )
        )
        return

    # Dedupe: re-alert only if severity increased
    if _SEVERITY_RANK.get(severity, 0) > _SEVERITY_RANK.get(existing.severity, 0):
        existing.severity = severity
        existing.title = title
        existing.description = description
        existing.is_read = False
        existing.created_at = now


def _resolve_target_restaurant(
    db: Session, restaurant_id: Optional[int]
) -> Optional[Restaurant]:
    if restaurant_id is not None:
        return db.scalar(
            select(Restaurant).where(
                Restaurant.id == restaurant_id,
                Restaurant.slug.like("zomato-%"),
            )
        )
    return db.scalar(
        select(Restaurant)
        .where(Restaurant.slug.like("zomato-%"), Restaurant.name.ilike("Mane Thindi"))
        .order_by(Restaurant.id.asc())
    ) or db.scalar(
        select(Restaurant)
        .where(Restaurant.slug.like("zomato-%"))
        .order_by(Restaurant.id.asc())
    )


def evaluate_notifications_for_owner(
    db: Session,
    current_user: Dict[str, Any],
    restaurant_id: Optional[int] = None,
    *,
    force: bool = False,
) -> None:
    """Evaluate real-data notification rules for the authenticated owner (throttled 1/hr)."""
    owner_id = int(current_user["id"])
    owner_email = str(current_user.get("email") or "").strip().lower()
    now = datetime.now(timezone.utc)

    pref = get_or_create_preferences(db, owner_id)
    if not force and pref.last_evaluated_at is not None:
        last_eval = pref.last_evaluated_at
        if last_eval.tzinfo is None:
            last_eval = last_eval.replace(tzinfo=timezone.utc)
        if (now - last_eval).total_seconds() < _THROTTLE_SECONDS:
            return

    pref.last_evaluated_at = now
    today = date.today()
    iso_year, iso_week, _ = today.isocalendar()
    week_bucket = f"{iso_year}-W{iso_week:02d}"

    rest = _resolve_target_restaurant(db, restaurant_id)
    if rest is not None and (
        pref.negative_trend_enabled or pref.recurring_complaints_enabled
    ):
        cutoff_37d = today - timedelta(days=36)
        recent_reviews: List[Review] = db.scalars(
            select(Review).where(
                *scoped_review_filters(rest.id),
                Review.review_date >= cutoff_37d,
            )
        ).all()

        # Rule 1: Negative-review trend (last 7 days vs prior 30-day baseline)
        if pref.negative_trend_enabled:
            cutoff_7d = today - timedelta(days=6)
            win_7d = [r for r in recent_reviews if r.review_date >= cutoff_7d]
            base_30d = [r for r in recent_reviews if r.review_date < cutoff_7d]
            if len(win_7d) >= 5 and len(base_30d) >= 1:
                neg_7d_pct = (
                    sum(1 for r in win_7d if r.sentiment == "Negative") / len(win_7d)
                ) * 100.0
                neg_30d_pct = (
                    sum(1 for r in base_30d if r.sentiment == "Negative") / len(base_30d)
                ) * 100.0
                increase_pts = round(neg_7d_pct - neg_30d_pct)
                if increase_pts >= 15:
                    severity = "critical" if increase_pts >= 30 else "warning"
                    _upsert_notification(
                        db,
                        owner_id=owner_id,
                        restaurant_id=rest.id,
                        category="negative_trend",
                        severity=severity,
                        title=f"Negative Review Spike at {rest.short_name}",
                        description=(
                            f"Negative share rose by {increase_pts} percentage points in the last 7 days "
                            f"({round(neg_7d_pct)}% across {len(win_7d)} reviews vs {round(neg_30d_pct)}% prior 30-day baseline)."
                        ),
                        link="/dashboard",
                        event_key=f"neg_trend:{rest.id}:{week_bucket}",
                        now=now,
                    )

        # Rule 2: Recurring complaints (3+ negative reviews on same theme within 14 days)
        if pref.recurring_complaints_enabled:
            cutoff_14d = today - timedelta(days=13)
            neg_14d = [
                r
                for r in recent_reviews
                if r.review_date >= cutoff_14d and r.sentiment == "Negative"
            ]
            theme_counts: Counter[str] = Counter()
            for r in neg_14d:
                seen_themes = {
                    _THEME_MAP[a] for a in (r.aspects or []) if a in _THEME_MAP
                }
                for th in seen_themes:
                    theme_counts[th] += 1

            for theme_name, count in theme_counts.items():
                if count >= 3:
                    severity = "critical" if count >= 6 else "warning"
                    theme_slug = theme_name.lower().replace(" ", "_")
                    _upsert_notification(
                        db,
                        owner_id=owner_id,
                        restaurant_id=rest.id,
                        category="recurring_complaints",
                        severity=severity,
                        title=f"Recurring {theme_name} Complaints ({count})",
                        description=(
                            f"{count} negative reviews mentioned {theme_name} at {rest.short_name} in the last 14 days."
                        ),
                        link="/explorer",
                        event_key=f"complaint:{rest.id}:{theme_slug}:{week_bucket}",
                        now=now,
                    )

    # Rule 3: Pending tasks overdue or due within 48 hours and not completed
    if pref.pending_tasks_enabled:
        due_cutoff = today + timedelta(days=2)
        task_filters = [
            BusinessActionTask.status != "Done",
            BusinessActionTask.due_date.is_not(None),
            BusinessActionTask.due_date <= due_cutoff,
        ]
        if owner_email:
            task_filters.append(
                or_(
                    BusinessActionTask.owner_email == owner_email,
                    BusinessActionTask.owner_email.is_(None),
                )
            )
        due_tasks = db.scalars(select(BusinessActionTask).where(*task_filters)).all()
        for task in due_tasks:
            is_overdue = task.due_date < today
            severity = "critical" if is_overdue else "warning"
            due_label = task.due_date.isoformat()
            status_word = "Overdue" if is_overdue else "Due Soon"
            _upsert_notification(
                db,
                owner_id=owner_id,
                restaurant_id=task.restaurant_id,
                category="pending_tasks",
                severity=severity,
                title=f"Action Task {status_word}: {task.title[:120]}",
                description=(
                    f"Priority: {task.priority} · Status: {task.status} · Due date: {due_label}."
                ),
                link="/health",
                event_key=f"task:{task.id}",
                now=now,
            )

    db.commit()
