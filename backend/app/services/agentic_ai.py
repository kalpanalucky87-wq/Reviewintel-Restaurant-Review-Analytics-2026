from collections import Counter, defaultdict
from datetime import datetime, timezone
import re
from typing import Any, Dict, List, Optional, Tuple
import uuid

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, joinedload

from app.models import AgentActivityLog, AgentTask, Restaurant, Review
from app.services.llm_client import synthesize_reviews as _try_groq_synthesis
from app.services.nlp_sentiment import ASPECT_KEYWORDS, NEGATIVE_WORDS, _tokenize

PROBLEM_CATEGORIES: Tuple[str, ...] = ("food", "taste", "price", "service")

ASPECT_TO_CATEGORY: Dict[str, str] = {
    "Food Quality": "food",
    "Cleanliness": "food",
    "Taste": "taste",
    "Price": "price",
    "Staff Behaviour": "service",
    "Waiting Time": "service",
    "Delivery": "service",
}

CATEGORY_KEYWORDS: Dict[str, Tuple[str, ...]] = {
    "food": (
        *ASPECT_KEYWORDS["Food Quality"],
        *ASPECT_KEYWORDS["Cleanliness"],
        "dosa", "idli", "vada", "biryani", "rice", "curry", "paneer", "roti", "naan",
        "upma", "coffee", "tea", "chai", "meal", "thali", "starter", "dessert",
        "stale", "cold", "oily", "greasy", "raw", "undercooked", "overcooked",
        "burnt", "hygiene", "cockroach", "insect", "hair", "quality", "quantity",
    ),
    "taste": (
        *ASPECT_KEYWORDS["Taste"],
        "spicy", "spice", "salty", "salt", "sweet", "sour", "bitter",
        "tasteless", "average", "bad taste", "no flavor", "no flavour",
    ),
    "price": (
        "price", "pricey", "expensive", "value", "bill", "cost", "worth",
        "overpriced", "steep", "affordable", "rupees", "high price",
        "not worth", "value for money", "too expensive", "overcharged",
    ),
    "service": (
        *ASPECT_KEYWORDS["Staff Behaviour"],
        *ASPECT_KEYWORDS["Waiting Time"],
        *ASPECT_KEYWORDS["Delivery"],
        "behavior", "behaviour", "attitude", "arrogant", "ignored", "careless",
        "management", "billing", "counter", "wrong order",
    ),
}

CRITICAL_SEVERITY_WORDS = {
    "worst", "horrible", "terrible", "disgusting", "cockroach", "insect",
    "poison", "sick", "stale", "inedible", "rude", "arrogant", "cheated",
    "scam", "refund", "pathetic", "pathetic", "filthy", "dirty", "unhygienic",
}

CATEGORY_TASK_BLUEPRINTS: Dict[str, Dict[str, Any]] = {
    "food": {
        "title": "Audit Food Freshness, Hygiene & Kitchen Quality",
        "action": (
            "Inspect ingredient freshness, serving temperature, portion consistency, "
            "and kitchen/table hygiene before plating."
        ),
        "subchecks": [
            (("cockroach", "insect", "dirty", "hygiene", "clean", "hair"), "Enforce immediate kitchen & utensil sanitation checks."),
            (("cold", "lukewarm", "stale", "raw", "undercooked", "oily"), "Add temperature and freshness holding checks at dispatch."),
            (("portion", "quantity", "small"), "Standardize plating weights and portion scoops across shifts."),
        ],
    },
    "taste": {
        "title": "Standardize Dish Seasoning & Flavor Consistency",
        "action": (
            "Review recipes and shift-level preparation for dishes receiving repeated flavor complaints."
        ),
        "subchecks": [
            (("bland", "tasteless", "average", "no taste"), "Calibrate spice blends, marinades, and tasting checks before service."),
            (("salty", "salt", "spicy", "burnt"), "Tighten salt/spice portioning and cook-time timers on high-complaint items."),
        ],
    },
    "price": {
        "title": "Rebalance Menu Pricing & Portion Value",
        "action": (
            "Evaluate pricing vs. portion expectations on items customers flag as overpriced."
        ),
        "subchecks": [
            (("overpriced", "expensive", "pricey", "steep", "not worth"), "Introduce value combos or clarify portion sizes clearly on menus."),
            (("bill", "charge", "charged", "cost"), "Audit extra add-on or packaging charges so billing feels transparent."),
        ],
    },
    "service": {
        "title": "Improve Staff Responsiveness & Order Wait Times",
        "action": (
            "Coach front-of-house/counter staff on courteous hospitality and reduce peak-hour delays."
        ),
        "subchecks": [
            (("rude", "arrogant", "attitude", "behaviour", "behavior", "ignored"), "Run shift briefings on calm complaint handling and guest courtesy."),
            (("wait", "waited", "waiting", "slow", "delay", "delayed", "late", "queue"), "Streamline kitchen-to-table handoff and communicate realistic wait times."),
            (("delivery", "wrong", "missing", "leaked", "spilled"), "Add a two-step order & packaging verification check before courier pickup."),
        ],
    },
}

