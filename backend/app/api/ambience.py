from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import AmbienceSuggestion
from app.services.agentic_ai import resolve_zomato_restaurant
from app.services.ambience_analyzer import analyze_ambience, answer_ambience_question

router = APIRouter(prefix="/api/ambience", tags=["Ambience & Spot Analyzer"])


class AmbienceQaIn(BaseModel):
    restaurant_id: Optional[int] = None
    question: str = Field(..., min_length=2, max_length=1000)
    history: List[Dict[str, str]] = Field(default_factory=list)


class AmbienceSuggestionIn(BaseModel):
    restaurant_id: int
    title: str = Field(..., min_length=2, max_length=240)
    suggestion_text: str = Field(..., min_length=2, max_length=2000)
    source_question: Optional[str] = Field(default=None, max_length=300)
    area_or_aspect: Optional[str] = Field(default=None, max_length=100)
    review_ids: List[int] = Field(default_factory=list)


class AmbienceSuggestionPatchIn(BaseModel):
    status: str = Field(..., pattern="^(To do|In progress|Done)$")


@router.get("/analysis")
def get_ambience_analysis(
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
    return analyze_ambience(db, restaurant)


@router.post("/qa")
def ask_ambience_qa(
    payload: AmbienceQaIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    return answer_ambience_question(
        db=db,
        restaurant=restaurant,
        question=payload.question,
        history=payload.history,
    )


@router.get("/suggestions")
def list_ambience_suggestions(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[Dict[str, Any]]:
    del current_user
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    rows = (
        db.scalars(
            select(AmbienceSuggestion)
            .where(AmbienceSuggestion.restaurant_id == restaurant.id)
            .order_by(AmbienceSuggestion.created_at.desc(), AmbienceSuggestion.id.desc())
        )
        .all()
    )
    return [
        {
            "id": r.id,
            "restaurant_id": r.restaurant_id,
            "title": r.title,
            "suggestion_text": r.suggestion_text,
            "source_question": r.source_question or "",
            "area_or_aspect": r.area_or_aspect or "",
            "review_ids": list(r.review_ids or []),
            "status": r.status,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/suggestions", status_code=status.HTTP_201_CREATED)
def create_ambience_suggestion(
    payload: AmbienceSuggestionIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    row = AmbienceSuggestion(
        restaurant_id=restaurant.id,
        title=payload.title.strip(),
        suggestion_text=payload.suggestion_text.strip(),
        source_question=payload.source_question,
        area_or_aspect=payload.area_or_aspect,
        review_ids=list(payload.review_ids or []),
        status="To do",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "restaurant_id": row.restaurant_id,
        "title": row.title,
        "suggestion_text": row.suggestion_text,
        "source_question": row.source_question or "",
        "area_or_aspect": row.area_or_aspect or "",
        "review_ids": list(row.review_ids or []),
        "status": row.status,
        "created_at": row.created_at.isoformat(),
    }


@router.patch("/suggestions/{suggestion_id}")
def update_ambience_suggestion_status(
    suggestion_id: int,
    payload: AmbienceSuggestionPatchIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    del current_user
    row = db.scalar(select(AmbienceSuggestion).where(AmbienceSuggestion.id == suggestion_id))
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Suggestion not found.")
    row.status = payload.status
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "restaurant_id": row.restaurant_id,
        "title": row.title,
        "suggestion_text": row.suggestion_text,
        "source_question": row.source_question or "",
        "area_or_aspect": row.area_or_aspect or "",
        "review_ids": list(row.review_ids or []),
        "status": row.status,
        "created_at": row.created_at.isoformat(),
    }


@router.delete("/suggestions/{suggestion_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_ambience_suggestion(
    suggestion_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    del current_user
    row = db.scalar(select(AmbienceSuggestion).where(AmbienceSuggestion.id == suggestion_id))
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Suggestion not found.")
    db.delete(row)
    db.commit()
