from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import AgentTask
from app.schemas.agentic import (
    AgentOverviewOut,
    AgentRunIn,
    AgentTaskDecisionIn,
    AgentTaskOut,
)
from app.services.agentic_ai import (
    get_agent_overview,
    resolve_zomato_restaurant,
    run_agent_analysis,
    update_task_decision,
)

router = APIRouter(prefix="/api/agent", tags=["Agentic AI"])


@router.get("/overview", response_model=AgentOverviewOut)
def agent_overview(
    restaurant_id: Optional[int] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AgentOverviewOut:
    """Return Agentic AI tasks, summary metrics, and logs for the selected restaurant."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    data = get_agent_overview(db, restaurant, status_filter=status_filter)
    return AgentOverviewOut(**data)


@router.post("/analyze", response_model=AgentOverviewOut)
def analyze_restaurant_reviews(
    payload: AgentRunIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AgentOverviewOut:
    """Run the AI agent to analyze reviews, prioritize recurring issues, and propose tasks."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    data = run_agent_analysis(db, restaurant)
    return AgentOverviewOut(**data)


@router.patch("/tasks/{task_id}", response_model=AgentTaskOut)
def decide_agent_task(
    task_id: int,
    payload: AgentTaskDecisionIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AgentTaskOut:
    """Allow the restaurant owner to approve or reject a proposed Agentic AI task."""
    del current_user
    task = db.scalar(select(AgentTask).where(AgentTask.id == task_id))
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Agent task not found.",
        )
    updated = update_task_decision(db, task, new_status=payload.status, note=payload.note)
    return AgentTaskOut.model_validate(updated, from_attributes=True)
