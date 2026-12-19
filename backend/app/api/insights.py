from collections import Counter, defaultdict
import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from rapidfuzz import fuzz
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.core.cache import api_cache
from app.db.session import get_db
from app.models import CustomerFeedback, Restaurant, Review, ReviewRating
from app.schemas.review import (
    CompetitorRowOut,
    QualityRecordOut,
    QualitySummaryOut,
    RecommendationListOut,
    RecommendationOut,
)

router = APIRouter(prefix="/api", tags=["Insights"])

ASPECT_ACTIONS = {
    "Food Quality": [
        "Audit dish consistency, freshness, and kitchen temperature checks before plating.",
        "Review portion quality on items cited in low-rated reviews.",
    ],
    "Taste": [
        "Standardize spice levels and seasoning recipes across shifts.",
        "Inspect signature dishes receiving repeated flavor feedback.",
    ],
    "Staff Behaviour": [
        "Coach floor and counter staff on polite, proactive guest communication.",
        "Ensure billing/order-handoff staff handle complaints calmly.",
    ],
    "Waiting Time": [
        "Streamline queue management and kitchen fire pacing during peak hours.",
        "Give waiting guests accurate wait-time estimates upfront.",
    ],
    "Cleanliness": [
        "Increase dining area, table-bussing, and utensil hygiene checks during service.",
        "Audit kitchen and washroom cleanliness logs between rushes.",
    ],
    "Ambience": [
        "Review seating comfort, spacing, and noise/music levels during busy periods.",
        "Check lighting and ventilation across main dining tables.",
    ],
    "Price": [
        "Evaluate portion-to-price value on dishes flagged as overpriced.",
        "Clarify combo or meal inclusions clearly on menus.",
    ],
    "Delivery": [
        "Use leak-proof, heat-retaining packaging for curries, soups, and hot items.",
        "Verify order accuracy before courier dispatch.",
    ],
}


def _resolve_zomato_restaurant(db: Session, restaurant_id: Optional[int]) -> Restaurant:
    if restaurant_id is not None:
        restaurant = db.scalar(
            select(Restaurant).where(
                Restaurant.id == restaurant_id,
                Restaurant.slug.like("zomato-%"),
            )
        )
    else:
        restaurant = db.scalar(
            select(Restaurant)
            .where(Restaurant.slug.like("zomato-%"), Restaurant.name.ilike("Mane Thindi"))
            .order_by(Restaurant.id.asc())
        ) or db.scalar(
            select(Restaurant)
            .where(Restaurant.slug.like("zomato-%"))
            .order_by(Restaurant.id.asc())
        )

    if not restaurant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Restaurant not found in the Zomato dataset.",
        )
    return restaurant


