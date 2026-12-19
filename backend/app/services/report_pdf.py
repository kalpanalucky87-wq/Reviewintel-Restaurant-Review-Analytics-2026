"""PDF generator with matplotlib charts and styled ReportLab tables."""

import io
from typing import Any, Dict, List
from xml.sax.saxutils import escape

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)


def _chart_rating_trend(trend: List[Dict[str, Any]]) -> io.BytesIO:
    buf = io.BytesIO()
    fig, ax = plt.subplots(figsize=(6.4, 2.3), dpi=150)
    labels = [pt["label"] for pt in trend]
    ratings = [pt["avg_rating"] for pt in trend]
    ax.plot(range(len(labels)), ratings, marker="o", color="#ea580c", linewidth=2)
    ax.fill_between(range(len(labels)), ratings, 0, color="#fed7aa", alpha=0.35)
    ax.set_ylim(0, 5.4)
    ax.set_title("Average Rating Trend", fontsize=10, fontweight="bold", color="#1c1917")
    ax.set_ylabel("Rating (1-5)", fontsize=8)
    step = max(1, len(labels) // 8)
    ticks = list(range(0, len(labels), step))
    ax.set_xticks(ticks)
    ax.set_xticklabels([labels[i] for i in ticks], rotation=20, ha="right", fontsize=7)
    ax.grid(axis="y", linestyle="--", alpha=0.4)
    fig.tight_layout()
    fig.savefig(buf, format="png")
    plt.close(fig)
    buf.seek(0)
    return buf


def _chart_sentiment_and_aspects(
    report: Dict[str, Any]
) -> io.BytesIO:
    buf = io.BytesIO()
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(6.8, 2.5), dpi=150)

    # Sentiment bar chart
    sent_labels = ["Positive", "Neutral", "Negative"]
    sent_vals = [
        report.get("positive_count", 0),
        report.get("neutral_count", 0),
        report.get("negative_count", 0),
    ]
    sent_colors = ["#16a34a", "#d97706", "#dc2626"]
    ax1.bar(sent_labels, sent_vals, color=sent_colors, width=0.55)
    ax1.set_title("Sentiment Distribution", fontsize=9.5, fontweight="bold", color="#1c1917")
    ax1.set_ylabel("Reviews", fontsize=8)
    ax1.tick_params(axis="both", labelsize=8)
    ax1.grid(axis="y", linestyle="--", alpha=0.35)

    # Aspect positive % horizontal bar chart
    aspects = (report.get("aspect_scores") or [])[:6]
    if aspects:
        names = [a["name"] for a in reversed(aspects)]
        pos_pcts = [a["positive_pct"] for a in reversed(aspects)]
        ax2.barh(names, pos_pcts, color="#ea580c", height=0.55)
        ax2.set_xlim(0, 105)
        ax2.set_title("Aspect Positive Share (%)", fontsize=9.5, fontweight="bold", color="#1c1917")
        ax2.tick_params(axis="both", labelsize=7.5)
        ax2.grid(axis="x", linestyle="--", alpha=0.35)
    else:
        ax2.text(0.5, 0.5, "No aspect data", ha="center", va="center", fontsize=9)
        ax2.set_axis_off()

    fig.tight_layout()
    fig.savefig(buf, format="png")
    plt.close(fig)
    buf.seek(0)
    return buf


