"""Incremental dish extraction pipeline, filtered dashboard queries, and owner overrides."""

from collections import defaultdict
from datetime import date, datetime, timezone
import hashlib
from typing import Any, Dict, List, Optional

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, joinedload

from app.core.cache import api_cache
from app.db.session import SessionLocal
from app.models import (
    MenuExtractionJob,
    MenuItem,
    MenuReviewState,
    Restaurant,
    Review,
    ReviewDishExtraction,
)
from app.services.agentic_ai import clean_display_text, resolve_zomato_restaurant
from app.services.cuisine_lexicon import (
    build_restaurant_lexicon,
    format_dish_display,
    load_menu_config,
    normalize_phrase,
)
from app.services.dish_attributes import analyze_dish_attributes
from app.services.dish_extractor import extract_dishes_from_review
from app.services.dish_sentiment import analyze_dish_sentiment
from app.services.menu_recommendations import generate_dish_recommendations


def _review_content_hash(review: Review, rating: float, structured_sig: str = "") -> str:
    base = f"{clean_display_text(review.review_text)}|{rating:.2f}|{structured_sig}"
    return hashlib.sha256(base.encode("utf-8")).hexdigest()


def _structured_signature(lexicon) -> str:
    if not lexicon.structured_items:
        return ""
    return "|".join(sorted(item["canonical"] for item in lexicon.structured_items))


def run_menu_extraction(
    db: Session,
    restaurant: Restaurant,
    model_version_override: Optional[str] = None,
    job: Optional[MenuExtractionJob] = None,
) -> Dict[str, Any]:
    """Incrementally extract dishes for new/modified reviews or model version updates."""
    cfg = load_menu_config(force_reload=True)
    model_version = model_version_override or str(cfg.get("model_version", "menu-nlp-1.0"))
    lexicon = build_restaurant_lexicon(db, restaurant.id)
    struct_sig = _structured_signature(lexicon)

    reviews = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail))
            .where(
                Review.restaurant_id == restaurant.id,
                Review.quality_status != "Excluded Duplicate",
            )
            .order_by(Review.id.asc())
        )
        .unique()
        .all()
    )

    states = db.scalars(
        select(MenuReviewState).where(MenuReviewState.restaurant_id == restaurant.id)
    ).all()
    state_by_review = {s.review_id: s for s in states}

    if job is not None:
        job.total_reviews = len(reviews)
        job.status = "running"
        job.model_version = model_version
        db.commit()

    processed = 0
    skipped = 0
    dishes_found = 0
    now = datetime.now(timezone.utc)

    for idx, rev in enumerate(reviews, start=1):
        rating_val = float(rev.rating_detail.overall_rating) if rev.rating_detail else 3.0
        c_hash = _review_content_hash(rev, rating_val, struct_sig)
        existing_state = state_by_review.get(rev.id)

        if (
            existing_state is not None
            and existing_state.content_hash == c_hash
            and existing_state.model_version == model_version
        ):
            skipped += 1
            continue

        # Delete stale extractions ONLY for this modified/unprocessed review
        db.execute(
            delete(ReviewDishExtraction).where(ReviewDishExtraction.review_id == rev.id)
        )

        extracted = extract_dishes_from_review(rev.review_text, lexicon)
        for item in extracted:
            sent, conf, clauses = analyze_dish_sentiment(
                rev.review_text, item["spans"], overall_rating=rating_val
            )
            attrs = analyze_dish_attributes(clauses, sent)
            db.add(
                ReviewDishExtraction(
                    restaurant_id=restaurant.id,
                    review_id=rev.id,
                    canonical_dish=item["dish_name"],
                    matched_text=item["matched_text"][:140],
                    cuisine=item["cuisine"],
                    sentiment=sent,
                    confidence=conf,
                    attributes=attrs,
                    content_hash=c_hash,
                    model_version=model_version,
                    processed_at=now,
                )
            )
            dishes_found += 1

        if existing_state is None:
            db.add(
                MenuReviewState(
                    restaurant_id=restaurant.id,
                    review_id=rev.id,
                    content_hash=c_hash,
                    model_version=model_version,
                    dish_count=len(extracted),
                    processed_at=now,
                )
            )
        else:
            existing_state.content_hash = c_hash
            existing_state.model_version = model_version
            existing_state.dish_count = len(extracted)
            existing_state.processed_at = now

        processed += 1
        if job is not None and (processed % 50 == 0 or idx == len(reviews)):
            job.processed_reviews = processed
            job.skipped_unchanged = skipped
            job.dishes_found = dishes_found
            db.commit()

    if job is not None:
        job.status = "completed"
        job.processed_reviews = processed
        job.skipped_unchanged = skipped
        job.dishes_found = dishes_found
        job.completed_at = datetime.now(timezone.utc)
    db.commit()

    return {
        "total_reviews": len(reviews),
        "processed_reviews": processed,
        "skipped_unchanged": skipped,
        "dishes_found": dishes_found,
        "model_version": model_version,
    }


