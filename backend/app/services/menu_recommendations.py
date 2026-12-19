"""Evidence-based dish improvement recommendations reusing existing Groq/AI helpers."""

from typing import Any, Dict, List

from app.services.llm_client import synthesize_reviews as _try_groq_synthesis
from app.models import Restaurant, Review

ATTRIBUTE_LABELS = {
    "taste": "Taste & Seasoning",
    "freshness": "Freshness & Serving Temperature",
    "portion": "Portion Size & Value",
    "quality": "Overall Food Quality & Hygiene",
}

ATTRIBUTE_ACTION_HINTS = {
    "taste": "Standardize seasoning, spice calibration, and recipe prep across shifts.",
    "freshness": "Enforce batch holding-time limits and hot-dispatch temperature checks.",
    "portion": "Audit plating weights/portion scoops against menu expectations.",
    "quality": "Review ingredient prep consistency and pre-dispatch kitchen quality checks.",
}


def generate_dish_recommendations(
    restaurant: Restaurant,
    problem_dishes: List[Dict[str, Any]],
    reviews_by_dish: Dict[str, List[Review]],
) -> List[Dict[str, Any]]:
    """Build cited, evidence-based improvement recommendations per problem dish."""
    recs: List[Dict[str, Any]] = []
    for dish in problem_dishes:
        d_name = dish["dish_name"]
        neg_cnt = dish["negative_count"]
        total_cnt = dish["mentions"]
        if neg_cnt == 0 and total_cnt == 0:
            continue

        attrs = dish.get("attributes") or {}
        weakest_attr = "quality"
        weakest_neg = 0
        weakest_score = 5.0
        for attr_key in ("portion", "freshness", "taste", "quality"):
            st = attrs.get(attr_key)
            if not st or st["mentions"] == 0:
                continue
            if st["negative_count"] > weakest_neg or (
                st["negative_count"] == weakest_neg and st["score"] < weakest_score
            ):
                weakest_neg = st["negative_count"]
                weakest_score = st["score"]
                weakest_attr = attr_key

        ev_reviews = [
            r for r in (reviews_by_dish.get(d_name) or []) if getattr(r, "_dish_sentiment", "") == "Negative"
        ]
        if not ev_reviews:
            ev_reviews = (reviews_by_dish.get(d_name) or [])[:3]
        else:
            ev_reviews = ev_reviews[:3]

        evidence = [
            {
                "review_code": r.review_code,
                "rating": round(float(r.rating_detail.overall_rating), 1)
                if r.rating_detail
                else 3.0,
                "excerpt": r.review_text[:200] + ("..." if len(r.review_text) > 200 else ""),
            }
            for r in ev_reviews
        ]

        priority = (
            "high"
            if (dish["negative_pct"] >= 50 or neg_cnt >= 5)
            else ("medium" if neg_cnt >= 2 else "low")
        )

        # Reuse Groq synthesis if key is configured, otherwise deterministic evidence message
        groq_msg = None
        if ev_reviews:
            groq_msg = _try_groq_synthesis(
                restaurant.name,
                (
                    f"Give 1 concise kitchen improvement recommendation for '{d_name}' "
                    f"({neg_cnt} negative out of {total_cnt} mentions, weakest attribute: "
                    f"{ATTRIBUTE_LABELS[weakest_attr]}), citing review codes."
                ),
                ev_reviews,
            )

        attr_label = ATTRIBUTE_LABELS[weakest_attr]
        if groq_msg:
            msg = groq_msg
        else:
            if weakest_neg > 0:
                msg = (
                    f"{attr_label} of {d_name} was criticized in {weakest_neg} of "
                    f"{total_cnt} mentions ({dish['negative_pct']}% overall negative). "
                    f"Action: {ATTRIBUTE_ACTION_HINTS[weakest_attr]}"
                )
            else:
                msg = (
                    f"{d_name} received {neg_cnt} negative complaints across {total_cnt} mentions "
                    f"({dish['negative_pct']}% negative, avg {dish['avg_rating']:.1f}★). "
                    f"Action: {ATTRIBUTE_ACTION_HINTS[weakest_attr]}"
                )

        recs.append(
            {
                "dish_name": d_name,
                "cuisine": dish["cuisine"],
                "priority": priority,
                "focus_attribute": attr_label,
                "message": msg,
                "evidence": evidence,
            }
        )

    return recs
