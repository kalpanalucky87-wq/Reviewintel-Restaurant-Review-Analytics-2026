"""Ambience & Spot Analyzer: Good vs Bad breakdown and grounded Ambience Q&A agent."""

from collections import defaultdict
from datetime import date
import re
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import Restaurant, Review
from app.services.review_metrics import scoped_review_filters

CLAUSE_SPLIT_RE = re.compile(r"(?:[.!?;]+|\s+\bbut\b\s+|\s+\bhowever\b\s+|\s+\balthough\b\s+|\n+)", re.I)

# Environment aspects (food and price are intentionally excluded)
ASPECT_RULES: List[Tuple[str, re.Pattern]] = [
    ("Lighting", re.compile(r"\b(lighting|lights?|well[- ]lit|dim|dimly|dark|bright|glow|chandelier|lamp)\b", re.I)),
    ("Seating Comfort", re.compile(r"\b(seating|seats?|chairs?|sofa|booth|booths|cushioned|comfortable|uncomfortable|legroom)\b", re.I)),
    ("Cleanliness", re.compile(r"\b(clean|cleanliness|spotless|neat|tidy|hygienic|unhygienic|dirty|filthy|messy|sticky|stain|stains|dusty|flies|cockroach|litter|sanitary|washroom|toilet|restroom|bathroom)\b", re.I)),
    ("Noise", re.compile(r"\b(noise|noisy|loud|deafening|peaceful|quiet|calm|echo|music)\b", re.I)),
    ("Decor", re.compile(r"\b(decor|interior|interiors|aesthetic|instagrammable|photogenic|photo|photos|vibe|ambience|ambiance|theme|wall art|plants|cozy|cosy)\b", re.I)),
    ("View", re.compile(r"\b(view|scenic|overlooking|lake view|garden view|street view)\b", re.I)),
    ("Space", re.compile(r"\b(spacious|roomy|airy|cramped|congested|crowded|narrow|tight space|suffocating)\b", re.I)),
    ("Smell", re.compile(r"\b(smell|smelly|odour|odor|stinky|foul|fresh air|smoky)\b", re.I)),
    ("Heat / Temperature", re.compile(r"\b(ac|air conditioning|ventilation|ventilated|stuffy|humid|sweaty|fan|cooling|too hot|very hot|warm inside)\b", re.I)),
]

SPOT_RULES: List[Tuple[str, re.Pattern]] = [
    ("Window seats", re.compile(r"\b(window seats?|by the window|near (?:the )?window|window table|window side)\b", re.I)),
    ("Outdoor / Patio", re.compile(r"\b(outdoor|patio|garden|terrace|open air|courtyard|outside seating)\b", re.I)),
    ("Rooftop", re.compile(r"\b(rooftop|roof top)\b", re.I)),
    ("Indoor / Main Hall", re.compile(r"\b(indoor|dining hall|main hall|inside seating|downstairs|upstairs)\b", re.I)),
    ("Family / Booths", re.compile(r"\b(family section|family area|booths?|corner table|private area)\b", re.I)),
    ("Washroom", re.compile(r"\b(washrooms?|toilets?|restrooms?|bathrooms?|loo|urinals?)\b", re.I)),
    ("Parking / Entrance", re.compile(r"\b(parking|valet|entrance|doorway|stairs)\b", re.I)),
]

CLEANLINESS_AREA_RULES: List[Tuple[str, re.Pattern]] = [
    ("Tables", re.compile(r"\b(tables?|tabletop|napkins?|cutlery)\b", re.I)),
    ("Floors", re.compile(r"\b(floors?|ground|carpet)\b", re.I)),
    ("Washrooms", re.compile(r"\b(washrooms?|toilets?|restrooms?|bathrooms?|loo|sink)\b", re.I)),
    ("Kitchen", re.compile(r"\b(kitchen|cooking area)\b", re.I)),
]