def run_menu_extraction_job_async(
    job_id: int, restaurant_id: int, model_version_override: Optional[str] = None
) -> None:
    """Background runner for large dataset menu extraction jobs."""
    with SessionLocal() as db:
        job = db.scalar(select(MenuExtractionJob).where(MenuExtractionJob.id == job_id))
        restaurant = resolve_zomato_restaurant(db, restaurant_id)
        if not job or not restaurant:
            return
        try:
            run_menu_extraction(
                db, restaurant, model_version_override=model_version_override, job=job
            )
        except Exception as exc:
            job.status = "failed"
            job.error_message = str(exc)[:500]
            job.completed_at = datetime.now(timezone.utc)
            db.commit()


def _aggregate_dish_rows(
    rows: List[tuple],
    lexicon,
    min_mentions: int,
) -> Dict[str, Any]:
    """Aggregate joined (ReviewDishExtraction, Review) rows into dish & cuisine stats."""
    dish_buckets = defaultdict(
        lambda: {
            "cuisine_counts": defaultdict(int),
            "mentions": 0,
            "rating_sum": 0.0,
            "pos": 0,
            "neu": 0,
            "neg": 0,
            "attrs": {
                k: {"mentions": 0, "score_sum": 0.0, "pos": 0, "neg": 0}
                for k in ("taste", "freshness", "portion", "quality")
            },
            "reviews": [],
        }
    )

    for ext, rev in rows:
        canon_norm = lexicon.resolve_canonical(ext.canonical_dish)
        if not canon_norm:
            continue  # Hidden dish
        d_display = format_dish_display(canon_norm)
        cuisine = lexicon.resolve_cuisine(canon_norm)
        if ext.cuisine and normalize_phrase(ext.canonical_dish) == canon_norm:
            cuisine = lexicon.cuisine_overrides.get(canon_norm, ext.cuisine)

        rating_val = float(rev.rating_detail.overall_rating) if rev.rating_detail else 3.0
        b = dish_buckets[d_display]
        b["cuisine_counts"][cuisine] += 1
        b["mentions"] += 1
        b["rating_sum"] += rating_val
        if ext.sentiment == "Positive":
            b["pos"] += 1
        elif ext.sentiment == "Negative":
            b["neg"] += 1
        else:
            b["neu"] += 1

        for attr_name in ("taste", "freshness", "portion", "quality"):
            det = (ext.attributes or {}).get(attr_name)
            if not det:
                continue
            ab = b["attrs"][attr_name]
            ab["mentions"] += 1
            ab["score_sum"] += float(det.get("score", rating_val))
            if det.get("polarity") == "positive":
                ab["pos"] += 1
            elif det.get("polarity") == "negative":
                ab["neg"] += 1

        # Store review wrapper preserving dish-level sentiment
        rev._dish_sentiment = ext.sentiment
        rev._matched_text = ext.matched_text
        rev._dish_attributes = ext.attributes or {}
        b["reviews"].append((ext, rev))

    dishes_out: List[Dict[str, Any]] = []
    reviews_by_dish: Dict[str, List[Review]] = {}
    cuisine_buckets = defaultdict(
        lambda: {"dishes": set(), "mentions": 0, "rating_sum": 0.0, "pos": 0, "neu": 0, "neg": 0}
    )

    for d_name, b in dish_buckets.items():
        mentions = b["mentions"]
        top_cuisine = max(b["cuisine_counts"].items(), key=lambda kv: kv[1])[0]
        pos_pct = round((b["pos"] / mentions) * 100) if mentions else 0
        neg_pct = round((b["neg"] / mentions) * 100) if mentions else 0
        neu_pct = max(0, 100 - pos_pct - neg_pct) if mentions else 0

        attr_out = {}
        for attr_name, ab in b["attrs"].items():
            am = ab["mentions"]
            attr_out[attr_name] = {
                "attribute": attr_name,
                "score": round(ab["score_sum"] / am, 2) if am else 0.0,
                "positive_pct": round((ab["pos"] / am) * 100) if am else 0,
                "mentions": am,
                "positive_count": ab["pos"],
                "negative_count": ab["neg"],
            }

        dishes_out.append(
            {
                "dish_name": d_name,
                "cuisine": top_cuisine,
                "mentions": mentions,
                "low_data": mentions < min_mentions,
                "avg_rating": round(b["rating_sum"] / mentions, 2) if mentions else 0.0,
                "positive_count": b["pos"],
                "neutral_count": b["neu"],
                "negative_count": b["neg"],
                "positive_pct": pos_pct,
                "neutral_pct": neu_pct,
                "negative_pct": neg_pct,
                "attributes": attr_out,
                "_items": b["reviews"],
            }
        )
        reviews_by_dish[d_name] = [r for _, r in b["reviews"]]

        cb = cuisine_buckets[top_cuisine]
        cb["dishes"].add(d_name)
        cb["mentions"] += mentions
        cb["rating_sum"] += b["rating_sum"]
        cb["pos"] += b["pos"]
        cb["neu"] += b["neu"]
        cb["neg"] += b["neg"]

    dishes_out.sort(key=lambda d: (d["mentions"], d["avg_rating"]), reverse=True)

    cuisine_comparison = []
    for cname in ("Indian", "Chinese", "Italian", "Other"):
        cb = cuisine_buckets.get(cname)
        if not cb or cb["mentions"] == 0:
            continue
        cm = cb["mentions"]
        cp = round((cb["pos"] / cm) * 100)
        cn = round((cb["neg"] / cm) * 100)
        cuisine_comparison.append(
            {
                "cuisine": cname,
                "dish_count": len(cb["dishes"]),
                "mentions": cm,
                "avg_rating": round(cb["rating_sum"] / cm, 2),
                "positive_pct": cp,
                "neutral_pct": max(0, 100 - cp - cn),
                "negative_pct": cn,
            }
        )

    return {
        "dishes": dishes_out,
        "cuisine_comparison": cuisine_comparison,
        "reviews_by_dish": reviews_by_dish,
    }


