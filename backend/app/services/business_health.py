"""Business Health Advisor: Failure Risks, Assumptions, Outsider View, Suggestions, Executor & Q&A."""

from datetime import date, datetime, timedelta, timezone
import re
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models import (
    BusinessActionTask,
    BusinessAssumptionState,
    BusinessChecklistItem,
    Restaurant,
    RestaurantOffer,
    Review,
    ReviewReply,
)
from app.services.review_metrics import scoped_review_filters

OUTSIDER_DISCLAIMER = (
    "AI-generated outside perspective based on competitor review data. "
    "This is not a review written by a real owner."
)

WEEKLY_CHECKLIST_DEFAULTS = [
    ("daily_cleaning", "Daily cleaning & washroom check"),
    ("service_speed", "Service-speed & wait-time check during rush hours"),
    ("reply_reviews", "Respond to all new negative & positive reviews"),
]

RISK_AREA_DEFS = [
    {
        "key": "hygiene_cleanliness",
        "name": "Hygiene & Cleanliness",
        "aspects": ("Cleanliness",),
        "keywords": re.compile(r"\b(clean|cleanliness|dirty|filthy|hygien|unhygienic|toilet|washroom|restroom|cockroach|flies|stains?|sticky|smell)\b", re.I),
        "feature_link": "ambience",
        "effort": "Low",
        "impact": "High",
        "suggestion": "Run a 30-minute table, floor, and washroom cleanliness check during peak hours and reply to affected guests.",
    },
    {
        "key": "food_quality_taste",
        "name": "Food Quality & Taste",
        "aspects": ("Food Quality", "Taste"),
        "keywords": re.compile(r"\b(taste|tasty|bland|stale|oily|spicy|sweet|salty|cold|raw|burnt|undercooked|overcooked|quality|fresh)\b", re.I),
        "feature_link": "menu",
        "effort": "Medium",
        "impact": "High",
        "suggestion": "Review kitchen prep consistency for the top complained dishes and test recipe adjustments.",
    },
    {
        "key": "slow_service",
        "name": "Slow or Poor Service",
        "aspects": ("Waiting Time", "Delivery"),
        "keywords": re.compile(r"\b(slow|wait|waiting|delay|delayed|late|took forever|hours|slow service)\b", re.I),
        "feature_link": "explorer",
        "effort": "Medium",
        "impact": "High",
        "suggestion": "Audit order-to-table handoff times during peak evening/weekend slots.",
    },
    {
        "key": "staff_behaviour",
        "name": "Staff Behaviour",
        "aspects": ("Staff Behaviour",),
        "keywords": re.compile(r"\b(rude|arrogant|unfriendly|staff|waiter|server|manager|behaviour|behavior|attitude|ignored)\b", re.I),
        "feature_link": "explorer",
        "effort": "Low",
        "impact": "High",
        "suggestion": "Coach front-of-house staff on polite greeting and calm complaint handling.",
    },
    {
        "key": "pricing_value",
        "name": "Pricing & Value",
        "aspects": ("Price",),
        "keywords": re.compile(r"\b(price|expensive|overpriced|costly|value|money|portion|quantity|small portion)\b", re.I),
        "feature_link": "offers",
        "effort": "Low",
        "impact": "Medium",
        "suggestion": "Introduce a value combo or lunch special to improve perceived value for money.",
    },
    {
        "key": "ambience_comfort",
        "name": "Ambience & Comfort",
        "aspects": ("Ambience",),
        "keywords": re.compile(r"\b(ambience|ambiance|noisy|loud|cramped|hot|stuffy|ac|seating|chairs|lighting|dim|dull|uncomfortable)\b", re.I),
        "feature_link": "ambience",
        "effort": "Medium",
        "impact": "Medium",
        "suggestion": "Check seating comfort, AC cooling, and music volume during busy hours.",
    },
]