def _styled_table(rows: List[List[Any]], col_widths=None) -> Table:
    tbl = Table(rows, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#ea580c")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 9),
                ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
                ("FONTSIZE", (0, 1), (-1, -1), 8.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#fffbeb")]),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#fed7aa")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    return tbl


def build_report_pdf_bytes(report: Dict[str, Any]) -> bytes:
    """Render a complete multi-section PDF business report with charts, tables, and feedback."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36,
        title=report.get("title", "ReviewIntel Business Report"),
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontSize=17,
        textColor=colors.HexColor("#7c2d12"),
        spaceAfter=4,
    )
    h2_style = ParagraphStyle(
        "SectionTitle",
        parent=styles["Heading2"],
        fontSize=12,
        textColor=colors.HexColor("#9a3412"),
        spaceBefore=10,
        spaceAfter=6,
    )
    body_style = ParagraphStyle(
        "ReportBody",
        parent=styles["BodyText"],
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#292524"),
    )

    story: List[Any] = []
    story.append(Paragraph(escape(str(report.get("title", "Business Report"))), title_style))
    story.append(
        Paragraph(
            escape(
                f"Restaurant: {report.get('restaurant_name', '')} | "
                f"Type: {str(report.get('report_type', '')).capitalize()} | "
                f"Date Range: {report.get('start_date')} to {report.get('end_date')}"
            ),
            body_style,
        )
    )
    story.append(Spacer(1, 10))

    if not report.get("has_data"):
        story.append(
            Paragraph(
                escape(report.get("message") or "No data available for the selected date range."),
                body_style,
            )
        )
        doc.build(story)
        return buf.getvalue()

    comp = report.get("comparison") or {}
    story.append(Paragraph("Executive Summary & Period Comparison", h2_style))
    summary_rows = [
        ["Metric", "Current Period", "Previous Period", "Change"],
        [
            "Total Reviews",
            str(report.get("total_reviews", 0)),
            str(comp.get("prev_total_reviews", 0)),
            f"{comp.get('delta_reviews', 0):+d}",
        ],
        [
            "Average Rating",
            f"{report.get('avg_rating', 0):.1f} / 5.0",
            f"{comp.get('prev_avg_rating', 0):.1f} / 5.0",
            f"{comp.get('delta_rating', 0):+.2f}",
        ],
        [
            "Positive Sentiment",
            f"{report.get('positive_pct', 0)}% ({report.get('positive_count', 0)})",
            f"{comp.get('prev_positive_pct', 0)}%",
            f"{comp.get('delta_positive_pct', 0):+d} pts",
        ],
        [
            "Food Quality Score",
            f"{report.get('food_quality_score', 0):.2f} / 5.0 ({report.get('food_quality_pct', 0)}% pos)",
            "—",
            "—",
        ],
        [
            "Service Score",
            f"{report.get('service_score', 0):.2f} / 5.0 ({report.get('service_pct', 0)}% pos)",
            "—",
            "—",
        ],
        [
            "Customer Satisfaction",
            f"{report.get('customer_satisfaction_score', 0)}/100 ({report.get('satisfaction_label', '')})",
            "—",
            "—",
        ],
    ]
    story.append(_styled_table(summary_rows, col_widths=[1.8 * inch, 1.9 * inch, 1.4 * inch, 1.1 * inch]))
    story.append(Spacer(1, 10))

    # Visual Charts
    story.append(Paragraph("Performance Charts", h2_style))
    trend = report.get("rating_trend") or []
    if trend:
        trend_buf = _chart_rating_trend(trend)
        story.append(Image(trend_buf, width=6.4 * inch, height=2.3 * inch))
        story.append(Spacer(1, 6))
    combo_buf = _chart_sentiment_and_aspects(report)
    story.append(Image(combo_buf, width=6.6 * inch, height=2.45 * inch))
    story.append(Spacer(1, 8))

    # Aspect table
    aspect_rows_data = report.get("aspect_scores") or []
    if aspect_rows_data:
        story.append(Paragraph("Aspect Scores & Sentiment Breakdown", h2_style))
        aspect_table = [["Aspect", "Mentions", "Avg Rating", "Positive %", "Neutral %", "Negative %"]]
        for asp in aspect_rows_data:
            aspect_table.append(
                [
                    asp["name"],
                    str(asp["total"]),
                    f"{asp['avg_rating']:.2f}",
                    f"{asp['positive_pct']}%",
                    f"{asp['neutral_pct']}%",
                    f"{asp['negative_pct']}%",
                ]
            )
        story.append(
            _styled_table(aspect_table, col_widths=[1.7 * inch, 0.8 * inch, 0.9 * inch, 0.9 * inch, 0.9 * inch, 1.0 * inch])
        )
        story.append(Spacer(1, 8))

    # Appreciated & Complaints summary
    app_names = ", ".join(f"{a['name']} ({a['pct']}%)" for a in (report.get("appreciated_aspects") or [])) or "None"
    cmp_names = ", ".join(f"{c['name']} ({c['pct']}%)" for c in (report.get("complained_aspects") or [])) or "None"
    story.append(Paragraph(f"<b>Most Appreciated Aspects:</b> {escape(app_names)}", body_style))
    story.append(Paragraph(f"<b>Most Common Complaints:</b> {escape(cmp_names)}", body_style))
    story.append(Spacer(1, 8))

    # Customer Feedback section
    story.append(Paragraph("Customer Feedback Summary", h2_style))
    fb_items = report.get("feedback_items") or []
    story.append(
        Paragraph(
            f"Submitted Feedback Entries in Range: <b>{report.get('feedback_count', 0)}</b> | "
            f"Average Feedback Rating: <b>{report.get('feedback_avg_rating', 0):.2f} / 5.0</b>",
            body_style,
        )
    )
    story.append(Spacer(1, 4))
    if fb_items:
        fb_rows = [["Date & Time", "Customer", "Rating", "Category", "Comment"]]
        for item in fb_items[:12]:
            dt_str = str(item.get("submitted_at", ""))[:19].replace("T", " ")
            fb_rows.append(
                [
                    dt_str,
                    item.get("customer_name") or "Anonymous",
                    f"{float(item.get('rating', 0)):.1f}",
                    item.get("category") or "General",
                    Paragraph(escape(str(item.get("comment_text", ""))[:220]), body_style),
                ]
            )
        story.append(
            _styled_table(fb_rows, col_widths=[1.2 * inch, 1.0 * inch, 0.6 * inch, 1.0 * inch, 2.4 * inch])
        )
    else:
        story.append(Paragraph("No direct customer feedback submissions recorded in this date range.", body_style))
    story.append(Spacer(1, 8))

    # AI Recommendations
    recs = report.get("recommendations") or []
    story.append(Paragraph("AI-Generated Improvement Recommendations", h2_style))
    if recs:
        for idx, rec in enumerate(recs, start=1):
            story.append(Paragraph(f"{idx}. {escape(rec)}", body_style))
            story.append(Spacer(1, 3))
    else:
        story.append(Paragraph("No specific recommendations generated for this window.", body_style))

    top_reqs = report.get("top_customer_requests") or []
    if top_reqs:
        story.append(Spacer(1, 8))
        story.append(Paragraph("Top Customer Requests", h2_style))
        req_rows = [["Request", "Type", "Dish", "Count", "Priority"]]
        for req in top_reqs[:8]:
            req_rows.append(
                [
                    Paragraph(escape(str(req.get("title", ""))[:120]), body_style),
                    str(req.get("request_type", "")),
                    str(req.get("dish_name") or "General"),
                    str(req.get("customer_count", 0)),
                    str(req.get("priority", "")),
                ]
            )
        story.append(
            _styled_table(req_rows, col_widths=[2.3 * inch, 1.3 * inch, 1.1 * inch, 0.7 * inch, 0.8 * inch])
        )

    doc.build(story)
    return buf.getvalue()