MIN_REPEAT_THRESHOLD = 2


def clean_display_text(text: str) -> str:
    """Fix common UTF-8/latin1 mojibake sequences for readable excerpts without altering stored DB rows."""
    if not text:
        return ""
    cleaned = text
    for _ in range(3):
        if not any(marker in cleaned for marker in ("Ã", "Â", "â€")):
            break
        try:
            candidate = cleaned.encode("latin-1").decode("utf-8")
            if candidate != cleaned:
                cleaned = candidate
            else:
                break
        except UnicodeError:
            break
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def resolve_zomato_restaurant(db: Session, restaurant_id: Optional[int]) -> Optional[Restaurant]:
    if restaurant_id is not None:
        return db.scalar(
            select(Restaurant).where(
                Restaurant.id == restaurant_id,
                Restaurant.slug.like("zomato-%"),
            )
        )
    return db.scalar(
        select(Restaurant)
        .where(Restaurant.slug.like("zomato-%"), Restaurant.name.ilike("Mane Thindi"))
        .order_by(Restaurant.id.asc())
    ) or db.scalar(
        select(Restaurant)
        .where(Restaurant.slug.like("zomato-%"))
        .order_by(Restaurant.id.asc())
    )


def _review_rating_value(review: Review) -> float:
    if review.rating_detail and review.rating_detail.overall_rating is not None:
        return float(review.rating_detail.overall_rating)
    if review.sentiment == "Negative":
        return 2.0
    if review.sentiment == "Positive":
        return 4.5
    return 3.0


def _is_negative_feedback(review: Review, tokens: List[str], lower_text: str) -> bool:
    rating = _review_rating_value(review)
    if review.sentiment == "Negative" or rating <= 2.5:
        return True
    neg_hits = sum(1 for tok in tokens if tok in NEGATIVE_WORDS or tok in CRITICAL_SEVERITY_WORDS)
    has_complaint_phrase = any(
        phrase in lower_text
        for phrase in ("not worth", "not fresh", "no taste", "very slow", "too expensive", "bad service")
    )
    return neg_hits >= 2 or (neg_hits >= 1 and rating <= 3.0) or has_complaint_phrase


def _category_keyword_hits(category: str, token_set: set, lower_text: str) -> int:
    hits = 0
    for kw in CATEGORY_KEYWORDS[category]:
        if " " in kw:
            if kw in lower_text:
                hits += 1
        elif kw in token_set:
            hits += 1
    return hits


def _categorize_review(review: Review, tokens: List[str], lower_text: str) -> List[str]:
    matched_categories: List[str] = []
    token_set = set(tokens)

    for category in PROBLEM_CATEGORIES:
        kw_hits = _category_keyword_hits(category, token_set, lower_text)
        has_mapped_aspect = any(
            ASPECT_TO_CATEGORY.get(aspect) == category for aspect in (review.aspects or [])
        )
        if kw_hits > 0 or has_mapped_aspect:
            matched_categories.append(category)

    if not matched_categories:
        matched_categories.append("food")
    return matched_categories


def _compute_review_severity(review: Review, tokens: List[str]) -> float:
    rating = _review_rating_value(review)
    base = max(1.0, min(5.0, 5.5 - rating))
    token_set = set(tokens)
    crit_hits = sum(1 for kw in CRITICAL_SEVERITY_WORDS if kw in token_set)
    boost = min(1.0, crit_hits * 0.4)
    return round(min(5.0, base + boost), 2)