def _get_competitor_comparison(db: Session, target: Restaurant) -> Dict[str, Any]:
    area_prefix = (target.region or "").split(",")[0].strip()
    peer_candidates = []
    if area_prefix:
        peer_candidates = (
            db.scalars(
                select(Restaurant)
                .join(Review, Review.restaurant_id == Restaurant.id)
                .where(
                    Restaurant.slug.like("zomato-%"),
                    Restaurant.id != target.id,
                    Restaurant.region.ilike(f"{area_prefix}%"),
                )
                .group_by(Restaurant.id)
                .order_by(func.count(Review.id).desc())
                .limit(5)
            )
            .all()
        )

    if not peer_candidates:
        return {
            "has_competitor_data": False,
            "disclaimer": OUTSIDER_DISCLAIMER,
            "peers": [],
            "target_stats": None,
            "peer_avg": None,
            "what_competitors_do_better": [],
            "what_you_do_better": [],
            "similar_areas": [],
            "summary": "No nearby competitor data is available for this restaurant's region yet.",
        }

    all_rests = [target] + list(peer_candidates)
    rest_ids = [r.id for r in all_rests]
    revs = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail))
            .where(
                Review.restaurant_id.in_(rest_ids),
                Review.quality_status != "Excluded Duplicate",
            )
        )
        .unique()
        .all()
    )
    by_rest: Dict[int, List[Review]] = {rid: [] for rid in rest_ids}
    for rv in revs:
        by_rest.setdefault(rv.restaurant_id, []).append(rv)

    def _score_rest(rest: Restaurant) -> Dict[str, Any]:
        rows = by_rest.get(rest.id, [])
        tot = len(rows)
        avg_r = (
            round(sum(r.rating_detail.overall_rating if r.rating_detail else 3.0 for r in rows) / tot, 2)
            if tot
            else 0.0
        )
        pos_pct = round((sum(1 for r in rows if r.sentiment == "Positive") / tot) * 100) if tot else 0

        def _asp_pct(targets: Tuple[str, ...]) -> Optional[int]:
            m = [r for r in rows if any(a in (r.aspects or []) for a in targets)]
            if not m:
                return None
            return round((sum(1 for r in m if r.sentiment == "Positive") / len(m)) * 100)

        return {
            "restaurant_id": rest.id,
            "name": rest.short_name or rest.name,
            "region": rest.region,
            "review_count": tot,
            "avg_rating": avg_r,
            "positive_pct": pos_pct,
            "food_pct": _asp_pct(("Food Quality", "Taste")),
            "service_pct": _asp_pct(("Staff Behaviour", "Waiting Time")),
            "cleanliness_pct": _asp_pct(("Cleanliness",)),
            "price_pct": _asp_pct(("Price",)),
        }

    target_stats = _score_rest(target)
    peers = [_score_rest(p) for p in peer_candidates if by_rest.get(p.id)]
    if not peers:
        return {
            "has_competitor_data": False,
            "disclaimer": OUTSIDER_DISCLAIMER,
            "peers": [],
            "target_stats": target_stats,
            "peer_avg": None,
            "what_competitors_do_better": [],
            "what_you_do_better": [],
            "similar_areas": [],
            "summary": "No nearby competitor reviews are available for comparison yet.",
        }

    def _avg_metric(key: str) -> Optional[float]:
        vals = [p[key] for p in peers if p[key] is not None]
        if not vals:
            return None
        return round(sum(vals) / len(vals), 2)

    peer_avg = {
        "avg_rating": _avg_metric("avg_rating") or 0.0,
        "positive_pct": round(_avg_metric("positive_pct") or 0),
        "food_pct": _avg_metric("food_pct"),
        "service_pct": _avg_metric("service_pct"),
        "cleanliness_pct": _avg_metric("cleanliness_pct"),
        "price_pct": _avg_metric("price_pct"),
    }

    comp_leads: List[Dict[str, Any]] = []
    you_better: List[str] = []
    similar: List[str] = []

    metrics_to_compare = [
        ("avg_rating", "Overall Rating", "★"),
        ("positive_pct", "Positive Sentiment", "%"),
        ("food_pct", "Food & Taste Positive", "%"),
        ("service_pct", "Service Positive", "%"),
        ("cleanliness_pct", "Cleanliness Positive", "%"),
        ("price_pct", "Price / Value Positive", "%"),
    ]
    for key, label, unit in metrics_to_compare:
        t_val = target_stats.get(key)
        p_val = peer_avg.get(key)
        if t_val is not None and p_val is not None:
            diff = t_val - p_val
            threshold = 0.2 if key == "avg_rating" else 5
            if diff >= threshold:
                you_better.append(f"{label}: You {t_val}{unit} vs nearby peers {p_val}{unit}")
            elif abs(diff) < threshold:
                similar.append(f"{label}: Similar ({t_val}{unit} vs {p_val}{unit})")

        if t_val is None:
            continue
        # Per-competitor comparison: show any area where any individual peer scores higher
        for peer in peers:
            pv = peer.get(key)
            if pv is None:
                continue
            if pv > t_val:
                gap = pv - t_val
                comp_leads.append(
                    {
                        "area": label,
                        "competitor_name": peer["name"],
                        "competitor_score": f"{pv}{unit}",
                        "competitor_reviews": peer["review_count"],
                        "your_score": f"{t_val}{unit}",
                        "your_reviews": target_stats["review_count"],
                        "gap": gap,
                        "text": f"{label}: {peer['name']} scores {pv}{unit} ({peer['review_count']} reviews) vs your {t_val}{unit} ({target_stats['review_count']} reviews)",
                    }
                )

    comp_leads.sort(key=lambda c: (-float(c["gap"]), c["area"], c["competitor_name"]))
    comp_better = [c["text"] for c in comp_leads]

    # If no competitor scores higher, show "Where you can still improve" from lowest real scores
    IMPROVE_SUGGESTIONS = {
        "food_pct": ("Food & Taste", "Review seasoning and prep consistency on your most criticized dishes."),
        "service_pct": ("Service", "Speed up order handoff and greet guests promptly during rush hours."),
        "cleanliness_pct": ("Cleanliness", "Add a 30-minute table, floor, and washroom cleanliness check."),
        "price_pct": ("Price / Value", "Offer a value combo or clarify portion sizes on the menu."),
        "positive_pct": ("Overall Sentiment", "Reply to recent negative reviews with an apology and a clear fix."),
    }
    where_you_can_improve: List[Dict[str, Any]] = []
    if not comp_leads:
        scored_areas = [
            (key, target_stats.get(key))
            for key in ("food_pct", "service_pct", "cleanliness_pct", "price_pct", "positive_pct")
            if target_stats.get(key) is not None
        ]
        scored_areas.sort(key=lambda x: x[1])
        for key, val in scored_areas[:3]:
            area_label, sug_text = IMPROVE_SUGGESTIONS[key]
            where_you_can_improve.append(
                {
                    "area": area_label,
                    "your_score": f"{val}%",
                    "your_reviews": target_stats["review_count"],
                    "suggestion": sug_text,
                }
            )

    summary = (
        f"Compared against {len(peers)} nearby restaurants in {area_prefix}: "
        f"your average rating is {target_stats['avg_rating']}★ vs peer average {peer_avg['avg_rating']}★."
    )
    return {
        "has_competitor_data": True,
        "disclaimer": OUTSIDER_DISCLAIMER,
        "peers": peers,
        "target_stats": target_stats,
        "peer_avg": peer_avg,
        "competitor_leads": comp_leads,
        "what_competitors_do_better": comp_better,
        "where_you_can_improve": where_you_can_improve,
        "what_you_do_better": you_better,
        "similar_areas": similar,
        "summary": summary,
    }


