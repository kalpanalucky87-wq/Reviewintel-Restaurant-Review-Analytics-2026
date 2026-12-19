"""Structured Excel (.xlsx) workbook exporter with 5 dedicated sheets."""

import io
from typing import Any, Dict, List

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

from app.models import Review
from app.services.agentic_ai import clean_display_text

HEADER_FILL = PatternFill(start_color="EA580C", end_color="EA580C", fill_type="solid")
HEADER_FONT = Font(color="FFFFFF", bold=True, size=10)


def _style_header(ws) -> None:
    for cell in ws[1]:
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT


def _autosize_columns(ws, max_width: int = 55) -> None:
    for col in ws.columns:
        max_len = 0
        col_letter = col[0].column_letter
        for cell in col:
            val_str = str(cell.value or "")
            max_len = max(max_len, len(val_str))
        ws.column_dimensions[col_letter].width = min(max_width, max(12, max_len + 3))


def build_report_excel_bytes(
    report: Dict[str, Any],
    feedback_items: List[Dict[str, Any]],
    raw_reviews: List[Review],
) -> bytes:
    """Create Excel workbook with Summary, Sentiment, Aspects, Customer Feedback, and Raw Reviews sheets."""
    wb = Workbook()

    # 1. Summary Sheet
    ws_sum = wb.active
    ws_sum.title = "Summary"
    ws_sum.append(["Metric", "Current Period", "Previous Period", "Change"])
    _style_header(ws_sum)
    comp = report.get("comparison") or {}
    ws_sum.append(["Restaurant", report.get("restaurant_name", ""), "", ""])
    ws_sum.append(["Report Type", str(report.get("report_type", "")).capitalize(), "", ""])
    ws_sum.append(["Date Range", f"{report.get('start_date')} to {report.get('end_date')}", "", ""])
    ws_sum.append(["Total Reviews", report.get("total_reviews", 0), comp.get("prev_total_reviews", 0), comp.get("delta_reviews", 0)])
    ws_sum.append(["Average Rating", report.get("avg_rating", 0.0), comp.get("prev_avg_rating", 0.0), comp.get("delta_rating", 0.0)])
    ws_sum.append(["Positive %", report.get("positive_pct", 0), comp.get("prev_positive_pct", 0), comp.get("delta_positive_pct", 0)])
    ws_sum.append(["Food Quality Score", report.get("food_quality_score", 0.0), "", ""])
    ws_sum.append(["Service Performance Score", report.get("service_score", 0.0), "", ""])
    ws_sum.append(["Customer Satisfaction Index", f"{report.get('customer_satisfaction_score', 0)}/100 ({report.get('satisfaction_label', '')})", "", ""])
    ws_sum.append(["", "", "", ""])
    ws_sum.append(["AI Recommendations", "", "", ""])
    for rec in report.get("recommendations") or ["No recommendations available for empty range."]:
        ws_sum.append([rec, "", "", ""])
    _autosize_columns(ws_sum)

    # 2. Sentiment Sheet
    ws_sent = wb.create_sheet(title="Sentiment")
    ws_sent.append(["Sentiment / Bucket", "Count", "Share (%)"])
    _style_header(ws_sent)
    ws_sent.append(["Positive", report.get("positive_count", 0), report.get("positive_pct", 0)])
    ws_sent.append(["Neutral", report.get("neutral_count", 0), report.get("neutral_pct", 0)])
    ws_sent.append(["Negative", report.get("negative_count", 0), report.get("negative_pct", 0)])
    ws_sent.append(["", "", ""])
    ws_sent.append(["Rating Bucket", "Count", "Share (%)"])
    for bucket in report.get("rating_distribution") or []:
        ws_sent.append([bucket["star"], bucket["count"], bucket["pct"]])
    _autosize_columns(ws_sent)

    # 3. Aspects Sheet
    ws_asp = wb.create_sheet(title="Aspects")
    ws_asp.append(["Aspect", "Mentions", "Avg Rating", "Positive %", "Neutral %", "Negative %"])
    _style_header(ws_asp)
    for asp in report.get("aspect_scores") or []:
        ws_asp.append(
            [
                asp["name"],
                asp["total"],
                asp["avg_rating"],
                asp["positive_pct"],
                asp["neutral_pct"],
                asp["negative_pct"],
            ]
        )
    _autosize_columns(ws_asp)

    # 4. Customer Feedback Sheet (required columns)
    ws_fb = wb.create_sheet(title="Customer Feedback")
    ws_fb.append(["Date and Time", "Customer Name", "Rating", "Comment Text", "Sentiment", "Category"])
    _style_header(ws_fb)
    for fb in feedback_items:
        dt_str = str(fb.get("submitted_at", ""))[:19].replace("T", " ")
        ws_fb.append(
            [
                dt_str,
                fb.get("customer_name") or "Anonymous",
                fb.get("rating", 0.0),
                fb.get("comment_text", ""),
                fb.get("sentiment", ""),
                fb.get("category", "Food Quality"),
            ]
        )
    _autosize_columns(ws_fb)

    # 5. Raw Reviews Sheet
    ws_raw = wb.create_sheet(title="Raw Reviews")
    ws_raw.append(["Review Code", "Review Date", "Rating", "Sentiment", "Aspects", "Quality Status", "Review Text"])
    _style_header(ws_raw)
    for r in raw_reviews:
        rating_val = float(r.rating_detail.overall_rating) if r.rating_detail else 3.0
        ws_raw.append(
            [
                r.review_code,
                r.review_date.isoformat() if r.review_date else "",
                rating_val,
                r.sentiment,
                ", ".join(r.aspects or []),
                r.quality_status,
                clean_display_text(r.review_text),
            ]
        )
    _autosize_columns(ws_raw, max_width=70)

    # 6. Top Customer Requests Sheet
    top_reqs = report.get("top_customer_requests") or []
    if top_reqs:
        ws_req = wb.create_sheet(title="Customer Requests")
        ws_req.append(["Request", "Type", "Dish", "Customers Asking", "Priority", "Status"])
        _style_header(ws_req)
        for req in top_reqs:
            ws_req.append(
                [
                    req.get("title", ""),
                    req.get("request_type", ""),
                    req.get("dish_name", "") or "General",
                    req.get("customer_count", 0),
                    req.get("priority", ""),
                    req.get("status", "New"),
                ]
            )
        _autosize_columns(ws_req)

    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return out.getvalue()
