from datetime import date
from typing import Any, Dict, List, Optional

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import MenuExtractionJob
from app.schemas.menu import (
    DishCuisineIn,
    DishDetailOut,
    DishHideIn,
    DishMergeIn,
    MenuConfigUpdateIn,
    MenuDashboardOut,
    MenuExtractIn,
    MenuExtractionJobOut,
    StructuredMenuItemsIn,
)
from app.services.agentic_ai import resolve_zomato_restaurant
from app.services.cuisine_lexicon import load_menu_config, save_menu_config
from app.services.customer_requests import (
    add_dish_idea,
    delete_dish_idea,
    get_customer_requests,
    list_dish_ideas,
    upsert_request_state,
)
from app.services.menu_pipeline import (
    correct_dish_cuisine,
    get_dish_detail,
    get_menu_dashboard,
    hide_dish,
    merge_dishes,
    run_menu_extraction,
    run_menu_extraction_job_async,
    upsert_structured_menu,
)

router = APIRouter(prefix="/api/menu", tags=["Menu Intelligence"])


@router.get("/dashboard", response_model=MenuDashboardOut)
def menu_dashboard(
    restaurant_id: Optional[int] = Query(default=None),
    cuisine: Optional[str] = Query(default=None),
    sentiment: Optional[str] = Query(default=None),
    attribute: Optional[str] = Query(default=None),
    min_rating: Optional[float] = Query(default=None, ge=1.0, le=5.0),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    search: Optional[str] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MenuDashboardOut:
    """Return Menu Item Intelligence metrics, cuisine breakdown, heatmap, and recommendations."""
    del current_user
    if start_date and end_date and start_date > end_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="start_date cannot be after end_date.",
        )
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    data = get_menu_dashboard(
        db=db,
        restaurant=restaurant,
        cuisine=cuisine,
        sentiment=sentiment,
        attribute=attribute,
        min_rating=min_rating,
        start_date=start_date,
        end_date=end_date,
        search=search,
    )
    return MenuDashboardOut(**data)