def _assign_priority(frequency: int, severity_score: float, priority_score: float) -> str:
    if (frequency >= 4 and severity_score >= 3.2) or priority_score >= 14.0:
        return "high"
    if frequency >= 3 or priority_score >= 7.5:
        return "medium"
    return "low"


def _build_task_copy(
    restaurant: Restaurant,
    category: str,
    frequency: int,
    severity_score: float,
    priority: str,
    evidence_reviews: List[Review],
) -> Tuple[str, str]:
    blueprint = CATEGORY_TASK_BLUEPRINTS[category]
    title = blueprint["title"]

    joined_lower = " ".join(r.review_text.lower() for r in evidence_reviews)
    extra_steps: List[str] = []
    for keywords, advice in blueprint["subchecks"]:
        if any(kw in joined_lower for kw in keywords):
            extra_steps.append(advice)

    # Reuse existing Groq helper if configured; otherwise build grounded synthesis cleanly.
    codes_str = ", ".join(f"[{r.review_code}]" for r in evidence_reviews)
    groq_summary = _try_groq_synthesis(
        restaurant.name,
        (
            f"Summarize the repeated {category} complaints ({frequency} reviews) and give "
            "2 concise practical actions for the owner citing only the review codes."
        ),
        evidence_reviews,
    )
    if groq_summary:
        description = groq_summary
    else:
        steps = [blueprint["action"], *extra_steps][:3]
        steps_text = " ".join(steps)
        description = (
            f"Detected {frequency} repeated negative reviews under {category} "
            f"(severity {severity_score:.1f}/5.0, {priority} priority), cited in {codes_str}. "
            f"Recommended action: {steps_text}"
        )

    return title, description


def _append_log(
    db: Session,
    restaurant_id: int,
    run_id: str,
    step: str,
    status: str,
    message: str,
    details: Optional[Dict[str, Any]] = None,
) -> None:
    db.add(
        AgentActivityLog(
            restaurant_id=restaurant_id,
            run_id=run_id,
            step=step,
            status=status,
            message=message,
            details=details or {},
        )
    )


def get_agent_overview(
    db: Session,
    restaurant: Restaurant,
    status_filter: Optional[str] = None,
) -> Dict[str, Any]:
    """Return Agentic AI tasks, summary counts, and activity logs for a restaurant."""
    all_reviews_count = (
        db.scalars(
            select(Review.id).where(
                Review.restaurant_id == restaurant.id,
                Review.quality_status != "Excluded Duplicate",
            )
        ).all()
    )
    neg_reviews_count = (
        db.scalars(
            select(Review.id).where(
                Review.restaurant_id == restaurant.id,
                Review.quality_status != "Excluded Duplicate",
                Review.sentiment == "Negative",
            )
        ).all()
    )

    all_tasks = db.scalars(
        select(AgentTask)
        .where(AgentTask.restaurant_id == restaurant.id)
        .order_by(AgentTask.priority_score.desc(), AgentTask.id.desc())
    ).all()

    summary = {
        "total_tasks": len(all_tasks),
        "pending": sum(1 for t in all_tasks if t.status == "pending"),
        "approved": sum(1 for t in all_tasks if t.status == "approved"),
        "rejected": sum(1 for t in all_tasks if t.status == "rejected"),
    }
    category_counts = {
        cat: sum(1 for t in all_tasks if t.category == cat)
        for cat in PROBLEM_CATEGORIES
    }

    if status_filter in ("pending", "approved", "rejected"):
        visible_tasks = [t for t in all_tasks if t.status == status_filter]
    else:
        status_rank = {"pending": 0, "approved": 1, "rejected": 2}
        visible_tasks = sorted(
            all_tasks,
            key=lambda t: (status_rank.get(t.status, 3), -float(t.priority_score), -int(t.id)),
        )

    logs = db.scalars(
        select(AgentActivityLog)
        .where(AgentActivityLog.restaurant_id == restaurant.id)
        .order_by(AgentActivityLog.id.desc())
        .limit(40)
    ).all()

    return {
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.name,
        "total_reviews": len(all_reviews_count),
        "negative_reviews_count": len(neg_reviews_count),
        "summary": summary,
        "category_counts": category_counts,
        "tasks": visible_tasks,
        "logs": logs,
    }