POS_ENV_RE = re.compile(
    r"\b(love|loved|great|good|nice|awesome|amazing|excellent|clean|spotless|neat|tidy|hygienic|cozy|cosy|comfortable|spacious|roomy|airy|bright|well[- ]lit|peaceful|quiet|calm|aesthetic|instagrammable|photogenic|pleasant|refreshing|beautiful|pretty|inviting|scenic)\b",
    re.I,
)
NEG_ENV_RE = re.compile(
    r"\b(dirty|filthy|messy|sticky|stinky|foul|smelly|smell|odour|odor|noisy|loud|deafening|cramped|congested|suffocating|stuffy|humid|sweaty|dim|dark|dull|uncomfortable|broken|cracked|no ac|not working|poor|bad|worst|terrible|horrible|stained|stains|dusty|flies|cockroach|crowded|unhygienic|smoky|too hot|very hot)\b",
    re.I,
)

FOOD_OR_PRICE_ONLY_RE = re.compile(
    r"\b(dosa|idli|sambar|biryani|curry|pizza|pasta|noodles|coffee|tea|food|taste|spicy|sweet|salty|oily|bland|price|expensive|overpriced|cost|bill|rupees|portion|quantity)\b",
    re.I,
)


def _classify_clause_sentiment(clause: str, review_sentiment: str) -> Optional[str]:
    has_pos = bool(POS_ENV_RE.search(clause))
    has_neg = bool(NEG_ENV_RE.search(clause))
    if has_neg and not has_pos:
        return "Negative"
    if has_pos and not has_neg:
        return "Positive"
    if has_pos and has_neg:
        return "Negative"  # e.g. "nice but dirty" -> if same clause, err on negative
    if review_sentiment in ("Positive", "Negative"):
        return review_sentiment
    return None


def _extract_environment_mentions(reviews: List[Review]) -> List[Dict[str, Any]]:
    mentions: List[Dict[str, Any]] = []
    for r in reviews:
        text = (r.review_text or "").strip()
        if not text:
            continue
        r_date = getattr(r, "review_date", None)
        rating_val = round(float(r.rating_detail.overall_rating), 1) if r.rating_detail else 3.0
        clauses = [c.strip() for c in CLAUSE_SPLIT_RE.split(text) if c and c.strip()]

        for clause in clauses:
            matched_aspects = [name for name, pat in ASPECT_RULES if pat.search(clause)]
            matched_spots = [name for name, pat in SPOT_RULES if pat.search(clause)]
            matched_clean = [name for name, pat in CLEANLINESS_AREA_RULES if pat.search(clause)]

            if not matched_aspects and not matched_spots and not matched_clean:
                continue

            # Ignore pure food/price clauses unless an environment aspect or spot matched
            if not matched_aspects and not matched_spots and FOOD_OR_PRICE_ONLY_RE.search(clause):
                continue

            sent = _classify_clause_sentiment(clause, r.sentiment)
            if not sent:
                continue

            # If a spot is mentioned without an explicit aspect, infer Seating Comfort or Cleanliness
            if matched_spots and not matched_aspects:
                if "Washroom" in matched_spots:
                    matched_aspects.append("Cleanliness")
                else:
                    matched_aspects.append("Seating Comfort")

            mentions.append(
                {
                    "review_id": r.id,
                    "review_code": r.review_code,
                    "review_date": r_date,
                    "rating": rating_val,
                    "sentiment": sent,
                    "quote": clause[:180],
                    "aspects": matched_aspects,
                    "spots": matched_spots,
                    "cleanliness_areas": matched_clean if sent == "Negative" else [],
                }
            )
    return mentions