@router.get("/dishes/{dish_name}", response_model=DishDetailOut)
def dish_detail(
    dish_name: str,
    restaurant_id: Optional[int] = Query(default=None),
    sentiment: Optional[str] = Query(default=None),
    attribute: Optional[str] = Query(default=None),
    min_rating: Optional[float] = Query(default=None, ge=1.0, le=5.0),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DishDetailOut:
    """Return sentiment split, attribute ratings, trend, recommendations, and reviews for one dish."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    detail = get_dish_detail(
        db=db,
        restaurant=restaurant,
        dish_name=dish_name,
        sentiment=sentiment,
        attribute=attribute,
        min_rating=min_rating,
        start_date=start_date,
        end_date=end_date,
    )
    if not detail:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No review mentions found for dish '{dish_name}'.",
        )
    return DishDetailOut(**detail)


@router.post("/extract", response_model=MenuExtractionJobOut)
def extract_menu_items(
    payload: MenuExtractIn,
    background_tasks: BackgroundTasks,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MenuExtractionJobOut:
    """Incrementally extract dishes from new/modified reviews (inline or background)."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )

    cfg = load_menu_config()
    model_version = payload.model_version or str(cfg.get("model_version", "menu-nlp-1.0"))
    job = MenuExtractionJob(
        restaurant_id=restaurant.id,
        status="pending",
        model_version=model_version,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    if payload.background:
        background_tasks.add_task(
            run_menu_extraction_job_async,
            job.id,
            restaurant.id,
            payload.model_version,
        )
        return MenuExtractionJobOut.model_validate(job, from_attributes=True)

    run_menu_extraction(
        db=db,
        restaurant=restaurant,
        model_version_override=payload.model_version,
        job=job,
    )
    db.refresh(job)
    return MenuExtractionJobOut.model_validate(job, from_attributes=True)


@router.get("/jobs/{job_id}", response_model=MenuExtractionJobOut)
def get_extraction_job(
    job_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MenuExtractionJobOut:
    """Check progress of a background menu extraction job."""
    del current_user
    job = db.scalar(select(MenuExtractionJob).where(MenuExtractionJob.id == job_id))
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Menu extraction job not found.",
        )
    return MenuExtractionJobOut.model_validate(job, from_attributes=True)


@router.post("/dishes/merge")
def merge_menu_dishes(
    payload: DishMergeIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Merge duplicate or variant dish names and persist correction."""
    del current_user
    try:
        return merge_dishes(
            db,
            restaurant_id=payload.restaurant_id,
            source_dish=payload.source_dish,
            target_dish=payload.target_dish,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc


@router.post("/dishes/hide")
def hide_menu_dish(
    payload: DishHideIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Hide a non-dish or unwanted term from rankings and future extractions."""
    del current_user
    try:
        return hide_dish(
            db,
            restaurant_id=payload.restaurant_id,
            dish_name=payload.dish_name,
            hidden=payload.hidden,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc


@router.patch("/dishes/cuisine")
def update_dish_cuisine(
    payload: DishCuisineIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Correct a dish's cuisine label and persist for future runs."""
    del current_user
    try:
        return correct_dish_cuisine(
            db,
            restaurant_id=payload.restaurant_id,
            dish_name=payload.dish_name,
            cuisine=payload.cuisine,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc


@router.post("/structured-items")
def save_structured_menu(
    payload: StructuredMenuItemsIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Optionally store structured menu items as primary extraction list for a restaurant."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    saved = upsert_structured_menu(db, restaurant.id, payload.items)
    return {"restaurant_id": restaurant.id, "structured_items_saved": saved}


@router.get("/config")
def get_menu_configuration(
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    del current_user
    return load_menu_config(force_reload=True)


@router.put("/config")
def update_menu_configuration(
    payload: MenuConfigUpdateIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    del current_user
    updates = payload.model_dump(exclude_none=True)
    return save_menu_config(updates)


class RequestStatusIn(BaseModel):
    restaurant_id: int
    request_key: str = Field(..., min_length=1, max_length=200)
    status: str = Field(..., pattern="^(New|Considering|Trying it|Done|Not doing)$")
    owner_note: Optional[str] = Field(default=None, max_length=1000)
    action_date: Optional[date] = None


class DishIdeaIn(BaseModel):
    restaurant_id: int
    request_key: Optional[str] = Field(default=None, max_length=200)
    title: str = Field(..., min_length=1, max_length=200)
    request_type: str = Field(default="New dish request", max_length=64)
    dish_name: Optional[str] = Field(default=None, max_length=140)
    direction: Optional[str] = Field(default=None, max_length=100)
    notes: Optional[str] = Field(default=None, max_length=1000)
    support_count: int = Field(default=1, ge=1)


@router.get("/requests")
def list_customer_requests(
    restaurant_id: Optional[int] = Query(default=None),
    request_type: Optional[str] = Query(default=None),
    dish: Optional[str] = Query(default=None),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    search: Optional[str] = Query(default=None),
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
    return get_customer_requests(
        db=db,
        restaurant=restaurant,
        request_type=request_type,
        dish=dish,
        start_date=start_date,
        end_date=end_date,
        search=search,
    )


@router.put("/requests/status")
def save_customer_request_status(
    payload: RequestStatusIn,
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
    row = upsert_request_state(
        db=db,
        restaurant_id=restaurant.id,
        request_key=payload.request_key,
        status_val=payload.status,
        owner_note=payload.owner_note,
        action_date=payload.action_date,
    )
    return {
        "id": row.id,
        "restaurant_id": row.restaurant_id,
        "request_key": row.request_key,
        "status": row.status,
        "owner_note": row.owner_note or "",
        "action_date": row.action_date.isoformat() if row.action_date else None,
    }


@router.get("/ideas")
def get_my_dish_ideas(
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
    ideas = list_dish_ideas(db, restaurant.id)
    return [
        {
            "id": i.id,
            "restaurant_id": i.restaurant_id,
            "request_key": i.request_key,
            "title": i.title,
            "request_type": i.request_type,
            "dish_name": i.dish_name,
            "direction": i.direction,
            "notes": i.notes or "",
            "support_count": i.support_count,
            "created_at": i.created_at.isoformat(),
        }
        for i in ideas
    ]


@router.post("/ideas", status_code=status.HTTP_201_CREATED)
def create_my_dish_idea(
    payload: DishIdeaIn,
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
    idea = add_dish_idea(
        db=db,
        restaurant_id=restaurant.id,
        title=payload.title,
        request_type=payload.request_type,
        request_key=payload.request_key,
        dish_name=payload.dish_name,
        direction=payload.direction,
        notes=payload.notes,
        support_count=payload.support_count,
    )
    return {
        "id": idea.id,
        "restaurant_id": idea.restaurant_id,
        "request_key": idea.request_key,
        "title": idea.title,
        "request_type": idea.request_type,
        "dish_name": idea.dish_name,
        "direction": idea.direction,
        "notes": idea.notes or "",
        "support_count": idea.support_count,
        "created_at": idea.created_at.isoformat(),
    }


@router.delete("/ideas/{idea_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_my_dish_idea(
    idea_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    del current_user
    if not delete_dish_idea(db, idea_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Idea not found.",
        )