def _compute_before_after_for_risk(
    reviews: List[Review],
    risk_key: Optional[str],
    ref_date: date,
) -> Dict[str, Any]:
    r_def = next((d for d in RISK_AREA_DEFS if d["key"] == risk_key), None)
    win_start = ref_date - timedelta(days=30)
    win_end = ref_date + timedelta(days=30)
    before_neg = 0
    after_neg = 0
    after_total = 0

    for r in reviews:
        rd = getattr(r, "review_date", None)
        if not rd:
            continue
        if r_def:
            aspects = r.aspects or []
            matches_topic = any(a in aspects for a in r_def["aspects"]) or bool(
                r_def["keywords"].search(r.review_text or "")
            )
            if not matches_topic:
                continue
        is_neg = r.sentiment == "Negative" or (r.rating_detail is not None and r.rating_detail.overall_rating <= 2.5)
        if win_start <= rd < ref_date:
            if is_neg:
                before_neg += 1
        elif ref_date <= rd <= win_end:
            after_total += 1
            if is_neg:
                after_neg += 1

    label = r_def["name"] if r_def else "All complaints"
    if after_total == 0:
        msg = f"Not enough new reviews yet after {ref_date.isoformat()} ({before_neg} complaints in the 30 days before)."
    else:
        msg = f"{label} complaints: {before_neg} in the 30 days before, {after_neg} in the 30 days after."
    return {
        "before_complaints": before_neg,
        "after_complaints": after_neg,
        "after_total_reviews": after_total,
        "summary": msg,
    }


