import csv
from datetime import date, datetime, timezone
import io
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import (
    BusinessActionTask,
    BusinessAssumptionState,
    BusinessChecklistItem,
)
from app.services.agentic_ai import resolve_zomato_restaurant
from app.services.business_health import (
    WEEKLY_CHECKLIST_DEFAULTS,
    answer_health_question,
    explain_assumption_with_ai,
    get_business_health_report,
)

router = APIRouter(prefix="/api/health-advisor", tags=["Business Health Advisor"])


class AssumptionStateIn(BaseModel):
    restaurant_id: int
    assumption_key: str = Field(..., min_length=1, max_length=200)
    owner_verdict: str = Field(..., pattern="^(Unreviewed|Correct|Wrong)$")
    owner_note: Optional[str] = Field(default=None, max_length=1000)


class ActionTaskCreateIn(BaseModel):
    restaurant_id: int
    title: str = Field(..., min_length=2, max_length=240)
    linked_risk: Optional[str] = Field(default=None, max_length=140)
    linked_suggestion: Optional[str] = Field(default=None, max_length=2000)
    assigned_to: str = Field(default="Owner", min_length=1, max_length=100)
    due_date: Optional[date] = None
    priority: str = Field(default="Medium", pattern="^(High|Medium|Low)$")
    status: str = Field(default="To do", pattern="^(To do|In progress|Done|Blocked)$")
    notes: Optional[str] = Field(default=None, max_length=2000)
    review_ids: List[int] = Field(default_factory=list)


class ActionTaskPatchIn(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=240)
    assigned_to: Optional[str] = Field(default=None, min_length=1, max_length=100)
    due_date: Optional[date] = None
    priority: Optional[str] = Field(default=None, pattern="^(High|Medium|Low)$")
    status: Optional[str] = Field(default=None, pattern="^(To do|In progress|Done|Blocked)$")
    notes: Optional[str] = Field(default=None, max_length=2000)


class ChecklistToggleIn(BaseModel):
    restaurant_id: int
    item_key: str = Field(..., min_length=1, max_length=100)
    is_checked: bool


class HealthQaIn(BaseModel):
    restaurant_id: Optional[int] = None
    question: str = Field(..., min_length=2, max_length=1000)
    history: List[Dict[str, str]] = Field(default_factory=list)


