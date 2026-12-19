"""Automatic report scheduler service backed by PostgreSQL report_schedules."""

import asyncio
from datetime import datetime, timedelta, timezone
from typing import List

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models import ReportSchedule, Restaurant
from app.services.report_service import generate_and_save_report

SCHEDULE_FREQUENCIES = ("daily", "weekly", "monthly")

INTERVAL_MAP = {
    "daily": timedelta(days=1),
    "weekly": timedelta(days=7),
    "monthly": timedelta(days=30),
}


def ensure_restaurant_schedules(db: Session, restaurant_id: int) -> List[ReportSchedule]:
    """Ensure daily, weekly, and monthly schedule rows exist for a restaurant."""
    existing = db.scalars(
        select(ReportSchedule).where(ReportSchedule.restaurant_id == restaurant_id)
    ).all()
    by_freq = {row.frequency: row for row in existing}
    changed = False
    for freq in SCHEDULE_FREQUENCIES:
        if freq not in by_freq:
            row = ReportSchedule(
                restaurant_id=restaurant_id,
                frequency=freq,
                enabled=False,
            )
            db.add(row)
            by_freq[freq] = row
            changed = True
    if changed:
        db.commit()
        for freq in SCHEDULE_FREQUENCIES:
            db.refresh(by_freq[freq])
    return [by_freq[freq] for freq in SCHEDULE_FREQUENCIES]


def update_restaurant_schedule(
    db: Session,
    restaurant_id: int,
    frequency: str,
    enabled: bool,
) -> ReportSchedule:
    """Enable or disable a daily, weekly, or monthly schedule."""
    ensure_restaurant_schedules(db, restaurant_id)
    sched = db.scalar(
        select(ReportSchedule).where(
            ReportSchedule.restaurant_id == restaurant_id,
            ReportSchedule.frequency == frequency,
        )
    )
    now = datetime.now(timezone.utc)
    sched.enabled = enabled
    if enabled:
        sched.next_run_at = now + INTERVAL_MAP[frequency]
    else:
        sched.next_run_at = None
    sched.updated_at = now
    db.commit()
    db.refresh(sched)
    return sched


def run_due_schedules(
    db: Session, restaurant_id: int | None = None, force: bool = False
) -> List[int]:
    """Generate and persist reports for enabled schedules that are due (or forced for testing)."""
    now = datetime.now(timezone.utc)
    stmt = select(ReportSchedule).where(ReportSchedule.enabled.is_(True))
    if restaurant_id is not None:
        stmt = stmt.where(ReportSchedule.restaurant_id == restaurant_id)
    if not force:
        stmt = stmt.where(
            ReportSchedule.next_run_at.is_not(None),
            ReportSchedule.next_run_at <= now,
        )

    due_rows = db.scalars(stmt).all()
    created_ids: List[int] = []
    for sched in due_rows:
        restaurant = db.scalar(
            select(Restaurant).where(Restaurant.id == sched.restaurant_id)
        )
        if not restaurant:
            continue
        report_data = generate_and_save_report(
            db=db,
            restaurant=restaurant,
            report_type=sched.frequency,
            is_scheduled=True,
        )
        sched.last_run_at = now
        sched.next_run_at = now + INTERVAL_MAP.get(sched.frequency, timedelta(days=1))
        sched.updated_at = now
        db.commit()
        created_ids.append(report_data["id"])
    return created_ids


async def scheduler_background_loop(stop_event: asyncio.Event) -> None:
    """Periodic background loop checking enabled report schedules every 60 seconds."""
    while not stop_event.is_set():
        try:
            with SessionLocal() as db:
                run_due_schedules(db, force=False)
        except Exception:
            pass
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=60.0)
        except asyncio.TimeoutError:
            continue