def analyze_ambience(db: Session, restaurant: Restaurant) -> Dict[str, Any]:
    """Compute Good vs Bad ambience breakdown, per-area comparison, and cleanliness block."""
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
    mentions = _extract_environment_mentions(reviews)

    pos_by_aspect: Dict[str, Dict[str, Any]] = {}
    neg_by_aspect: Dict[str, Dict[str, Any]] = {}

    for m in mentions:
        target = pos_by_aspect if m["sentiment"] == "Positive" else neg_by_aspect
        for asp in m["aspects"]:
            if asp not in target:
                target[asp] = {"aspect": asp, "review_ids": set(), "quotes": []}
            bucket = target[asp]
            if m["review_id"] not in bucket["review_ids"]:
                bucket["review_ids"].add(m["review_id"])
                if len(bucket["quotes"]) < 2:
                    bucket["quotes"].append(
                        {
                            "review_id": m["review_id"],
                            "review_code": m["review_code"],
                            "quote": m["quote"],
                            "rating": m["rating"],
                            "review_date": m["review_date"].isoformat() if m["review_date"] else None,
                        }
                    )

    def _serialize_aspect_buckets(bmap: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
        rows = [
            {
                "aspect": asp,
                "count": len(data["review_ids"]),
                "review_ids": sorted(data["review_ids"]),
                "quotes": data["quotes"],
            }
            for asp, data in bmap.items()
        ]
        rows.sort(key=lambda x: (-x["count"], x["aspect"]))
        return rows

    likes = _serialize_aspect_buckets(pos_by_aspect)
    dislikes = _serialize_aspect_buckets(neg_by_aspect)

    # Per-area comparison (all known spots; unmentioned spots get "No feedback yet")
    spot_stats: Dict[str, Dict[str, Any]] = {
        name: {"pos_ids": set(), "neg_ids": set(), "quotes": []}
        for name, _ in SPOT_RULES
    }
    for m in mentions:
        for sp in m["spots"]:
            st = spot_stats[sp]
            if m["sentiment"] == "Positive":
                st["pos_ids"].add(m["review_id"])
            else:
                st["neg_ids"].add(m["review_id"])
            if len(st["quotes"]) < 2:
                st["quotes"].append(
                    {
                        "review_id": m["review_id"],
                        "review_code": m["review_code"],
                        "sentiment": m["sentiment"],
                        "quote": m["quote"],
                    }
                )

    areas = []
    for name, _ in SPOT_RULES:
        st = spot_stats[name]
        pos_c = len(st["pos_ids"])
        neg_c = len(st["neg_ids"])
        tot = pos_c + neg_c
        if tot == 0:
            label = "No feedback yet"
        elif pos_c > neg_c and (pos_c / tot) >= 0.65:
            label = "Customers love it"
        elif neg_c > pos_c and (neg_c / tot) >= 0.55:
            label = "Needs attention"
        else:
            label = "Mixed"
        areas.append(
            {
                "area": name,
                "positive_count": pos_c,
                "negative_count": neg_c,
                "total": tot,
                "label": label,
                "review_ids": sorted(st["pos_ids"] | st["neg_ids"]),
                "quotes": st["quotes"],
            }
        )
    areas.sort(key=lambda a: (-a["total"], a["area"]))

    # Cleanliness block: Tables, Floors, Washrooms, Kitchen
    clean_stats: Dict[str, Dict[str, Any]] = {
        name: {"review_ids": set(), "dates": [], "quotes": []}
        for name, _ in CLEANLINESS_AREA_RULES
    }
    for m in mentions:
        if m["sentiment"] != "Negative":
            continue
        for ca in m["cleanliness_areas"]:
            cs = clean_stats[ca]
            cs["review_ids"].add(m["review_id"])
            if m["review_date"]:
                cs["dates"].append(m["review_date"])
            if len(cs["quotes"]) < 2:
                cs["quotes"].append(
                    {
                        "review_id": m["review_id"],
                        "review_code": m["review_code"],
                        "quote": m["quote"],
                    }
                )

    cleanliness_block = []
    for name, _ in CLEANLINESS_AREA_RULES:
        cs = clean_stats[name]
        latest = max(cs["dates"]).isoformat() if cs["dates"] else None
        cleanliness_block.append(
            {
                "area": name,
                "complaint_count": len(cs["review_ids"]),
                "latest_date": latest,
                "review_ids": sorted(cs["review_ids"]),
                "quotes": cs["quotes"],
            }
        )

    return {
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.short_name or restaurant.name,
        "total_reviews": len(reviews),
        "total_environment_mentions": len({m["review_id"] for m in mentions}),
        "likes": likes,
        "dislikes": dislikes,
        "areas": areas,
        "cleanliness": cleanliness_block,
    }


def is_ambience_question(question: str) -> bool:
    q = (question or "").lower()
    return bool(
        re.search(
            r"\b(ambience|ambiance|spot|spots|seating|seat|seats|window|patio|rooftop|outdoor|indoor|booth|washroom|toilet|restroom|clean|cleanliness|dirty|lighting|dim|bright|noise|noisy|loud|quiet|decor|photo|photos|instagrammable|dull|uncomfortable|spacious|cramped|smell|ventilation|ac|environment)\b",
            q,
        )
    )


def _classify_ambience_intent(question: str, history: Optional[List[Dict[str, str]]] = None) -> Tuple[str, Optional[str]]:
    q = (question or "").strip().lower()

    # Check if follow-up mentions a specific spot/aspect
    spot_focus = None
    for name, pat in SPOT_RULES:
        if pat.search(q):
            spot_focus = name
            break
    if not spot_focus:
        for name, pat in ASPECT_RULES:
            if pat.search(q):
                spot_focus = name
                break

    if re.search(r"\b(like most|best spot|favorite|favourite|popular spot|best area)\b", q):
        return "best_spot", spot_focus
    if re.search(r"\b(dislike|worst spot|worst area|avoid|complain.*spot)\b", q):
        return "worst_spot", spot_focus
    if re.search(r"\b(clean|cleanliness|dirty|washroom|toilet|restroom|hygien|tables?)\b", q):
        return "cleanliness", spot_focus
    if re.search(r"\b(photo|photos|instagram|photogenic|selfie|aesthetic|attractive)\b", q):
        return "photo_worthy", spot_focus
    if re.search(r"\b(dull|uncomfortable|cramped|stuffy|boring)\b", q):
        return "dull_uncomfortable", spot_focus
    if re.search(r"\b(fix first|improve first|priority|top issue|start with)\b", q):
        return "improve_first", spot_focus
    if re.search(r"\b(over time|improving|trend|getting better|worse)\b", q):
        return "trend", spot_focus
    if re.search(r"\b(appreciate most|love most|best about.*environment)\b", q):
        return "appreciate_most", spot_focus
    if re.search(r"\b(lighting|light|dim|dark|bright)\b", q):
        return "lighting", spot_focus
    if re.search(r"\b(noise|noisy|loud|quiet|music)\b", q):
        return "noise", spot_focus
    if re.search(r"\b(comfort|seating|seat|chair|space)\b", q):
        return "comfort", spot_focus
    if re.search(r"\b(compare|vs|versus|better than)\b", q):
        return "comparison", spot_focus

    # Follow-up inheritance (e.g. "and what about the washroom?")
    if history and spot_focus:
        return "spot_followup", spot_focus
    if history:
        for turn in reversed(history):
            prev_q = (turn.get("question") or turn.get("content") or "").lower()
            if prev_q and prev_q != q:
                prev_intent, _ = _classify_ambience_intent(prev_q, None)
                return prev_intent, spot_focus

    return "general_ambience", spot_focus


def answer_ambience_question(
    db: Session,
    restaurant: Restaurant,
    question: str,
    history: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """Answer an ambience question strictly from matching review mentions for the restaurant."""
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
    mentions = _extract_environment_mentions(reviews)
    analysis = analyze_ambience(db, restaurant)
    intent, spot_focus = _classify_ambience_intent(question, history)

    # Filter mentions based on intent + spot_focus
    matched: List[Dict[str, Any]] = []
    if spot_focus:
        matched = [
            m
            for m in mentions
            if spot_focus in m["spots"] or spot_focus in m["aspects"]
        ]
    elif intent == "best_spot":
        matched = [m for m in mentions if m["spots"] and m["sentiment"] == "Positive"]
        if not matched:
            matched = [m for m in mentions if m["sentiment"] == "Positive"]
    elif intent == "worst_spot":
        matched = [m for m in mentions if m["spots"] and m["sentiment"] == "Negative"]
        if not matched:
            matched = [m for m in mentions if m["sentiment"] == "Negative"]
    elif intent == "cleanliness":
        matched = [
            m
            for m in mentions
            if "Cleanliness" in m["aspects"] or "Washroom" in m["spots"] or m["cleanliness_areas"]
        ]
    elif intent == "photo_worthy":
        matched = [
            m
            for m in mentions
            if any(a in m["aspects"] for a in ("Decor", "View", "Lighting"))
            or any(s in m["spots"] for s in ("Window seats", "Outdoor / Patio", "Rooftop"))
        ]
    elif intent == "dull_uncomfortable":
        matched = [
            m
            for m in mentions
            if m["sentiment"] == "Negative"
            and any(a in m["aspects"] for a in ("Seating Comfort", "Lighting", "Decor", "Space", "Heat / Temperature"))
        ]
    elif intent == "lighting":
        matched = [m for m in mentions if "Lighting" in m["aspects"]]
    elif intent == "noise":
        matched = [m for m in mentions if "Noise" in m["aspects"]]
    elif intent == "comfort":
        matched = [m for m in mentions if any(a in m["aspects"] for a in ("Seating Comfort", "Space"))]
    elif intent == "improve_first":
        matched = [m for m in mentions if m["sentiment"] == "Negative"]
    elif intent == "appreciate_most":
        matched = [m for m in mentions if m["sentiment"] == "Positive"]
    else:
        matched = list(mentions)

    # Deduplicate by review_id
    dedup_by_id: Dict[int, Dict[str, Any]] = {}
    for m in matched:
        if m["review_id"] not in dedup_by_id:
            dedup_by_id[m["review_id"]] = m
    matched_list = list(dedup_by_id.values())

    pos_count = sum(1 for m in matched_list if m["sentiment"] == "Positive")
    neg_count = sum(1 for m in matched_list if m["sentiment"] == "Negative")
    total_mentions = len(matched_list)
    not_enough_data = total_mentions < 3

    quotes = [
        {
            "review_id": m["review_id"],
            "review_code": m["review_code"],
            "sentiment": m["sentiment"],
            "quote": m["quote"],
            "rating": m["rating"],
            "review_date": m["review_date"].isoformat() if m["review_date"] else None,
        }
        for m in matched_list[:4]
    ]
    review_ids = [m["review_id"] for m in matched_list]

    # Build intent-specific direct_answer & AI suggestion
    if total_mentions == 0:
        subject = spot_focus or "that ambience topic"
        direct_answer = (
            f"Not enough data: no customer reviews for {restaurant.short_name or restaurant.name} "
            f"specifically mention {subject}."
        )
        ai_suggestion = (
            "AI suggestion (not customer feedback): Invite customers to share seating, lighting, or cleanliness "
            "feedback in your public review replies so you can track this area over time."
        )
        suggested_reply = (
            "Thank you for visiting us! We'd love to hear how you found our seating and ambience on your next visit."
        )
    else:
        if intent == "best_spot":
            top_area = next((a for a in analysis["areas"] if a["positive_count"] > 0), None)
            if top_area:
                direct_answer = (
                    f"Customers praise {top_area['area']} most ({top_area['positive_count']} positive vs "
                    f"{top_area['negative_count']} negative mentions)."
                )
            else:
                direct_answer = f"Found {pos_count} positive ambience mentions across {total_mentions} matching reviews."
            ai_suggestion = (
                "AI suggestion (not customer feedback): Highlight your top-rated seating spot in reservation notes "
                "and keep those tables well-maintained during peak hours."
            )
        elif intent == "worst_spot":
            worst_area = next(
                (a for a in sorted(analysis["areas"], key=lambda x: -x["negative_count"]) if a["negative_count"] > 0),
                None,
            )
            if worst_area:
                direct_answer = (
                    f"{worst_area['area']} receives the most negative feedback ({worst_area['negative_count']} negative "
                    f"vs {worst_area['positive_count']} positive mentions)."
                )
            else:
                direct_answer = f"Found {neg_count} negative ambience mentions across {total_mentions} matching reviews."
            ai_suggestion = (
                "AI suggestion (not customer feedback): Inspect this area before each service shift and address the "
                "specific issues quoted below."
            )
        elif intent == "cleanliness":
            direct_answer = (
                f"There are {neg_count} negative and {pos_count} positive cleanliness-related mentions "
                f"across {total_mentions} reviews."
            )
            ai_suggestion = (
                "AI suggestion (not customer feedback): Add a 30-minute table, floor, and washroom check-off log "
                "between rush hours."
            )
        elif intent == "photo_worthy":
            direct_answer = (
                f"Customers mention decor, lighting, or scenic spots in {total_mentions} reviews "
                f"({pos_count} positive, {neg_count} negative)."
            )
            ai_suggestion = (
                "AI suggestion (not customer feedback): Keep warm lighting and clean table framing in your most "
                "photographed corners."
            )
        elif intent == "dull_uncomfortable":
            direct_answer = (
                f"Found {neg_count} complaints mentioning uncomfortable seating, dim/dull decor, crowding, or heat."
            )
            ai_suggestion = (
                "AI suggestion (not customer feedback): Check chair cushions, table spacing, AC cooling, and warm "
                "accent lighting in the affected section."
            )
        elif intent == "improve_first":
            top_dislike = analysis["dislikes"][0] if analysis["dislikes"] else None
            if top_dislike:
                direct_answer = (
                    f"The top ambience complaint is {top_dislike['aspect']} ({top_dislike['count']} customers)."
                )
            else:
                direct_answer = f"Found {neg_count} negative ambience mentions to prioritize."
            ai_suggestion = (
                "AI suggestion (not customer feedback): Start with the highest-count issue first and monitor "
                "follow-up reviews after the fix."
            )
        elif intent == "trend":
            dated = [m for m in matched_list if m["review_date"]]
            if len(dated) >= 2:
                dated.sort(key=lambda x: x["review_date"])
                mid = len(dated) // 2
                first_pos = sum(1 for m in dated[:mid] if m["sentiment"] == "Positive")
                second_pos = sum(1 for m in dated[mid:] if m["sentiment"] == "Positive")
                first_pct = round((first_pos / len(dated[:mid])) * 100)
                second_pct = round((second_pos / len(dated[mid:])) * 100)
                direction = "improving" if second_pct > first_pct else ("declining" if second_pct < first_pct else "steady")
                direct_answer = (
                    f"Ambience sentiment is {direction}: {first_pct}% positive in earlier reviews vs "
                    f"{second_pct}% positive in recent reviews ({total_mentions} total mentions)."
                )
            else:
                direct_answer = f"There are {total_mentions} dated ambience mentions, which is too few to establish a clear trend."
            ai_suggestion = (
                "AI suggestion (not customer feedback): Track ambience mentions monthly after any seating or decor update."
            )
        elif intent == "appreciate_most":
            top_like = analysis["likes"][0] if analysis["likes"] else None
            if top_like:
                direct_answer = (
                    f"Customers appreciate {top_like['aspect']} most ({top_like['count']} positive mentions)."
                )
            else:
                direct_answer = f"Found {pos_count} positive environment mentions."
            ai_suggestion = (
                "AI suggestion (not customer feedback): Feature this strength in your restaurant description and "
                "social posts."
            )
        else:
            subject = spot_focus or "ambience"
            direct_answer = (
                f"Found {total_mentions} customer mentions about {subject} "
                f"({pos_count} positive, {neg_count} negative)."
            )
            ai_suggestion = (
                "AI suggestion (not customer feedback): Reinforce what guests praise and resolve the specific "
                "complaints listed below."
            )

        if neg_count > 0:
            suggested_reply = (
                "We're sorry your experience with our ambience fell short. Thank you for pointing this out — "
                "we're addressing it right away and hope to welcome you back."
            )
        else:
            suggested_reply = (
                "Thank you so much for your kind words about our ambience! We're glad you enjoyed the space "
                "and look forward to welcoming you again."
            )

    return {
        "question": question,
        "intent": intent,
        "area_or_aspect": spot_focus or intent.replace("_", " ").title(),
        "direct_answer": direct_answer,
        "what_customers_said": {
            "total_mentions": total_mentions,
            "positive_count": pos_count,
            "negative_count": neg_count,
            "quotes": quotes,
        },
        "ai_suggestion": ai_suggestion,
        "not_enough_data": not_enough_data,
        "not_enough_data_note": (
            f"Not enough data: only {total_mentions} matching mention(s) found (minimum 3 recommended)."
            if not_enough_data
            else ""
        ),
        "review_ids": review_ids,
        "suggested_reply": suggested_reply,
    }