@router.get("/report")
def get_health_report(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    return get_business_health_report(db, restaurant)


class AssumptionExplainIn(BaseModel):
    restaurant_id: Optional[int] = None
    assumption_key: str = Field(..., min_length=1, max_length=200)


@router.post("/assumptions/explain")
def explain_assumption_endpoint(
    payload: AssumptionExplainIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found.")
    try:
        return explain_assumption_with_ai(
            db=db,
            restaurant=restaurant,
            assumption_key=payload.assumption_key,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.put("/assumptions")
def save_assumption_verdict(
    payload: AssumptionStateIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found.")

    row = db.scalar(
        select(BusinessAssumptionState).where(
            BusinessAssumptionState.restaurant_id == restaurant.id,
            BusinessAssumptionState.assumption_key == payload.assumption_key,
        )
    )
    now = datetime.now(timezone.utc)
    if row:
        row.owner_verdict = payload.owner_verdict
        row.owner_note = payload.owner_note.strip() if payload.owner_note else None
        row.updated_at = now
    else:
        row = BusinessAssumptionState(
            restaurant_id=restaurant.id,
            assumption_key=payload.assumption_key,
            owner_verdict=payload.owner_verdict,
            owner_note=payload.owner_note.strip() if payload.owner_note else None,
            updated_at=now,
        )
        db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "restaurant_id": row.restaurant_id,
        "assumption_key": row.assumption_key,
        "owner_verdict": row.owner_verdict,
        "owner_note": row.owner_note or "",
    }


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
def create_action_task(
    payload: ActionTaskCreateIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found.")
    now = datetime.now(timezone.utc)
    completed_dt = date.today() if payload.status == "Done" else None
    task = BusinessActionTask(
        restaurant_id=restaurant.id,
        owner_email=str(current_user.get("email") or ""),
        title=payload.title.strip(),
        linked_risk=payload.linked_risk,
        linked_suggestion=payload.linked_suggestion,
        assigned_to=payload.assigned_to.strip() or "Owner",
        due_date=payload.due_date,
        priority=payload.priority,
        status=payload.status,
        notes=payload.notes.strip() if payload.notes else None,
        review_ids=list(payload.review_ids or []),
        completed_date=completed_dt,
        created_at=now,
        updated_at=now,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return {
        "id": task.id,
        "restaurant_id": task.restaurant_id,
        "title": task.title,
        "linked_risk": task.linked_risk or "",
        "linked_suggestion": task.linked_suggestion or "",
        "assigned_to": task.assigned_to,
        "due_date": task.due_date.isoformat() if task.due_date else None,
        "priority": task.priority,
        "status": task.status,
        "notes": task.notes or "",
        "completed_date": task.completed_date.isoformat() if task.completed_date else None,
    }


@router.patch("/tasks/{task_id}")
def update_action_task(
    task_id: int,
    payload: ActionTaskPatchIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    task = db.scalar(select(BusinessActionTask).where(BusinessActionTask.id == task_id))
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    if payload.title is not None:
        task.title = payload.title.strip()
    if payload.assigned_to is not None:
        task.assigned_to = payload.assigned_to.strip()
    if payload.due_date is not None:
        task.due_date = payload.due_date
    if payload.priority is not None:
        task.priority = payload.priority
    if payload.notes is not None:
        task.notes = payload.notes.strip() if payload.notes else None
    if payload.status is not None:
        task.status = payload.status
        if payload.status == "Done" and task.completed_date is None:
            task.completed_date = date.today()
        elif payload.status != "Done":
            task.completed_date = None
    task.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(task)
    return {
        "id": task.id,
        "restaurant_id": task.restaurant_id,
        "title": task.title,
        "status": task.status,
        "completed_date": task.completed_date.isoformat() if task.completed_date else None,
    }


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_action_task(
    task_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    task = db.scalar(select(BusinessActionTask).where(BusinessActionTask.id == task_id))
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    user_email = str(current_user.get("email") or "").strip().lower()
    if task.owner_email and task.owner_email.strip().lower() != user_email:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the owner can remove tasks.",
        )
    db.delete(task)
    db.commit()


@router.put("/checklist")
def toggle_checklist_item(
    payload: ChecklistToggleIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found.")
    label = dict(WEEKLY_CHECKLIST_DEFAULTS).get(payload.item_key, payload.item_key)
    row = db.scalar(
        select(BusinessChecklistItem).where(
            BusinessChecklistItem.restaurant_id == restaurant.id,
            BusinessChecklistItem.item_key == payload.item_key,
        )
    )
    now = datetime.now(timezone.utc)
    if row:
        row.is_checked = payload.is_checked
        row.updated_at = now
    else:
        row = BusinessChecklistItem(
            restaurant_id=restaurant.id,
            item_key=payload.item_key,
            label=label,
            is_checked=payload.is_checked,
            updated_at=now,
        )
        db.add(row)
    db.commit()
    return {"item_key": row.item_key, "is_checked": row.is_checked}


@router.post("/qa")
def ask_health_advisor_qa(
    payload: HealthQaIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found.")
    return answer_health_question(
        db=db,
        restaurant=restaurant,
        question=payload.question,
        history=payload.history,
    )


@router.get("/export-csv")
def export_action_plan_csv(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    del current_user
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found.")
    tasks = (
        db.scalars(
            select(BusinessActionTask)
            .where(BusinessActionTask.restaurant_id == restaurant.id)
            .order_by(BusinessActionTask.created_at.desc())
        )
        .all()
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Title", "Linked Risk", "Assigned To", "Due Date", "Priority", "Status", "Completed Date", "Notes"])
    for t in tasks:
        writer.writerow([
            t.id,
            t.title,
            t.linked_risk or "",
            t.assigned_to,
            t.due_date.isoformat() if t.due_date else "",
            t.priority,
            t.status,
            t.completed_date.isoformat() if t.completed_date else "",
            t.notes or "",
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="action-plan-{restaurant.id}.csv"'},
    )