def run_agent_analysis(db: Session, restaurant: Restaurant) -> Dict[str, Any]:
    """Run the autonomous review-analysis agent to detect complaints and propose tasks."""
    run_id = f"run-{uuid.uuid4().hex[:10]}"

    reviews = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail))
            .where(
                Review.restaurant_id == restaurant.id,
                Review.quality_status != "Excluded Duplicate",
            )
            .order_by(Review.id.desc())
        )
        .unique()
        .all()
    )

    _append_log(
        db,
        restaurant.id,
        run_id,
        step="scan_reviews",
        status="completed",
        message=f"Scanned {len(reviews)} verified customer reviews for {restaurant.name}.",
        details={"total_reviews": len(reviews)},
    )

    if not reviews:
        _append_log(
            db,
            restaurant.id,
            run_id,
            step="detect_negative_patterns",
            status="skipped",
            message="No reviews stored for this restaurant; no tasks generated.",
            details={"negative_reviews": 0},
        )
        db.commit()
        overview = get_agent_overview(db, restaurant)
        overview["last_run_id"] = run_id
        overview["tasks_created"] = 0
        return overview

    negative_bucket: Dict[str, List[Tuple[Review, float]]] = defaultdict(list)
    negative_review_ids = set()

    for review in reviews:
        lower_text = review.review_text.lower()
        tokens = _tokenize(review.review_text)
        if not _is_negative_feedback(review, tokens, lower_text):
            continue

        negative_review_ids.add(review.id)
        severity = _compute_review_severity(review, tokens)
        categories = _categorize_review(review, tokens, lower_text)
        for cat in categories:
            negative_bucket[cat].append((review, severity))

    _append_log(
        db,
        restaurant.id,
        run_id,
        step="detect_negative_patterns",
        status="completed",
        message=f"Detected {len(negative_review_ids)} negative reviews showing complaint signals.",
        details={"negative_reviews": len(negative_review_ids)},
    )

    category_breakdown = {cat: len(negative_bucket.get(cat, [])) for cat in PROBLEM_CATEGORIES}
    repeated_categories = [
        cat for cat in PROBLEM_CATEGORIES if len(negative_bucket.get(cat, [])) >= MIN_REPEAT_THRESHOLD
    ]

    _append_log(
        db,
        restaurant.id,
        run_id,
        step="categorize_problems",
        status="completed",
        message=(
            f"Categorized complaints into food ({category_breakdown['food']}), "
            f"taste ({category_breakdown['taste']}), price ({category_breakdown['price']}), "
            f"service ({category_breakdown['service']}). Repeated categories (>= {MIN_REPEAT_THRESHOLD}): "
            f"{', '.join(repeated_categories) if repeated_categories else 'none'}."
        ),
        details={"category_counts": category_breakdown, "repeated": repeated_categories},
    )

    # Clear previous pending tasks before writing fresh proposals; keep owner decisions intact.
    db.execute(
        delete(AgentTask).where(
            AgentTask.restaurant_id == restaurant.id,
            AgentTask.status == "pending",
        )
    )
    decided_categories = set(
        db.scalars(
            select(AgentTask.category).where(
                AgentTask.restaurant_id == restaurant.id,
                AgentTask.status.in_(["approved", "rejected"]),
            )
        ).all()
    )

    ranked_clusters: List[Dict[str, Any]] = []
    for cat in repeated_categories:
        entries = negative_bucket[cat]
        frequency = len(entries)
        avg_sev = round(sum(sev for _, sev in entries) / frequency, 2)
        freq_ratio = frequency / max(1, len(reviews))
        priority_score = round(frequency * avg_sev * (1.0 + freq_ratio), 2)
        priority = _assign_priority(frequency, avg_sev, priority_score)

        # Pick genuine negative, category-relevant, highest-severity distinct excerpts first
        sorted_entries = sorted(
            entries,
            key=lambda item: (
                1
                if item[0].sentiment == "Negative" or _review_rating_value(item[0]) <= 2.5
                else 0,
                1
                if _category_keyword_hits(
                    cat, set(_tokenize(item[0].review_text)), item[0].review_text.lower()
                )
                > 0
                else 0,
                item[1],
                item[0].id,
            ),
            reverse=True,
        )
        seen_codes = set()
        evidence_reviews: List[Review] = []
        evidence_payload: List[Dict[str, Any]] = []
        for rev, _ in sorted_entries:
            if rev.review_code in seen_codes:
                continue
            seen_codes.add(rev.review_code)
            evidence_reviews.append(rev)
            excerpt = clean_display_text(rev.review_text)
            if len(excerpt) > 220:
                excerpt = excerpt[:217].rstrip() + "..."
            evidence_payload.append(
                {
                    "review_code": rev.review_code,
                    "rating": round(_review_rating_value(rev), 1),
                    "excerpt": excerpt,
                }
            )
            if len(evidence_payload) >= 3:
                break

        ranked_clusters.append(
            {
                "category": cat,
                "frequency": frequency,
                "severity_score": avg_sev,
                "priority_score": priority_score,
                "priority": priority,
                "evidence_reviews": evidence_reviews,
                "evidence_payload": evidence_payload,
            }
        )

    ranked_clusters.sort(key=lambda item: item["priority_score"], reverse=True)

    _append_log(
        db,
        restaurant.id,
        run_id,
        step="prioritize_problems",
        status="completed",
        message=(
            "Ranked recurring problems by frequency and severity: "
            + (
                ", ".join(
                    f"{c['category']} [{c['priority']} | score {c['priority_score']}]"
                    for c in ranked_clusters
                )
                if ranked_clusters
                else "no repeated problem clusters found."
            )
        ),
        details={
            "ranked": [
                {
                    "category": c["category"],
                    "frequency": c["frequency"],
                    "severity_score": c["severity_score"],
                    "priority_score": c["priority_score"],
                    "priority": c["priority"],
                }
                for c in ranked_clusters
            ]
        },
    )

    created_count = 0
    skipped_decided: List[str] = []
    for cluster in ranked_clusters:
        cat = cluster["category"]
        if cat in decided_categories:
            skipped_decided.append(cat)
            continue

        title, description = _build_task_copy(
            restaurant=restaurant,
            category=cat,
            frequency=cluster["frequency"],
            severity_score=cluster["severity_score"],
            priority=cluster["priority"],
            evidence_reviews=cluster["evidence_reviews"],
        )

        db.add(
            AgentTask(
                restaurant_id=restaurant.id,
                title=title,
                description=description,
                category=cat,
                priority=cluster["priority"],
                priority_score=cluster["priority_score"],
                frequency=cluster["frequency"],
                severity_score=cluster["severity_score"],
                evidence=cluster["evidence_payload"],
                status="pending",
            )
        )
        created_count += 1

    log_msg = f"Generated {created_count} evidence-based pending improvement task(s)."
    if skipped_decided:
        log_msg += f" Preserved prior owner decisions for: {', '.join(skipped_decided)}."
    _append_log(
        db,
        restaurant.id,
        run_id,
        step="generate_tasks",
        status="completed",
        message=log_msg,
        details={"tasks_created": created_count, "preserved_categories": skipped_decided},
    )

    db.commit()
    overview = get_agent_overview(db, restaurant)
    overview["last_run_id"] = run_id
    overview["tasks_created"] = created_count
    return overview


def update_task_decision(
    db: Session,
    task: AgentTask,
    new_status: str,
    note: Optional[str] = None,
) -> AgentTask:
    """Persist owner approval or rejection for a proposed task and log the decision."""
    now = datetime.now(timezone.utc)
    task.status = new_status
    task.decision_note = note.strip() if note and note.strip() else None
    task.decided_at = now
    task.updated_at = now

    _append_log(
        db,
        task.restaurant_id,
        run_id=f"decision-{task.id}",
        step="owner_decision",
        status=new_status,
        message=f"Owner {new_status} [{task.category}] task: {task.title}",
        details={
            "task_id": task.id,
            "category": task.category,
            "priority": task.priority,
            "note": task.decision_note,
        },
    )
    db.commit()
    db.refresh(task)
    return task