def get_business_health_report(
    db: Session,
    restaurant: Restaurant,
) -> Dict[str, Any]:
    """Compute Failure Risks, Health Score, Assumptions, Outsider View, Suggestions & Tasks."""
    reviews = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail))
            .where(*scoped_review_filters(restaurant.id))
            .order_by(Review.id.desc())
        )
        .unique()
        .all()
    )
    replied_ids = set(
        db.scalars(select(ReviewReply.review_id).where(ReviewReply.restaurant_id == restaurant.id)).all()
    )
    total_reviews = len(reviews)
    avg_rating = (
        round(sum(r.rating_detail.overall_rating if r.rating_detail else 3.0 for r in reviews) / total_reviews, 2)
        if total_reviews
        else 0.0
    )
    neg_reviews = [
        r
        for r in reviews
        if r.sentiment == "Negative" or (r.rating_detail is not None and r.rating_detail.overall_rating <= 2.5)
    ]
    neg_pct = round((len(neg_reviews) / total_reviews) * 100) if total_reviews else 0
    unanswered_neg = [r for r in neg_reviews if r.id not in replied_ids]

    dated = [getattr(r, "review_date", None) for r in reviews if getattr(r, "review_date", None)]
    mid_date = (min(dated) + (max(dated) - min(dated)) / 2) if dated and min(dated) < max(dated) else None
    latest_date = max(dated) if dated else date.today()
    recent_cutoff = latest_date - timedelta(days=60)

    # Persisted assumption verdicts
    assump_rows = db.scalars(
        select(BusinessAssumptionState).where(BusinessAssumptionState.restaurant_id == restaurant.id)
    ).all()
    assump_by_key = {a.assumption_key: a for a in assump_rows}

    risks: List[Dict[str, Any]] = []
    data_gaps: List[Dict[str, str]] = [
        {
            "gap": "No POS or daily sales volume data",
            "how_to_fill": "Dish and risk popularity are estimated from review counts; connect sales totals or track weekly order counts manually.",
        }
    ]

    for r_def in RISK_AREA_DEFS:
        matched_all = [
            r
            for r in reviews
            if any(a in (r.aspects or []) for a in r_def["aspects"])
            or bool(r_def["keywords"].search(r.review_text or ""))
        ]
        matched_neg = [
            r
            for r in matched_all
            if r.sentiment == "Negative" or (r.rating_detail is not None and r.rating_detail.overall_rating <= 2.5)
        ]

        total_topic = len(matched_all)
        neg_count = len(matched_neg)
        limited_evidence = total_topic < 3

        if limited_evidence:
            risk_level = "Limited evidence"
            data_gaps.append(
                {
                    "gap": f"Few reviews mentioning {r_def['name']} ({total_topic} found)",
                    "how_to_fill": f"Ask customers about {r_def['name'].lower()} in your review replies to gather at least 3 mentions.",
                }
            )
        else:
            neg_share = neg_count / max(1, total_topic)
            if neg_count >= 4 or neg_share >= 0.45:
                risk_level = "High"
            elif neg_count >= 2 or neg_share >= 0.25:
                risk_level = "Medium"
            else:
                risk_level = "Low"

        rec_neg = sum(1 for r in matched_neg if getattr(r, "review_date", None) and r.review_date >= mid_date) if mid_date else 0
        prev_neg = sum(1 for r in matched_neg if getattr(r, "review_date", None) and r.review_date < mid_date) if mid_date else 0
        trend = "rising" if rec_neg > prev_neg else ("falling" if rec_neg < prev_neg else "steady")

        quotes = [
            {
                "review_id": r.id,
                "review_code": r.review_code,
                "quote": (r.review_text or "")[:160],
                "rating": round(float(r.rating_detail.overall_rating), 1) if r.rating_detail else 3.0,
            }
            for r in (matched_neg[:2] if matched_neg else matched_all[:2])
        ]

        risks.append(
            {
                "key": r_def["key"],
                "name": r_def["name"],
                "risk_level": risk_level,
                "limited_evidence": limited_evidence,
                "affected_count": neg_count,
                "total_topic_mentions": total_topic,
                "trend": trend,
                "quotes": quotes,
                "review_ids": [r.id for r in (matched_neg or matched_all)],
                "feature_link": r_def["feature_link"],
                "effort": r_def["effort"],
                "impact": r_def["impact"],
                "suggestion_text": r_def["suggestion"],
            }
        )

    # Unanswered negative reviews risk
    if len(neg_reviews) >= 3:
        unans_ratio = len(unanswered_neg) / max(1, len(neg_reviews))
        unans_level = "High" if len(unanswered_neg) >= 5 or unans_ratio >= 0.7 else ("Medium" if len(unanswered_neg) >= 2 else "Low")
        risks.append(
            {
                "key": "unanswered_negative",
                "name": "Unanswered Negative Reviews",
                "risk_level": unans_level,
                "limited_evidence": False,
                "affected_count": len(unanswered_neg),
                "total_topic_mentions": len(neg_reviews),
                "trend": "steady",
                "quotes": [
                    {
                        "review_id": r.id,
                        "review_code": r.review_code,
                        "quote": (r.review_text or "")[:160],
                        "rating": round(float(r.rating_detail.overall_rating), 1) if r.rating_detail else 3.0,
                    }
                    for r in unanswered_neg[:2]
                ],
                "review_ids": [r.id for r in unanswered_neg],
                "feature_link": "explorer",
                "effort": "Low",
                "impact": "High",
                "suggestion_text": "Reply publicly to unanswered negative reviews with an apology and a concrete fix.",
            }
        )

    # Outsider View / Competitor comparison
    outsider = _get_competitor_comparison(db, restaurant)
    if not outsider["has_competitor_data"]:
        data_gaps.append(
            {
                "gap": "No nearby competitor data in region",
                "how_to_fill": "Import or link peer Zomato listings in the same area to benchmark ratings.",
            }
        )
    elif outsider["what_competitors_do_better"]:
        risks.append(
            {
                "key": "competitor_gap",
                "name": "Trailing Nearby Competitors",
                "risk_level": "Medium" if len(outsider["what_competitors_do_better"]) < 3 else "High",
                "limited_evidence": False,
                "affected_count": len(outsider["what_competitors_do_better"]),
                "total_topic_mentions": total_reviews,
                "trend": "steady",
                "quotes": [],
                "review_ids": [r.id for r in neg_reviews[:10]],
                "feature_link": "competitors",
                "effort": "Medium",
                "impact": "Medium",
                "suggestion_text": f"Focus on closing the gap in: {outsider['what_competitors_do_better'][0]}.",
            }
        )

    level_rank = {"High": 0, "Medium": 1, "Low": 2, "Limited evidence": 3}
    risks.sort(key=lambda x: (level_rank.get(x["risk_level"], 9), -x["affected_count"], x["name"]))

    # Business Health Score (0-100)
    high_cnt = sum(1 for r in risks if r["risk_level"] == "High")
    med_cnt = sum(1 for r in risks if r["risk_level"] == "Medium")
    unans_ratio_all = (len(unanswered_neg) / max(1, len(neg_reviews))) if neg_reviews else 0.0
    neg_penalty = min(30.0, neg_pct * 0.55)
    risk_penalty = min(25.0, high_cnt * 9.0 + med_cnt * 4.0)
    reply_penalty = min(15.0, unans_ratio_all * 15.0)
    rating_penalty = min(10.0, max(0.0, (3.8 - avg_rating) * 8.0)) if total_reviews > 0 else 0.0
    health_score = max(0, min(100, round(100.0 - neg_penalty - risk_penalty - reply_penalty - rating_penalty))) if total_reviews > 0 else 0

    score_explanation = (
        f"Calculated from {total_reviews} reviews (avg {avg_rating}★, {neg_pct}% negative): "
        f"100 base − {round(neg_penalty, 1)} negative share − {round(risk_penalty, 1)} active High/Medium risks "
        f"− {round(reply_penalty, 1)} unanswered negative ratio − {round(rating_penalty, 1)} rating gap = {health_score}/100."
        if total_reviews > 0
        else "No reviews available yet to calculate a Business Health Score."
    )

    top_risks_names = [r["name"] for r in risks if r["risk_level"] in ("High", "Medium")][:2]
    if total_reviews == 0:
        risk_summary = "Not enough review data yet to assess customer retention risks."
    elif top_risks_names:
        risk_summary = (
            f"If these problems continue, you may lose customers because of repeated issues in "
            f"{' and '.join(top_risks_names)}."
        )
    else:
        risk_summary = "Current review signals show low immediate risk, though ongoing monitoring is recommended."

    # Assumptions Register (rich, data-backed across 13 dimensions)
    all_rest_reviews = (
        db.scalars(select(Review).where(Review.restaurant_id == restaurant.id)).all()
    )
    excluded_dup_count = sum(1 for r in all_rest_reviews if r.quality_status == "Excluded Duplicate")
    suspicious_count = sum(1 for r in all_rest_reviews if r.quality_status == "Suspicious")
    offers_count = db.scalar(
        select(func.count(RestaurantOffer.id)).where(RestaurantOffer.restaurant_id == restaurant.id)
    ) or 0

    c30 = latest_date - timedelta(days=30)
    c60 = latest_date - timedelta(days=60)
    c90 = latest_date - timedelta(days=90)
    cnt_30 = sum(1 for r in reviews if getattr(r, "review_date", None) and r.review_date >= c30)
    cnt_60 = sum(1 for r in reviews if getattr(r, "review_date", None) and r.review_date >= c60)
    cnt_90 = sum(1 for r in reviews if getattr(r, "review_date", None) and r.review_date >= c90)

    five_star = sum(1 for r in reviews if r.rating_detail and round(r.rating_detail.overall_rating) == 5)
    one_star = sum(1 for r in reviews if r.rating_detail and round(r.rating_detail.overall_rating) == 1)
    five_pct = round((five_star / total_reviews) * 100) if total_reviews else 0
    one_pct = round((one_star / total_reviews) * 100) if total_reviews else 0
    is_skewed = (five_pct + one_pct) >= 65 and total_reviews > 0

    pos_cnt = sum(1 for r in reviews if r.sentiment == "Positive")
    neu_cnt = sum(1 for r in reviews if r.sentiment == "Neutral")
    neg_cnt = len(neg_reviews)
    neu_pct = round((neu_cnt / total_reviews) * 100) if total_reviews else 0

    with_text_cnt = sum(1 for r in reviews if (r.review_text or "").strip())
    text_pct = round((with_text_cnt / total_reviews) * 100) if total_reviews else 0

    neg_replied_cnt = sum(1 for r in neg_reviews if r.id in replied_ids)
    neg_reply_pct = round((neg_replied_cnt / len(neg_reviews)) * 100) if neg_reviews else 100

    dine_in_cnt = sum(
        1 for r in reviews if re.search(r"\b(dine[- ]?in|dining hall|table|seat|seating|waiter)\b", r.review_text or "", re.I)
    )
    delivery_cnt = sum(
        1 for r in reviews if "Delivery" in (r.aspects or []) or re.search(r"\b(delivery|zomato|swiggy|packaging|delivered)\b", r.review_text or "", re.I)
    )

    mixed_lang_cnt = sum(
        1 for r in reviews if re.search(r"\b(swalpa|beku|kammi|maadi|chennagide|chennagilla|oota|thoda|zyada|mirchi|namak|chahiye|karo|teekha)\b", r.review_text or "", re.I)
    )
    mixed_lang_pct = round((mixed_lang_cnt / total_reviews) * 100) if total_reviews else 0

    topic_counts_str = ", ".join(
        f"{r['name']}: {r['total_topic_mentions']}{' (limited)' if r['limited_evidence'] else ''}"
        for r in risks
        if r["key"] not in ("unanswered_negative", "competitor_gap")
    )

    raw_assumptions = [
        {
            "assumption_key": "sample_representativeness",
            "category": "Sample Size",
            "statement": f"Assumes the {total_reviews} analyzed reviews represent typical customers.",
            "evidence_detail": f"{total_reviews} non-excluded reviews analyzed ({'below 30-review threshold — treat with caution' if total_reviews < 30 else '30+ reviews available'}).",
            "linked_risk": "All Risks",
            "data_status": "Confirmed by data" if total_reviews >= 30 else "Unverified",
        },
        {
            "assumption_key": "recency_window",
            "category": "Recency",
            "statement": f"Assumes feedback reflects recent operations (latest review: {latest_date.isoformat() if dated else 'unknown'}).",
            "evidence_detail": f"Last 30 days: {cnt_30} | Last 60 days: {cnt_60} | Last 90 days: {cnt_90} reviews.",
            "linked_risk": top_risks_names[0] if top_risks_names else "All Risks",
            "data_status": "Confirmed by data" if cnt_60 >= 3 else "Unverified",
        },
        {
            "assumption_key": "rating_spread",
            "category": "Rating Spread",
            "statement": "Assumes the average rating is not overly distorted by extreme 1-star or 5-star reviews.",
            "evidence_detail": f"5-star: {five_star} ({five_pct}%), 1-star: {one_star} ({one_pct}%). {'Skewed by extremes.' if is_skewed else 'Balanced spread.'}",
            "linked_risk": "All Risks",
            "data_status": "Unverified" if is_skewed or total_reviews < 5 else "Confirmed by data",
        },
        {
            "assumption_key": "sentiment_balance",
            "category": "Sentiment Balance",
            "statement": "Assumes sentiment labels accurately capture positive, neutral, and negative guest feelings.",
            "evidence_detail": f"{pos_cnt} positive, {neu_cnt} neutral ({neu_pct}%), {neg_cnt} negative reviews.",
            "linked_risk": "All Risks",
            "data_status": "Confirmed by data" if total_reviews >= 5 else "Unverified",
        },
        {
            "assumption_key": "review_text_coverage",
            "category": "Text Coverage",
            "statement": "Assumes most reviews include written text rather than rating-only scores.",
            "evidence_detail": f"{with_text_cnt} of {total_reviews} reviews ({text_pct}%) contain written text.",
            "linked_risk": "All Risks",
            "data_status": "Confirmed by data" if text_pct >= 80 and total_reviews > 0 else "Unverified",
        },
        {
            "assumption_key": "quality_flags",
            "category": "Quality Flags",
            "statement": "Assumes excluding duplicate reviews improves score accuracy without hiding real issues.",
            "evidence_detail": f"{excluded_dup_count} excluded duplicate(s), {suspicious_count} suspicious review(s) in Review Quality.",
            "linked_risk": "All Risks",
            "data_status": "Confirmed by data" if suspicious_count == 0 else "Unverified",
        },
        {
            "assumption_key": "topic_evidence",
            "category": "Topic Evidence",
            "statement": "Assumes each risk topic has enough mentions (3+) to judge reliably.",
            "evidence_detail": topic_counts_str or "No topic mentions yet.",
            "linked_risk": "All Risks",
            "data_status": "Confirmed by data" if all(not r["limited_evidence"] for r in risks) else "Unverified",
        },
        {
            "assumption_key": "reply_coverage",
            "category": "Reply Coverage",
            "statement": "Assumes unanswered negative reviews represent unresolved customer dissatisfaction.",
            "evidence_detail": f"{neg_replied_cnt} of {len(neg_reviews)} negative reviews ({neg_reply_pct}%) have an owner reply.",
            "linked_risk": "Unanswered Negative Reviews",
            "data_status": "Confirmed by data" if len(neg_reviews) > 0 else "Unverified",
        },
        {
            "assumption_key": "no_sales_data",
            "category": "Sales Data",
            "statement": "No sales data is available, so dish popularity and impact are estimated from review mentions.",
            "evidence_detail": "0 uploaded sales records found.",
            "linked_risk": "Food Quality & Taste",
            "data_status": "Unverified",
        },
        {
            "assumption_key": "language_mix",
            "category": "Language",
            "statement": "Assumes English and mixed Kannada/Hindi-English phrasing is interpreted accurately.",
            "evidence_detail": f"{mixed_lang_cnt} of {total_reviews} reviews ({mixed_lang_pct}%) contain mixed Kannada/Hindi-English terms.",
            "linked_risk": "All Risks",
            "data_status": "Confirmed by data" if mixed_lang_pct <= 20 else "Unverified",
        },
    ]

    if dine_in_cnt > 0 or delivery_cnt > 0:
        raw_assumptions.append(
            {
                "assumption_key": "dine_in_vs_delivery",
                "category": "Channel Mix",
                "statement": "Assumes dine-in and delivery experiences are both reflected in the feedback.",
                "evidence_detail": f"{dine_in_cnt} dine-in mentions vs {delivery_cnt} delivery mentions.",
                "linked_risk": "Slow or Poor Service",
                "data_status": "Confirmed by data" if dine_in_cnt > 0 and delivery_cnt > 0 else "Unverified",
            }
        )

    if outsider["has_competitor_data"]:
        raw_assumptions.append(
            {
                "assumption_key": "competitor_region_match",
                "category": "Competitor Data",
                "statement": f"Assumes {len(outsider['peers'])} nearby restaurants in {restaurant.region} serve a comparable segment.",
                "evidence_detail": f"Compared against {len(outsider['peers'])} peers (peer avg {outsider['peer_avg']['avg_rating']}★).",
                "linked_risk": "Trailing Nearby Competitors",
                "data_status": "Confirmed by data",
            }
        )

    wrong_linked_risks = set()
    assumptions: List[Dict[str, Any]] = []
    for a in raw_assumptions:
        st = assump_by_key.get(a["assumption_key"])
        verdict = st.owner_verdict if st else "Unreviewed"
        note = (st.owner_note or "") if st else ""
        review_needed = verdict == "Wrong"
        if review_needed:
            wrong_linked_risks.add(a["linked_risk"])
        assumptions.append(
            {
                **a,
                "owner_verdict": verdict,
                "owner_note": note,
                "review_needed": review_needed,
            }
        )

    assumptions_meta = {
        "total_assumptions": len(assumptions),
        "confirmed_count": sum(1 for a in assumptions if a["data_status"] == "Confirmed by data"),
        "unverified_count": sum(1 for a in assumptions if a["data_status"] == "Unverified"),
        "wrong_count": sum(1 for a in assumptions if a["owner_verdict"] == "Wrong"),
        "sources": {
            "reviews_count": total_reviews,
            "competitors_count": len(outsider.get("peers") or []),
            "sales_records_count": 0,
            "offers_count": int(offers_count),
            "latest_review_date": latest_date.isoformat() if dated else "N/A",
        },
    }

    # Mark risks if related assumption was marked Wrong
    for r in risks:
        r["review_needed"] = (
            "All Risks" in wrong_linked_risks or r["name"] in wrong_linked_risks
        )

    # Prioritised Suggestions
    suggestions: List[Dict[str, Any]] = []
    for r in risks:
        if r["limited_evidence"]:
            continue
        tier = "Fix first" if r["risk_level"] == "High" else ("Fix next" if r["risk_level"] == "Medium" else "Keep doing")
        suggestions.append(
            {
                "id": r["key"],
                "tier": tier,
                "linked_risk": r["name"],
                "title": r["suggestion_text"],
                "expected_benefit": f"May reduce customer complaints in {r['name']} ({r['affected_count']} affected).",
                "effort": r["effort"],
                "impact": r["impact"],
                "quick_win": r["effort"] == "Low" and r["risk_level"] in ("High", "Medium"),
                "feature_link": r["feature_link"],
                "review_ids": r["review_ids"],
                "review_needed": r.get("review_needed", False),
            }
        )

    # Tasks & Weekly Checklist
    task_rows = (
        db.scalars(
            select(BusinessActionTask)
            .where(BusinessActionTask.restaurant_id == restaurant.id)
            .order_by(BusinessActionTask.created_at.desc(), BusinessActionTask.id.desc())
        )
        .all()
    )
    today = date.today()
    tasks = []
    for t in task_rows:
        is_overdue = bool(t.due_date and t.due_date < today and t.status != "Done")
        before_after = None
        if t.status == "Done":
            eff = t.completed_date or t.updated_at.date()
            matched_risk_key = next((d["key"] for d in RISK_AREA_DEFS if d["name"] == t.linked_risk), None)
            before_after = _compute_before_after_for_risk(reviews, matched_risk_key, eff)
        tasks.append(
            {
                "id": t.id,
                "restaurant_id": t.restaurant_id,
                "title": t.title,
                "linked_risk": t.linked_risk or "",
                "linked_suggestion": t.linked_suggestion or "",
                "assigned_to": t.assigned_to,
                "due_date": t.due_date.isoformat() if t.due_date else None,
                "priority": t.priority,
                "status": t.status,
                "notes": t.notes or "",
                "review_ids": list(t.review_ids or []),
                "completed_date": t.completed_date.isoformat() if t.completed_date else None,
                "is_overdue": is_overdue,
                "before_after": before_after,
            }
        )

    # Weekly checklist
    cl_rows = db.scalars(
        select(BusinessChecklistItem).where(BusinessChecklistItem.restaurant_id == restaurant.id)
    ).all()
    cl_map = {c.item_key: c for c in cl_rows}
    checklist = [
        {
            "item_key": key,
            "label": label,
            "is_checked": bool(cl_map[key].is_checked) if key in cl_map else False,
        }
        for key, label in WEEKLY_CHECKLIST_DEFAULTS
    ]

    return {
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.short_name or restaurant.name,
        "health_score": health_score,
        "score_explanation": score_explanation,
        "risk_summary": risk_summary,
        "total_reviews": total_reviews,
        "risks": risks,
        "assumptions": assumptions,
        "assumptions_meta": assumptions_meta,
        "data_gaps": data_gaps,
        "outsider_view": outsider,
        "suggestions": suggestions,
        "tasks": tasks,
        "checklist": checklist,
    }