def _query_filtered_extractions(
    db: Session,
    restaurant_id: int,
    cuisine: Optional[str] = None,
    sentiment: Optional[str] = None,
    attribute: Optional[str] = None,
    min_rating: Optional[float] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    search: Optional[str] = None,
) -> List[tuple]:
    stmt = (
        select(ReviewDishExtraction, Review)
        .join(Review, Review.id == ReviewDishExtraction.review_id)
        .options(joinedload(Review.rating_detail))
        .where(
            ReviewDishExtraction.restaurant_id == restaurant_id,
            Review.quality_status != "Excluded Duplicate",
        )
    )
    if start_date is not None:
        stmt = stmt.where(Review.review_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(Review.review_date <= end_date)
    if sentiment and sentiment != "All":
        stmt = stmt.where(ReviewDishExtraction.sentiment == sentiment)
    if cuisine and cuisine != "All":
        stmt = stmt.where(ReviewDishExtraction.cuisine == cuisine)

    raw_rows = db.execute(stmt.order_by(Review.review_date.desc(), Review.id.desc())).unique().all()
    q = (search or "").strip().lower()

    filtered = []
    for ext, rev in raw_rows:
        rating_val = float(rev.rating_detail.overall_rating) if rev.rating_detail else 3.0
        if min_rating is not None and rating_val < min_rating:
            continue
        if attribute and attribute != "All":
            if attribute not in (ext.attributes or {}):
                continue
        if q and q not in ext.canonical_dish.lower() and q not in ext.matched_text.lower():
            continue
        filtered.append((ext, rev))
    return filtered


def get_menu_dashboard(
    db: Session,
    restaurant: Restaurant,
    cuisine: Optional[str] = None,
    sentiment: Optional[str] = None,
    attribute: Optional[str] = None,
    min_rating: Optional[float] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    search: Optional[str] = None,
) -> Dict[str, Any]:
    """Return full Menu Intelligence dashboard data strictly from PostgreSQL extractions."""
    cfg = load_menu_config()
    min_mentions = int(cfg.get("min_mentions_threshold", 3))
    app_min_pos = int(cfg.get("appreciated_min_positive_pct", 60))
    cmp_min_neg = int(cfg.get("complained_min_negative_pct", 35))
    model_version = str(cfg.get("model_version", "menu-nlp-1.0"))

    lexicon = build_restaurant_lexicon(db, restaurant.id)

    total_reviews = (
        db.scalar(
            select(func.count(Review.id)).where(
                Review.restaurant_id == restaurant.id,
                Review.quality_status != "Excluded Duplicate",
            )
        )
        or 0
    )
    analyzed_reviews = (
        db.scalar(
            select(func.count(MenuReviewState.id)).where(
                MenuReviewState.restaurant_id == restaurant.id
            )
        )
        or 0
    )

    rows = _query_filtered_extractions(
        db=db,
        restaurant_id=restaurant.id,
        cuisine=cuisine,
        sentiment=sentiment,
        attribute=attribute,
        min_rating=min_rating,
        start_date=start_date,
        end_date=end_date,
        search=search,
    )
    agg = _aggregate_dish_rows(rows, lexicon, min_mentions=min_mentions)
    dishes = agg["dishes"]

    qualified = [d for d in dishes if not d["low_data"]]
    appreciated = sorted(
        [d for d in qualified if d["positive_pct"] >= app_min_pos],
        key=lambda d: (d["positive_pct"], d["mentions"]),
        reverse=True,
    )[:6]
    complained = sorted(
        [d for d in qualified if d["negative_pct"] >= cmp_min_neg or d["negative_count"] >= min_mentions],
        key=lambda d: (d["negative_pct"], d["negative_count"]),
        reverse=True,
    )[:6]

    # Recommendations only for non-low-data problem dishes (cached to avoid repeat Groq latency)
    rec_cache_key = (
        "menu_recs",
        str(db.get_bind().url),
        restaurant.id,
        tuple((d["dish_name"], d["mentions"], d["negative_count"]) for d in complained[:5]),
    )
    recs = api_cache.get(rec_cache_key)
    if recs is None:
        recs = generate_dish_recommendations(
            restaurant=restaurant,
            problem_dishes=complained[:5],
            reviews_by_dish=agg["reviews_by_dish"],
        )
        api_cache.set(rec_cache_key, recs, ttl=120.0)

    last_job = db.scalar(
        select(MenuExtractionJob)
        .where(MenuExtractionJob.restaurant_id == restaurant.id)
        .order_by(MenuExtractionJob.id.desc())
    )

    # Strip internal _items before returning
    clean_dishes = [{k: v for k, v in d.items() if k != "_items"} for d in dishes]
    clean_app = [{k: v for k, v in d.items() if k != "_items"} for d in appreciated]
    clean_cmp = [{k: v for k, v in d.items() if k != "_items"} for d in complained]

    return {
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.name,
        "total_reviews": int(total_reviews),
        "analyzed_reviews": int(analyzed_reviews),
        "total_dish_mentions": sum(d["mentions"] for d in clean_dishes),
        "min_mentions_threshold": min_mentions,
        "model_version": model_version,
        "has_structured_menu": bool(lexicon.structured_items),
        "top_dishes": clean_dishes[:20],
        "appreciated_dishes": clean_app,
        "complained_dishes": clean_cmp,
        "cuisine_comparison": agg["cuisine_comparison"],
        "recommendations": recs,
        "last_job": last_job,
    }


def get_dish_detail(
    db: Session,
    restaurant: Restaurant,
    dish_name: str,
    sentiment: Optional[str] = None,
    attribute: Optional[str] = None,
    min_rating: Optional[float] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Optional[Dict[str, Any]]:
    cfg = load_menu_config()
    min_mentions = int(cfg.get("min_mentions_threshold", 3))
    lexicon = build_restaurant_lexicon(db, restaurant.id)

    target_norm = lexicon.resolve_canonical(dish_name) or normalize_phrase(dish_name)
    rows = _query_filtered_extractions(
        db=db,
        restaurant_id=restaurant.id,
        sentiment=sentiment,
        attribute=attribute,
        min_rating=min_rating,
        start_date=start_date,
        end_date=end_date,
    )
    matched_rows = [
        (ext, rev)
        for ext, rev in rows
        if (lexicon.resolve_canonical(ext.canonical_dish) or normalize_phrase(ext.canonical_dish)) == target_norm
    ]
    if not matched_rows:
        return None

    agg = _aggregate_dish_rows(matched_rows, lexicon, min_mentions=min_mentions)
    summary_raw = agg["dishes"][0]
    summary = {k: v for k, v in summary_raw.items() if k != "_items"}

    # Build monthly/date trend
    trend_buckets = defaultdict(lambda: {"mentions": 0, "rating_sum": 0.0, "pos": 0, "neg": 0})
    evidence_reviews = []
    for ext, rev in matched_rows:
        rating_val = float(rev.rating_detail.overall_rating) if rev.rating_detail else 3.0
        period = rev.review_date.strftime("%Y-%m") if rev.review_date else "Unknown"
        tb = trend_buckets[period]
        tb["mentions"] += 1
        tb["rating_sum"] += rating_val
        if ext.sentiment == "Positive":
            tb["pos"] += 1
        elif ext.sentiment == "Negative":
            tb["neg"] += 1

        evidence_reviews.append(
            {
                "review_id": rev.id,
                "review_code": rev.review_code,
                "review_date": rev.review_date,
                "rating": rating_val,
                "dish_sentiment": ext.sentiment,
                "matched_text": ext.matched_text,
                "review_text": clean_display_text(rev.review_text),
                "attributes": ext.attributes or {},
            }
        )

    trend = []
    for period in sorted(trend_buckets.keys()):
        tb = trend_buckets[period]
        m = tb["mentions"]
        trend.append(
            {
                "period": period,
                "mentions": m,
                "avg_rating": round(tb["rating_sum"] / m, 2),
                "positive_pct": round((tb["pos"] / m) * 100),
                "negative_pct": round((tb["neg"] / m) * 100),
            }
        )

    recs = generate_dish_recommendations(
        restaurant=restaurant,
        problem_dishes=[summary] if summary["negative_count"] > 0 else [],
        reviews_by_dish=agg["reviews_by_dish"],
    )

    return {
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.name,
        "summary": summary,
        "trend": trend,
        "recommendations": recs,
        "reviews": evidence_reviews[:40],
    }


def merge_dishes(
    db: Session, restaurant_id: int, source_dish: str, target_dish: str
) -> Dict[str, Any]:
    src_norm = normalize_phrase(source_dish)
    tgt_norm = normalize_phrase(target_dish)
    if not src_norm or not tgt_norm or src_norm == tgt_norm:
        raise ValueError("Source and target dish names must be distinct non-empty dishes.")

    tgt_display = format_dish_display(tgt_norm)
    src_item = db.scalar(
        select(MenuItem).where(
            MenuItem.restaurant_id == restaurant_id,
            func.lower(MenuItem.canonical_name) == src_norm,
        )
    )
    if src_item:
        src_item.merged_into = tgt_norm
    else:
        db.add(
            MenuItem(
                restaurant_id=restaurant_id,
                canonical_name=src_norm,
                cuisine="Other",
                source="nlp_override",
                merged_into=tgt_norm,
            )
        )

    # Update existing extracted rows immediately so dashboard reflects merge at once
    all_exts = db.scalars(
        select(ReviewDishExtraction).where(ReviewDishExtraction.restaurant_id == restaurant_id)
    ).all()
    updated_count = 0
    for ext in all_exts:
        if normalize_phrase(ext.canonical_dish) == src_norm:
            ext.canonical_dish = tgt_display
            updated_count += 1

    db.commit()
    return {"merged": source_dish, "into": tgt_display, "updated_rows": updated_count}


def hide_dish(
    db: Session, restaurant_id: int, dish_name: str, hidden: bool = True
) -> Dict[str, Any]:
    norm = normalize_phrase(dish_name)
    if not norm:
        raise ValueError("Invalid dish name.")
    item = db.scalar(
        select(MenuItem).where(
            MenuItem.restaurant_id == restaurant_id,
            func.lower(MenuItem.canonical_name) == norm,
        )
    )
    if item:
        item.is_hidden = hidden
    else:
        db.add(
            MenuItem(
                restaurant_id=restaurant_id,
                canonical_name=norm,
                cuisine="Other",
                source="nlp_override",
                is_hidden=hidden,
            )
        )
    db.commit()
    return {"dish_name": format_dish_display(norm), "is_hidden": hidden}


def correct_dish_cuisine(
    db: Session, restaurant_id: int, dish_name: str, cuisine: str
) -> Dict[str, Any]:
    norm = normalize_phrase(dish_name)
    if not norm:
        raise ValueError("Invalid dish name.")
    item = db.scalar(
        select(MenuItem).where(
            MenuItem.restaurant_id == restaurant_id,
            func.lower(MenuItem.canonical_name) == norm,
        )
    )
    if item:
        item.cuisine = cuisine
    else:
        db.add(
            MenuItem(
                restaurant_id=restaurant_id,
                canonical_name=norm,
                cuisine=cuisine,
                source="nlp_override",
            )
        )

    all_exts = db.scalars(
        select(ReviewDishExtraction).where(ReviewDishExtraction.restaurant_id == restaurant_id)
    ).all()
    updated_rows = 0
    for ext in all_exts:
        if normalize_phrase(ext.canonical_dish) == norm:
            ext.cuisine = cuisine
            updated_rows += 1
    db.commit()
    return {
        "dish_name": format_dish_display(norm),
        "cuisine": cuisine,
        "updated_rows": updated_rows,
    }


def upsert_structured_menu(
    db: Session, restaurant_id: int, items: List[Dict[str, Any]]
) -> int:
    """Save structured menu items for a restaurant and invalidate extraction cache so next run uses them."""
    db.execute(
        delete(MenuItem).where(
            MenuItem.restaurant_id == restaurant_id,
            MenuItem.source == "structured_menu",
        )
    )
    count = 0
    for row in items:
        name = normalize_phrase(str(row.get("name", "")))
        if not name:
            continue
        cuisine = str(row.get("cuisine") or "Other")
        aliases = [normalize_phrase(a) for a in (row.get("aliases") or []) if normalize_phrase(a)]
        db.add(
            MenuItem(
                restaurant_id=restaurant_id,
                canonical_name=name,
                cuisine=cuisine,
                source="structured_menu",
                aliases=aliases,
            )
        )
        count += 1
    # Clear cached states so next extraction matches strictly against structured menu
    db.execute(delete(MenuReviewState).where(MenuReviewState.restaurant_id == restaurant_id))
    db.commit()
    return count
