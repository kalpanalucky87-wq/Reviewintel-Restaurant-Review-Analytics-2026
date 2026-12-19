from datetime import date, timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import BusinessReport
from app.schemas.report import (
    CustomerFeedbackIn,
    CustomerFeedbackOut,
    ReportDetailOut,
    ReportGenerateIn,
    ReportHistoryItemOut,
    ReportScheduleOut,
    ReportScheduleUpdateIn,
)
from app.services.report_excel import build_report_excel_bytes
from app.services.report_pdf import build_report_pdf_bytes
from app.services.report_scheduler import (
    ensure_restaurant_schedules,
    run_due_schedules,
    update_restaurant_schedule,
)
from app.services.report_service import (
    enrich_report_with_live_feedback,
    generate_and_save_report,
    query_feedback_in_range,
    query_reviews_in_range,
    resolve_zomato_restaurant,
    submit_customer_feedback,
)

router = APIRouter(prefix="/api/reports", tags=["Business Reports"])


@router.post("/generate", response_model=ReportDetailOut, status_code=status.HTTP_201_CREATED)
def generate_report(
    payload: ReportGenerateIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReportDetailOut:
    """Generate a daily, weekly, monthly, or custom date-range business report from real PostgreSQL data."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    try:
        report_data = generate_and_save_report(
            db=db,
            restaurant=restaurant,
            report_type=payload.report_type,
            start_date=payload.start_date,
            end_date=payload.end_date,
            anchor_date=payload.anchor_date,
            is_scheduled=False,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    return ReportDetailOut(**report_data)


@router.get("/history", response_model=List[ReportHistoryItemOut])
def list_report_history(
    restaurant_id: Optional[int] = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ReportHistoryItemOut]:
    """Return saved reports ordered newest first."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    rows = db.scalars(
        select(BusinessReport)
        .where(BusinessReport.restaurant_id == restaurant.id)
        .order_by(BusinessReport.id.desc())
        .limit(limit)
    ).all()
    return [ReportHistoryItemOut.model_validate(r, from_attributes=True) for r in rows]


@router.get("/feedback", response_model=List[CustomerFeedbackOut])
def list_customer_feedback(
    restaurant_id: Optional[int] = Query(default=None),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[CustomerFeedbackOut]:
    """Return latest submitted customer feedback entries from PostgreSQL."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    s_date = start_date or (date.today() - timedelta(days=365))
    e_date = end_date or date.today()
    if s_date > e_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="start_date cannot be after end_date.",
        )
    rows = query_feedback_in_range(db, restaurant.id, s_date, e_date)
    return [CustomerFeedbackOut(**row) for row in rows]


@router.post("/feedback", response_model=CustomerFeedbackOut, status_code=status.HTTP_201_CREATED)
def create_customer_feedback(
    payload: CustomerFeedbackIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerFeedbackOut:
    """Validate and save customer feedback, syncing immediately with the existing reviews table."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    try:
        fb = submit_customer_feedback(
            db=db,
            restaurant=restaurant,
            rating=payload.rating,
            comment_text=payload.comment_text,
            customer_name=payload.customer_name,
            category=payload.category,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return CustomerFeedbackOut(**fb)


@router.get("/schedules", response_model=List[ReportScheduleOut])
def get_report_schedules(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ReportScheduleOut]:
    """Get automatic daily, weekly, and monthly report generation schedules."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    rows = ensure_restaurant_schedules(db, restaurant.id)
    return [ReportScheduleOut.model_validate(r, from_attributes=True) for r in rows]


@router.put("/schedules", response_model=ReportScheduleOut)
def toggle_report_schedule(
    payload: ReportScheduleUpdateIn,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReportScheduleOut:
    """Enable or disable automatic report generation for daily, weekly, or monthly reports."""
    del current_user
    restaurant = resolve_zomato_restaurant(db, payload.restaurant_id)
    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    updated = update_restaurant_schedule(
        db=db,
        restaurant_id=restaurant.id,
        frequency=payload.frequency,
        enabled=payload.enabled,
    )
    return ReportScheduleOut.model_validate(updated, from_attributes=True)


@router.post("/schedules/run-due")
def trigger_due_schedules(
    restaurant_id: Optional[int] = Query(default=None),
    force: bool = Query(default=False),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Run enabled scheduled reports that are due (or run enabled schedules immediately with force=true)."""
    del current_user
    created_ids = run_due_schedules(db, restaurant_id=restaurant_id, force=force)
    return {"generated_report_ids": created_ids, "count": len(created_ids)}


@router.get("/{report_id}", response_model=ReportDetailOut)
def get_report_detail(
    report_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReportDetailOut:
    """Load a saved report from Report History with fresh Customer Feedback data."""
    del current_user
    record = db.scalar(select(BusinessReport).where(BusinessReport.id == report_id))
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Saved report not found.",
        )
    return ReportDetailOut(**enrich_report_with_live_feedback(db, record))


@router.get("/{report_id}/export/pdf")
def export_report_pdf(
    report_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Export a saved report as a formatted PDF with charts, tables, and feedback highlights."""
    del current_user
    record = db.scalar(select(BusinessReport).where(BusinessReport.id == report_id))
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Saved report not found.",
        )
    report_data = enrich_report_with_live_feedback(db, record)
    pdf_bytes = build_report_pdf_bytes(report_data)
    filename = f"reviewintel-{record.report_type}-report-{record.id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{report_id}/export/excel")
def export_report_excel(
    report_id: int,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Export a saved report as a multi-sheet Excel (.xlsx) workbook using live DB data."""
    del current_user
    record = db.scalar(select(BusinessReport).where(BusinessReport.id == report_id))
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Saved report not found.",
        )
    report_data = enrich_report_with_live_feedback(db, record)
    feedback_items = report_data.get("feedback_items") or []
    raw_reviews = query_reviews_in_range(
        db, record.restaurant_id, record.start_date, record.end_date
    )
    xlsx_bytes = build_report_excel_bytes(
        report=report_data,
        feedback_items=feedback_items,
        raw_reviews=raw_reviews,
    )
    filename = f"reviewintel-{record.report_type}-report-{record.id}.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