def is_health_advisor_question(question: str) -> bool:
    q = (question or "").lower()
    return bool(
        re.search(
            r"\b(fail|failure|biggest risk|risks|assumptions?|compare.*nearby|nearby restaurants|fix first|action plan|overdue|hygiene improved|business health)\b",
            q,
        )
    )


def answer_health_question(
    db: Session,
    restaurant: Restaurant,
    question: str,
    history: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """Answer Business Health Advisor questions strictly from real app data."""
    report = get_business_health_report(db, restaurant)
    q = (question or "").strip().lower()

    # Intent classification (check specific intents before broader ones like "plan")
    if re.search(r"\b(overdue|late|behind)\b", q):
        intent = "overdue_tasks"
    elif re.search(r"\b(hygiene improved|since i fixed|after fixing)\b", q):
        intent = "hygiene_improved"
    elif re.search(r"\b(fail|why might)\b", q):
        intent = "why_fail"
    elif re.search(r"\b(risk|risks)\b", q):
        intent = "biggest_risks"
    elif re.search(r"\b(assumption|assumptions|assuming)\b", q):
        intent = "assumptions"
    elif re.search(r"\b(compare|nearby|competitor|outsider)\b", q):
        intent = "compare_competitors"
    elif re.search(r"\b(fix first|priority|prioritise|prioritize)\b", q):
        intent = "fix_first"
    elif re.search(r"\b(action plan|this month|plan)\b", q):
        intent = "action_plan_month"
    elif history:
        prev = " ".join((t.get("question") or "").lower() for t in history[-2:])
        if "risk" in prev or "fail" in prev:
            intent = "biggest_risks"
        elif "competitor" in prev or "compare" in prev:
            intent = "compare_competitors"
        else:
            intent = "fix_first"
    else:
        intent = "why_fail"

    risks = report["risks"]
    active_risks = [r for r in risks if not r["limited_evidence"]]
    top_risk = active_risks[0] if active_risks else (risks[0] if risks else None)
    outsider = report["outsider_view"]

    customer_evidence: List[Dict[str, Any]] = []
    review_ids: List[int] = []
    competitor_data_txt = ""
    assumptions_txt = [a["statement"] for a in report["assumptions"][:2]]
    ai_suggestions: List[str] = []
    not_enough_data = report["total_reviews"] < 3

    if intent == "why_fail":
        direct_answer = (
            f"Business Health Score is {report['health_score']}/100. {report['risk_summary']}"
        )
        for r in active_risks[:2]:
            customer_evidence.extend(r["quotes"])
            review_ids.extend(r["review_ids"])
        ai_suggestions = [s["title"] for s in report["suggestions"][:3]]
    elif intent == "biggest_risks":
        if active_risks:
            top_names = ", ".join(f"{r['name']} ({r['risk_level']})" for r in active_risks[:3])
            direct_answer = f"Top detected risks: {top_names}."
            for r in active_risks[:2]:
                customer_evidence.extend(r["quotes"])
                review_ids.extend(r["review_ids"])
        else:
            direct_answer = "Not enough data: fewer than 3 mentions per risk topic."
            not_enough_data = True
        ai_suggestions = [s["title"] for s in report["suggestions"][:2]]
    elif intent == "assumptions":
        direct_answer = f"The advisor relies on {len(report['assumptions'])} key assumptions and {len(report['data_gaps'])} known data gaps."
        assumptions_txt = [f"[{a['data_status']}] {a['statement']}" for a in report["assumptions"]]
        ai_suggestions = [g["how_to_fill"] for g in report["data_gaps"][:2]]
    elif intent == "compare_competitors":
        direct_answer = outsider["summary"]
        competitor_data_txt = (
            "What competitors do better: " + ("; ".join(outsider["what_competitors_do_better"]) or "None") +
            " | What you do better: " + ("; ".join(outsider["what_you_do_better"]) or "None")
            if outsider["has_competitor_data"]
            else outsider["summary"]
        )
        ai_suggestions = [s["title"] for s in report["suggestions"][:2]]
    elif intent == "fix_first":
        first_sug = report["suggestions"][0] if report["suggestions"] else None
        if first_sug:
            direct_answer = f"Fix first: {first_sug['linked_risk']} — {first_sug['title']}"
            if top_risk:
                customer_evidence.extend(top_risk["quotes"])
                review_ids.extend(top_risk["review_ids"])
            ai_suggestions = [first_sug["title"]]
        else:
            direct_answer = "Not enough data to prioritize a single top fix yet."
            not_enough_data = True
    elif intent == "action_plan_month":
        top_sugs = report["suggestions"][:3]
        direct_answer = f"Recommended {len(top_sugs)}-step action plan for this month based on your top risks."
        for r in active_risks[:2]:
            customer_evidence.extend(r["quotes"])
            review_ids.extend(r["review_ids"])
        ai_suggestions = [f"[{s['tier']} · {s['effort']} effort] {s['title']}" for s in top_sugs]
    elif intent == "overdue_tasks":
        overdue = [t for t in report["tasks"] if t["is_overdue"]]
        direct_answer = (
            f"You have {len(overdue)} overdue task(s) in your action plan: " + ", ".join(t["title"] for t in overdue[:3])
            if overdue
            else f"No overdue tasks. Total tasks in your plan: {len(report['tasks'])}."
        )
        ai_suggestions = ["Update task statuses or adjust due dates in the Action Plan tab."]
    elif intent == "hygiene_improved":
        hyg = next((r for r in risks if r["key"] == "hygiene_cleanliness"), None)
        done_hyg = next((t for t in report["tasks"] if t["status"] == "Done" and "Hygiene" in t["linked_risk"]), None)
        if done_hyg and done_hyg.get("before_after"):
            direct_answer = done_hyg["before_after"]["summary"]
        elif hyg:
            direct_answer = (
                f"Hygiene & Cleanliness currently has {hyg['affected_count']} complaints "
                f"({hyg['risk_level']}, trend: {hyg['trend']}). Mark a Hygiene task Done to track before/after."
            )
            customer_evidence.extend(hyg["quotes"])
            review_ids.extend(hyg["review_ids"])
        else:
            direct_answer = "Not enough hygiene data yet."
            not_enough_data = True
        ai_suggestions = [hyg["suggestion_text"]] if hyg else []

    review_ids = list(dict.fromkeys(review_ids))
    return {
        "intent": intent,
        "question": question,
        "health_score": report["health_score"],
        "direct_answer": direct_answer,
        "customer_evidence": customer_evidence[:4],
        "competitor_data": competitor_data_txt,
        "assumptions": assumptions_txt,
        "ai_suggestions": ai_suggestions,
        "not_enough_data": not_enough_data,
        "not_enough_data_note": "Not enough data: fewer than 3 relevant reviews found." if not_enough_data else "",
        "review_ids": review_ids,
        "action_suggestion": {
            "title": ai_suggestions[0] if ai_suggestions else (top_risk["suggestion_text"] if top_risk else "Review customer feedback"),
            "linked_risk": top_risk["name"] if top_risk else "General",
            "priority": "High" if top_risk and top_risk["risk_level"] == "High" else "Medium",
        },
    }


def explain_assumption_with_ai(
    db: Session,
    restaurant: Restaurant,
    assumption_key: str,
) -> Dict[str, Any]:
    """Explain a single assumption in simple English using real data and Ask AI service."""
    report = get_business_health_report(db, restaurant)
    target = next(
        (a for a in report["assumptions"] if a["assumption_key"] == assumption_key),
        None,
    )
    if not target:
        raise ValueError(f"Unknown assumption key: {assumption_key}")

    total_revs = report["total_reviews"]
    evidence = target.get("evidence_detail") or ""
    status = target.get("data_status", "Unverified")

    # Determine suggested verdict strictly from real data
    if total_revs < 3 or assumption_key == "no_sales_data":
        suggested_verdict = "Not enough data"
        verdict_reason = (
            "There are no uploaded sales records to verify this."
            if assumption_key == "no_sales_data"
            else f"Only {total_revs} reviews are available, which is too few to confirm."
        )
    elif status == "Confirmed by data":
        suggested_verdict = "Correct"
        verdict_reason = f"Your real data supports this assumption ({evidence})."
    else:
        suggested_verdict = "Not enough data"
        verdict_reason = f"The current numbers are thin or mixed ({evidence})."

    meaning_map = {
        "sample_representativeness": "We are treating the reviews we have as a fair picture of all your customers.",
        "recency_window": "We are assuming recent reviews reflect how your kitchen and service run today.",
        "rating_spread": "We are checking whether your star rating is balanced or pulled up/down by a few extreme reviews.",
        "sentiment_balance": "We are assuming the Positive, Neutral, and Negative labels match what guests actually felt.",
        "review_text_coverage": "We are checking if enough reviews have written comments, not just star ratings.",
        "quality_flags": "We are assuming removing duplicate reviews makes your scores cleaner without hiding real issues.",
        "topic_evidence": "We are checking whether each problem area has at least 3 reviews before calling it a risk.",
        "reply_coverage": "We are assuming negative reviews without a reply are still unresolved for the guest.",
        "no_sales_data": "Because no sales numbers were uploaded, we estimate which dishes matter most from review counts.",
        "language_mix": "We are checking how many reviews mix Kannada or Hindi words with English, which can affect AI reading.",
        "dine_in_vs_delivery": "We are checking whether both dine-in and delivery guests are represented in your reviews.",
        "competitor_region_match": "We are assuming nearby restaurants in your area serve a similar crowd to yours.",
    }
    action_map = {
        "sample_representativeness": "Invite dine-in guests at the table to leave a quick review so offline customers are included.",
        "recency_window": "Reply to your newest reviews this week to encourage fresh feedback.",
        "rating_spread": "Check the 1-star reviews in the Reviews tab to see if one recurring issue is pulling the average down.",
        "sentiment_balance": "Read a few Neutral 3-star reviews to spot small fixes that can turn them into 4-5 stars.",
        "review_text_coverage": "Ask rating-only or short reviewers what dish they ordered when you reply.",
        "quality_flags": "Open Review Quality and review the flagged duplicates or suspicious posts.",
        "topic_evidence": "In your public replies, ask guests about any topic that has fewer than 3 reviews.",
        "reply_coverage": "Use the Reviews page to reply to your oldest unanswered negative reviews first.",
        "no_sales_data": "Compare these review counts against your own POS top-selling dishes before changing the menu.",
        "language_mix": "Double-check any Kannada-English or Hindi-English reviews in the Reviews tab for subtle context.",
        "dine_in_vs_delivery": "Check whether complaints come mostly from delivery packaging or dine-in service.",
        "competitor_region_match": "Review the Competitors list to confirm those nearby places match your price and cuisine.",
    }

    what_it_means = meaning_map.get(assumption_key, target["statement"])
    what_data_shows = f"{evidence} (Based on {total_revs} real reviews for {report['restaurant_name']}.)"
    suggested_note = f"{suggested_verdict}: {evidence}"[:200]
    one_action = action_map.get(assumption_key, "Check the related reviews in the Reviews page.")

    return {
        "assumption_key": assumption_key,
        "what_it_means": what_it_means,
        "what_data_shows": what_data_shows,
        "suggested_verdict": suggested_verdict,
        "verdict_reason": verdict_reason,
        "suggested_note": suggested_note,
        "one_action": one_action,
    }