@router.get("/recommendations", response_model=RecommendationListOut)
def get_recommendations(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RecommendationListOut:
    """Derive evidence-backed improvement recommendations from real negative reviews."""
    del current_user
    restaurant = _resolve_zomato_restaurant(db, restaurant_id)
    reviews = (
        db.scalars(
            select(Review)
            .where(
                Review.restaurant_id == restaurant.id,
                Review.quality_status != "Excluded Duplicate",
            )
            .order_by(Review.id.desc())
        )
        .unique()
        .all()
    )

    if not reviews:
        return RecommendationListOut(
            restaurant_name=restaurant.name, total_reviews=0, items=[]
        )

    neg_by_aspect = defaultdict(list)
    for r in reviews:
        if r.sentiment == "Negative":
            for asp in r.aspects or ["Food Quality"]:
                neg_by_aspect[asp].append(r)

    items: List[RecommendationOut] = []
    for asp, neg_list in sorted(
        neg_by_aspect.items(), key=lambda kv: len(kv[1]), reverse=True
    )[:4]:
        cnt = len(neg_list)
        sample = neg_list[0]
        badge = "High Evidence" if cnt >= 5 else "Moderate Evidence"
        tone = "violet" if cnt >= 5 else "teal"
        quote = sample.review_text[:220].strip()
        if len(sample.review_text) > 220:
            quote += "..."
        items.append(
            RecommendationOut(
                id=f"rec-{asp.lower().replace(' ', '-')}",
                title=f"Improve {asp}",
                supporting_count=cnt,
                aspect=asp,
                evidence_badge=badge,
                evidence_tone=tone,
                bullets=ASPECT_ACTIONS.get(
                    asp,
                    [f"Inspect customer complaints mentioning {asp}."],
                ),
                quote=quote,
                quote_id=sample.review_code,
            )
        )

    return RecommendationListOut(
        restaurant_name=restaurant.name,
        total_reviews=len(reviews),
        items=items,
    )


@router.get("/competitors", response_model=List[CompetitorRowOut])
def get_competitors(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[CompetitorRowOut]:
    """Compare the selected restaurant against real Zomato peers in the same area."""
    del current_user
    target = _resolve_zomato_restaurant(db, restaurant_id)
    cache_key = ("competitors", str(db.get_bind().url), target.id)
    cached = api_cache.get(cache_key)
    if cached is not None:
        return cached
    area_prefix = target.region.split(",")[0].strip()

    peer_candidates = db.scalars(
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
    ).all()

    restaurants_to_score = [target] + list(peer_candidates)
    rest_ids = [r.id for r in restaurants_to_score]
    all_revs = (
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
    revs_by_rest: Dict[int, List[Review]] = {rid: [] for rid in rest_ids}
    for rev in all_revs:
        revs_by_rest.setdefault(rev.restaurant_id, []).append(rev)

    rows: List[CompetitorRowOut] = []

    for rest in restaurants_to_score:
        revs = revs_by_rest.get(rest.id, [])
        total = len(revs)
        avg_r = (
            round(
                sum(r.rating_detail.overall_rating if r.rating_detail else 3.0 for r in revs)
                / total,
                1,
            )
            if total
            else 0.0
        )

        def aspect_pos_pct(targets: tuple[str, ...]) -> int:
            matched = [r for r in revs if any(a in (r.aspects or []) for a in targets)]
            if not matched:
                return 0
            pos = sum(1 for r in matched if r.sentiment == "Positive")
            return round((pos / len(matched)) * 100)

        rows.append(
            CompetitorRowOut(
                restaurant_id=rest.id,
                name=rest.name,
                region=rest.region,
                is_self=(rest.id == target.id),
                review_count=total,
                avg_rating=avg_r,
                food_sentiment=aspect_pos_pct(("Food Quality", "Taste")),
                service_sentiment=aspect_pos_pct(("Staff Behaviour",)),
                cleanliness=aspect_pos_pct(("Cleanliness",)),
            )
        )
    api_cache.set(cache_key, rows, ttl=60.0)
    return rows


_PROMO_RE = re.compile(
    r"(https?://|www\.|\b[a-z0-9-]+\.(com|in|net|org)\b|(?:\+91[\s-]?)?[6-9]\d{9}\b|\b(promo\s*code|use\s*code|whatsapp|call\s*now|click\s*here|visit\s*our)\b)",
    re.IGNORECASE,
)
_GIBBERISH_REPEAT_RE = re.compile(r"([a-zA-Z])\1{4,}")
_VOWEL_WORD_RE = re.compile(r"\b[a-z]*[aeiouy][a-z]*\b", re.IGNORECASE)


@router.get("/quality", response_model=QualitySummaryOut)
def get_quality_summary(
    restaurant_id: Optional[int] = Query(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> QualitySummaryOut:
    """Compute comprehensive review quality checks for the selected restaurant."""
    del current_user
    restaurant = _resolve_zomato_restaurant(db, restaurant_id)
    reviews = (
        db.scalars(
            select(Review)
            .options(joinedload(Review.rating_detail))
            .where(Review.restaurant_id == restaurant.id)
            .order_by(Review.id.desc())
        )
        .unique()
        .all()
    )

    active_reviews = [r for r in reviews if r.quality_status != "Excluded Duplicate"]
    total = len(active_reviews)
    excluded_count = len(reviews) - total
    if len(reviews) == 0:
        return QualitySummaryOut(
            total_reviews=0,
            duplicate_matches=0,
            short_generic_flags=0,
            suspicious_flags=0,
            excluded_count=0,
            flagged_count=0,
            corpus_quality_pct=100.0,
            quality_trend_delta=None,
            records=[],
        )

    # Repeat reviewer lookup from CustomerFeedback if present
    fb_rows = db.execute(
        select(CustomerFeedback.review_id, CustomerFeedback.customer_name)
        .where(
            CustomerFeedback.restaurant_id == restaurant.id,
            CustomerFeedback.review_id.is_not(None),
            CustomerFeedback.customer_name.is_not(None),
        )
    ).all()
    reviewer_by_rid = {row[0]: row[1].strip() for row in fb_rows if row[1] and row[1].strip()}
    reviewer_counts = Counter(name.lower() for name in reviewer_by_rid.values())

    # Same-day burst detection
    date_counts = Counter(r.review_date for r in active_reviews if getattr(r, "review_date", None))
    avg_per_day = (total / max(1, len(date_counts))) if date_counts else 0.0
    burst_threshold = max(5, round(avg_per_day * 3.0))

    # Distinct multi-word competitor names in same region (avoid scanning all 12k+ restaurants)
    area_prefix = (restaurant.region or "").split(",")[0].strip()
    peer_stmt = (
        select(Restaurant.name)
        .where(
            Restaurant.slug.like("zomato-%"),
            Restaurant.id != restaurant.id,
        )
    )
    if area_prefix:
        peer_stmt = peer_stmt.where(Restaurant.region.ilike(f"{area_prefix}%"))
    other_names = [
        name.strip().lower()
        for name in db.scalars(peer_stmt.limit(30)).all()
        if name and len(name.strip()) >= 10 and " " in name.strip()
    ]
    self_lower = restaurant.name.lower()
    competitor_names = [n for n in other_names if n not in self_lower]
    competitor_re = (
        re.compile(r"\b(?:" + "|".join(re.escape(n) for n in competitor_names) + r")\b")
        if competitor_names
        else None
    )

    seen_norm: Dict[str, str] = {}
    seen_norms_list: List[tuple] = []  # (norm, word_count, review_code)
    records: List[QualityRecordOut] = []
    categorized_reviews: List[QualityRecordOut] = []
    good_count = 0
    average_count = 0
    bad_count = 0
    suspected_fake_count = 0
    dup_count = 0
    short_count = 0
    suspicious_count = 0
    flagged_active_ids = set()
    flagged_all_ids = set()

    severity_rank = {"High": 3, "Medium": 2, "Low": 1}

    for r in reviews:
        raw_text = r.review_text or ""
        norm = " ".join(raw_text.lower().split())
        words = raw_text.split()
        word_count = len(words)
        alnum_len = len(re.sub(r"[^a-zA-Z0-9]", "", raw_text))
        rating_val = float(r.rating_detail.overall_rating) if r.rating_detail else 3.0

        flags: List[tuple] = []  # (signal, severity, matched_id, similarity, reason)

        # 1. Exact duplicate text
        if norm and norm in seen_norm:
            flags.append((
                "Duplicate Text",
                "High",
                seen_norm[norm],
                "100% match",
                "Exact repeated review text within this restaurant.",
            ))
        else:
            if norm:
                # 2. Near-duplicate text (only for >= 5 words to avoid short-phrase false positives)
                if word_count >= 5:
                    for prev_norm, prev_wc, prev_code in seen_norms_list:
                        if abs(prev_wc - word_count) <= max(3, int(word_count * 0.4)):
                            sim = fuzz.token_set_ratio(norm, prev_norm)
                            if sim >= 88:
                                flags.append((
                                    "Near-Duplicate Text",
                                    "Medium",
                                    prev_code,
                                    f"{int(sim)}% similar",
                                    f"Very similar wording to {prev_code}.",
                                ))
                                break
                seen_norm[norm] = r.review_code
                seen_norms_list.append((norm, word_count, r.review_code))

        # 3. Rating with no text
        if alnum_len < 2:
            flags.append((
                "Rating With No Text",
                "Low",
                "Empty text check",
                "0 words",
                "Rating submitted without written feedback.",
            ))
        # 4. Short review -> Needs detail
        elif word_count <= 4:
            flags.append((
                "Needs detail",
                "Low",
                "Detail check",
                f"{word_count} words",
                "Short but still counted in ratings and sentiment.",
            ))

        # 5. Gibberish / meaningless text
        if alnum_len >= 4 and (_GIBBERISH_REPEAT_RE.search(raw_text) or not _VOWEL_WORD_RE.search(raw_text)):
            flags.append((
                "Gibberish Text",
                "High",
                "Text coherence",
                "Pattern match",
                "Contains repeated characters or non-word gibberish.",
            ))

        # 6. Promotional content, links, phone numbers, or competitor names
        lower_text = raw_text.lower()
        promo_match = _PROMO_RE.search(raw_text)
        comp_match_obj = competitor_re.search(lower_text) if competitor_re else None
        comp_match = comp_match_obj.group(0) if comp_match_obj else None
        if promo_match or comp_match:
            reason = (
                f"Mentions another restaurant ({comp_match})."
                if comp_match
                else "Contains promotional wording, link, or phone number."
            )
            flags.append((
                "Promotional / Spam",
                "High",
                "Spam pattern",
                "Link / promo" if promo_match else "Competitor",
                reason,
            ))

        # 7. Rating & text mismatch
        if (rating_val >= 4.0 and r.sentiment == "Negative") or (rating_val <= 2.0 and r.sentiment == "Positive"):
            flags.append((
                "Rating Mismatch",
                "Medium",
                f"{rating_val:.1f}★ vs {r.sentiment}",
                "Sentiment conflict",
                f"{rating_val:.1f}★ rating conflicts with {r.sentiment.lower()} review text.",
            ))

        # 8. Repeat reviewer
        rev_author = reviewer_by_rid.get(r.id)
        if rev_author and reviewer_counts.get(rev_author.lower(), 0) > 1:
            flags.append((
                "Repeat Reviewer",
                "Medium",
                rev_author,
                f"{reviewer_counts[rev_author.lower()]} posts",
                f"Reviewer '{rev_author}' posted multiple reviews for this restaurant.",
            ))

        # 9. Same-day burst
        r_date = getattr(r, "review_date", None)
        if r_date and date_counts.get(r_date, 0) >= burst_threshold:
            flags.append((
                "Same-Day Burst",
                "Medium",
                str(r_date),
                f"{date_counts[r_date]} on {r_date}",
                f"Unusual spike of {date_counts[r_date]} reviews on {r_date}.",
            ))

        is_suspected_fake = (
            r.quality_status in ("Suspicious", "Excluded Duplicate")
            or any(
                f[0] in (
                    "Duplicate Text",
                    "Near-Duplicate Text",
                    "Gibberish Text",
                    "Promotional / Spam",
                    "Rating Mismatch",
                    "Repeat Reviewer",
                    "Same-Day Burst",
                )
                for f in flags
            )
        )

        if is_suspected_fake:
            rev_category = "Suspected Fake"
            suspected_fake_count += 1
        elif rating_val >= 4.0:
            rev_category = "Good"
            good_count += 1
        elif rating_val > 2.5:
            rev_category = "Average"
            average_count += 1
        else:
            rev_category = "Bad"
            bad_count += 1

        cat_reasons = [f[4] for f in flags] if flags else (
            [f"Marked as {r.quality_status}."] if r.quality_status in ("Suspicious", "Excluded Duplicate") else []
        )
        categorized_reviews.append(
            QualityRecordOut(
                db_id=r.id,
                id=r.review_code,
                text=raw_text[:240],
                full_text=raw_text,
                signal=flags[0][0] if flags else rev_category,
                severity=flags[0][1] if flags else "Low",
                reasons=cat_reasons,
                matched_id=flags[0][2] if flags else "",
                similarity=flags[0][3] if flags else "",
                notes=cat_reasons[0] if cat_reasons else f"{rating_val:.1f}★ {rev_category} review",
                status=r.quality_status,
                review_date=str(r_date) if r_date else None,
                rating=round(rating_val, 1),
                category=rev_category,
            )
        )

        if flags or r.quality_status in ("Excluded Duplicate", "Suspicious", "Marked Authentic"):
            if not flags:
                # Manually moderated review with no automatic flags
                primary_sig = "Manual Review"
                top_sev = "Medium" if r.quality_status == "Suspicious" else "Low"
                matched_id = r.quality_status
                similarity = "Moderator decision"
                notes = f"Manually marked as {r.quality_status}."
                reasons = [notes]
            else:
                flags.sort(key=lambda f: severity_rank.get(f[1], 1), reverse=True)
                primary_sig, top_sev, matched_id, similarity, notes = flags[0]
                reasons = [f[4] for f in flags]

                if any(f[0] in ("Duplicate Text", "Near-Duplicate Text") for f in flags):
                    dup_count += 1
                if any(f[0] == "Needs detail" for f in flags):
                    short_count += 1
                if any(f[0] in ("Gibberish Text", "Promotional / Spam", "Rating Mismatch", "Repeat Reviewer", "Same-Day Burst") for f in flags):
                    suspicious_count += 1

                flagged_all_ids.add(r.id)
                if r.quality_status != "Excluded Duplicate":
                    flagged_active_ids.add(r.id)

            records.append(
                QualityRecordOut(
                    db_id=r.id,
                    id=r.review_code,
                    text=raw_text[:240],
                    full_text=raw_text,
                    signal=primary_sig,
                    severity=top_sev,
                    reasons=reasons,
                    matched_id=matched_id,
                    similarity=similarity,
                    notes=notes,
                    status=r.quality_status,
                    review_date=str(r_date) if r_date else None,
                    rating=round(rating_val, 1),
                )
            )

    flagged_active_count = len(flagged_active_ids)
    quality_pct = (
        round(max(0.0, ((total - flagged_active_count) / total) * 100.0), 1)
        if total > 0
        else 100.0
    )

    # Monthly quality trend delta (current month vs previous month)
    quality_trend_delta: Optional[float] = None
    month_buckets: Dict[str, List[int]] = defaultdict(lambda: [0, 0])  # [total, flagged]
    for r in active_reviews:
        r_date = getattr(r, "review_date", None)
        if not r_date:
            continue
        mk = r_date.strftime("%Y-%m")
        month_buckets[mk][0] += 1
        if r.id in flagged_active_ids:
            month_buckets[mk][1] += 1
    sorted_months = sorted(month_buckets.keys())
    if len(sorted_months) >= 2:
        curr_t, curr_f = month_buckets[sorted_months[-1]]
        prev_t, prev_f = month_buckets[sorted_months[-2]]
        if curr_t > 0 and prev_t > 0:
            curr_q = ((curr_t - curr_f) / curr_t) * 100.0
            prev_q = ((prev_t - prev_f) / prev_t) * 100.0
            quality_trend_delta = round(curr_q - prev_q, 1)

    return QualitySummaryOut(
        total_reviews=total,
        duplicate_matches=dup_count,
        short_generic_flags=short_count,
        suspicious_flags=suspicious_count,
        excluded_count=excluded_count,
        flagged_count=len(flagged_all_ids),
        good_count=good_count,
        average_count=average_count,
        bad_count=bad_count,
        suspected_fake_count=suspected_fake_count,
        corpus_quality_pct=quality_pct,
        quality_trend_delta=quality_trend_delta,
        records=records[:200],
        categorized_reviews=categorized_reviews[:200],
    )
