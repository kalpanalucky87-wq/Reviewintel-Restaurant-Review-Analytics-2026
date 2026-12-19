"""Customer request detection, classification, grouping, trend, and Done-impact analytics."""

from collections import Counter, defaultdict
from datetime import date, datetime, timezone
import re
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models import (
    CustomerRequestState,
    MenuDishIdea,
    Restaurant,
    Review,
    ReviewDishExtraction,
)
from app.services.cuisine_lexicon import build_restaurant_lexicon, format_dish_display
from app.services.review_metrics import scoped_review_filters

REQUEST_TYPES = [
    "Taste change",
    "New dish request",
    "Quantity or portion",
    "Price or combo",
    "Temperature or freshness",
    "Variety or menu option",
    "Service or timing",
]

# Canonical dish spelling normalization for grouping variations
DISH_ALIASES: Dict[str, str] = {
    "sambhar": "Sambar",
    "sambar": "Sambar",
    "masal dosa": "Masala Dosa",
    "masala dosai": "Masala Dosa",
    "masala dosa": "Masala Dosa",
    "plain dosa": "Plain Dosa",
    "set dosa": "Set Dosa",
    "rava dosa": "Rava Dosa",
    "neer dosa": "Neer Dosa",
    "dosa": "Dosa",
    "dosai": "Dosa",
    "pesarattu": "Pesarattu",
    "idly": "Idli",
    "idli": "Idli",
    "vada": "Vada",
    "wada": "Vada",
    "medu vada": "Medu Vada",
    "biriyani": "Biryani",
    "biryani": "Biryani",
    "dum biryani": "Biryani",
    "chutney": "Chutney",
    "coconut chutney": "Chutney",
    "filter coffee": "Filter Coffee",
    "kaapi": "Filter Coffee",
    "coffee": "Coffee",
    "chai": "Chai",
    "tea": "Tea",
    "paneer": "Paneer",
    "paneer tikka": "Paneer Tikka",
    "paneer butter masala": "Paneer Butter Masala",
    "naan": "Naan",
    "butter naan": "Butter Naan",
    "roti": "Roti",
    "chapati": "Chapati",
    "paratha": "Paratha",
    "parotta": "Parotta",
    "manchurian": "Manchurian",
    "gobi manchurian": "Gobi Manchurian",
    "noodles": "Noodles",
    "fried rice": "Fried Rice",
    "pizza": "Pizza",
    "pasta": "Pasta",
    "burger": "Burger",
    "thali": "Thali",
    "meals": "Meals",
    "gulab jamun": "Gulab Jamun",
    "halwa": "Halwa",
    "rasam": "Rasam",
    "upma": "Upma",
    "pongal": "Pongal",
    "uttapam": "Uttapam",
    "uthappam": "Uttapam",
    "bisi bele bath": "Bisi Bele Bath",
    "ragi mudde": "Ragi Mudde",
    "poori": "Poori",
    "puri": "Poori",
    "chole bhature": "Chole Bhature",
    "pav bhaji": "Pav Bhaji",
    "momos": "Momos",
    "momo": "Momos",
    "soup": "Soup",
    "lassi": "Lassi",
    "curd rice": "Curd Rice",
    "lemon rice": "Lemon Rice",
    "puliyogare": "Puliyogare",
    "pulao": "Pulao",
    "curry": "Curry",
    "gravy": "Gravy",
    "dessert": "Dessert",
    "starter": "Starters",
    "starters": "Starters",
    "appam": "Appam",
    "puttu": "Puttu",
    "kheer": "Kheer",
    "payasam": "Payasam",
}

# Pre-compile phrase rules in priority order
TASTE_DIRECTION_RULES: List[Tuple[re.Pattern, str]] = [
    (re.compile(r"\b(too sweet|very sweet|overly sweet|extra sweet|less sugar|reduce sugar|kammi sakkare|sakkare kammi|meetha kam|sweetness is high)\b", re.I), "less sweet"),
    (re.compile(r"\b(more sweet|needs? more sugar|more sugar|swalpa sweet beku|thoda meetha)\b", re.I), "more sweet"),
    (re.compile(r"\b(too spicy|very spicy|overly spicy|a bit spicy|little spicy|bit spicy|less spicy|reduce spice|less mirchi|mirchi kam|zyada teekha|tumbu khara|khara kammi|too hot|too chilly|too chilli)\b", re.I), "less spicy"),
    (re.compile(r"\b(more spicy|needs? more spice|swalpa spicy beku|zyada spicy|more masala|needs? more masala|extra spicy|thoda teekha|spice beku)\b", re.I), "more spicy"),
    (re.compile(r"\b(too salty|very salty|overly salty|less salt|reduce salt|namak kam|uppu kammi|salt is high)\b", re.I), "less salty"),
    (re.compile(r"\b(more salt|needs? (?:more )?salt|uppu beku|namak kam hai|less salty|lacks salt)\b", re.I), "more salty"),
    (re.compile(r"\b(too oily|very oily|super oily|greasy|excess oil|less oil|reduce oil|tel zyada|tumbu oily|oil kammi|oily)\b", re.I), "less oil"),
    (re.compile(r"\b(bland|tasteless|lacks flavou?r|needs? more flavou?r|more flavou?r|tasteless|no taste|flat taste)\b", re.I), "more flavourful"),
    (re.compile(r"\b(soggy|not crispy|more crispy|crispier|aur crispy|make it crisp)\b", re.I), "crispier"),
    (re.compile(r"\b(too hard|chewy|rubbery|softer|more soft|should be soft)\b", re.I), "softer"),
]

NEW_DISH_CUE_RE = re.compile(
    r"\b(?:should add|please add|pls add|plz add|wish they had|wish you had|need to add|could add|add karo|add maadi|want them to add|try adding|hope they add)\s+([a-zA-Z][a-zA-Z\s]{2,32})",
    re.I,
)
NOT_AVAILABLE_RE = re.compile(
    r"\b([a-zA-Z][a-zA-Z\s]{2,28}?)\s+(?:is|was|were)?\s*(?:not available|unavailable|out of stock|missing|hona chahiye|milna chahiye|chahiye)\b",
    re.I,
)

PORTION_RE = re.compile(
    r"\b(small portion|tiny portion|less quantity|quantity is less|portion is small|more quantity|bigger portion|larger portion|increase (?:the )?(?:quantity|portion)|kam quantity|swalpa jaasti beku|not filling|portion size)\b",
    re.I,
)
PRICE_COMBO_RE = re.compile(
    r"\b(too expensive|overpriced|price is high|cheaper|reduce price|more combos?|add combo|combo option|value for money|paisa vasool nahi|mehenga|budget friendly|better pricing)\b",
    re.I,
)
TEMP_FRESH_RE = re.compile(
    r"\b(served cold|was cold|not hot|serve hot|hotter|lukewarm|thanda|garam chahiye|bisi bisi|not fresh|stale|fresh illa|fresher|serve fresh)\b",
    re.I,
)
VARIETY_RE = re.compile(
    r"\b(more variety|more options|more veg options|vegan option|jain option|gluten free|limited menu|only on weekends|more choices|few options|limited variety)\b",
    re.I,
)
SERVICE_TIMING_RE = re.compile(
    r"\b(faster service|too slow|long wait|waiting time|quicker service|improve service|late delivery|arrive faster|service speed|service can improve|delayed)\b",
    re.I,
)

GENERAL_IMPROVEMENT_RE = re.compile(
    r"\b(would be better if|needs? more|not up to the mark|try to make|can improve|could improve|expected better|adjust maadi|chennagilla|improve)\b",
    re.I,
)

NON_REQUEST_COMPLAINT_RE = re.compile(
    r"^\s*(?:bad experience|worst experience|terrible|horrible|awful|bad|not good|disappointed|pathetic|waste of money|never again)\s*[.!]*\s*$",
    re.I,
)

CLAUSE_SPLIT_RE = re.compile(r"(?:[.!?;]+|\s+\bbut\b\s+|\s+\bhowever\b\s+|\n+)", re.I)

STOP_DISH_WORDS = {
    "it", "this", "that", "more", "some", "new", "few", "extra", "items", "dishes",
    "options", "menu", "food", "something", "anything", "variety", "thing", "things",
}


def _canonicalize_dish(raw: str, lexicon_map: Dict[str, str]) -> Optional[str]:
    cleaned = re.sub(r"[^a-zA-Z\s]", " ", (raw or "").strip().lower())
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned or cleaned in STOP_DISH_WORDS:
        return None
    if cleaned in DISH_ALIASES:
        return DISH_ALIASES[cleaned]
    if cleaned in lexicon_map:
        return lexicon_map[cleaned]
    return format_dish_display(cleaned)


def _find_dish_in_clause(
    clause: str,
    full_text: str,
    review_dishes: List[str],
    lexicon_map: Dict[str, str],
) -> Optional[str]:
    cl_lower = clause.lower()
    # 1. Check aliases in the clause first (longest match)
    for alias in sorted(DISH_ALIASES.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(alias)}\b", cl_lower):
            return DISH_ALIASES[alias]
    # 2. Check restaurant lexicon in clause
    for alias in sorted(lexicon_map.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(alias)}\b", cl_lower):
            return lexicon_map[alias]
    # 3. Check extracted dishes from ReviewDishExtraction for this review
    for d in review_dishes:
        d_norm = _canonicalize_dish(d, lexicon_map)
        if d_norm and d_norm.lower() in cl_lower:
            return d_norm
    # 4. Fallback: if full review mentions a single clear dish (e.g. first sentence names the dish)
    if len(review_dishes) == 1:
        return _canonicalize_dish(review_dishes[0], lexicon_map) or review_dishes[0]
    full_lower = full_text.lower()
    for alias in sorted(DISH_ALIASES.keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(alias)}\b", full_lower):
            return DISH_ALIASES[alias]
    return None


def _extract_requests_from_review(
    review: Review,
    review_dishes: List[str],
    lexicon_map: Dict[str, str],
) -> List[Dict[str, Any]]:
    text = (review.review_text or "").strip()
    if not text or NON_REQUEST_COMPLAINT_RE.match(text):
        return []

    clauses = [c.strip() for c in CLAUSE_SPLIT_RE.split(text) if c and c.strip()]
    found: List[Dict[str, Any]] = []
    seen_keys = set()

    for clause in clauses:
        if NON_REQUEST_COMPLAINT_RE.match(clause):
            continue

        # 1. Taste change rules
        matched_taste = False
        for pattern, direction in TASTE_DIRECTION_RULES:
            if pattern.search(clause):
                dish = _find_dish_in_clause(clause, text, review_dishes, lexicon_map)
                key = ("Taste change", (dish or "").lower(), direction)
                if key not in seen_keys:
                    seen_keys.add(key)
                    found.append(
                        {
                            "request_type": "Taste change",
                            "dish_name": dish,
                            "direction": direction,
                            "quote": clause[:160],
                        }
                    )
                matched_taste = True
                break
        if matched_taste:
            continue

        # 2. New dish request rules
        m_add = NEW_DISH_CUE_RE.search(clause)
        if m_add:
            raw_target = re.split(r"\b(?:to|on|in|for|please|pls|plz|and|with)\b", m_add.group(1), maxsplit=1)[0].strip()
            dish = _canonicalize_dish(raw_target, lexicon_map)
            if dish:
                key = ("New dish request", dish.lower(), "add")
                if key not in seen_keys:
                    seen_keys.add(key)
                    found.append(
                        {
                            "request_type": "New dish request",
                            "dish_name": dish,
                            "direction": "add",
                            "quote": clause[:160],
                        }
                    )
                continue

        m_na = NOT_AVAILABLE_RE.search(clause)
        if m_na:
            raw_target = m_na.group(1).strip()
            # Keep last 1-3 words as candidate dish
            words = [w for w in raw_target.split() if w.lower() not in {"the", "a", "an", "good", "my", "our"}]
            candidate = " ".join(words[-2:]) if words else ""
            dish = _canonicalize_dish(candidate, lexicon_map)
            if dish:
                key = ("New dish request", dish.lower(), "add")
                if key not in seen_keys:
                    seen_keys.add(key)
                    found.append(
                        {
                            "request_type": "New dish request",
                            "dish_name": dish,
                            "direction": "add",
                            "quote": clause[:160],
                        }
                    )
                continue

        # 3. Quantity or portion
        if PORTION_RE.search(clause):
            dish = _find_dish_in_clause(clause, text, review_dishes, lexicon_map)
            key = ("Quantity or portion", (dish or "").lower(), "larger portion")
            if key not in seen_keys:
                seen_keys.add(key)
                found.append(
                    {
                        "request_type": "Quantity or portion",
                        "dish_name": dish,
                        "direction": "larger portion",
                        "quote": clause[:160],
                    }
                )
            continue

        # 4. Price or combo
        if PRICE_COMBO_RE.search(clause):
            dish = _find_dish_in_clause(clause, text, review_dishes, lexicon_map)
            direction = "add combo" if "combo" in clause.lower() else "better value"
            key = ("Price or combo", (dish or "").lower(), direction)
            if key not in seen_keys:
                seen_keys.add(key)
                found.append(
                    {
                        "request_type": "Price or combo",
                        "dish_name": dish,
                        "direction": direction,
                        "quote": clause[:160],
                    }
                )
            continue

        # 5. Temperature or freshness
        if TEMP_FRESH_RE.search(clause):
            dish = _find_dish_in_clause(clause, text, review_dishes, lexicon_map)
            direction = "fresher" if re.search(r"fresh|stale", clause, re.I) else "hotter"
            key = ("Temperature or freshness", (dish or "").lower(), direction)
            if key not in seen_keys:
                seen_keys.add(key)
                found.append(
                    {
                        "request_type": "Temperature or freshness",
                        "dish_name": dish,
                        "direction": direction,
                        "quote": clause[:160],
                    }
                )
            continue

        # 6. Variety or menu option
        if VARIETY_RE.search(clause):
            key = ("Variety or menu option", "", "more variety")
            if key not in seen_keys:
                seen_keys.add(key)
                found.append(
                    {
                        "request_type": "Variety or menu option",
                        "dish_name": None,
                        "direction": "more variety",
                        "quote": clause[:160],
                    }
                )
            continue

        # 7. Service or timing
        if SERVICE_TIMING_RE.search(clause):
            key = ("Service or timing", "", "faster service")
            if key not in seen_keys:
                seen_keys.add(key)
                found.append(
                    {
                        "request_type": "Service or timing",
                        "dish_name": None,
                        "direction": "faster service",
                        "quote": clause[:160],
                    }
                )
            continue

        # 8. General improvement cue with a dish mention
        if GENERAL_IMPROVEMENT_RE.search(clause):
            dish = _find_dish_in_clause(clause, text, review_dishes, lexicon_map)
            if dish:
                key = ("Taste change", dish.lower(), "improve")
                if key not in seen_keys:
                    seen_keys.add(key)
                    found.append(
                        {
                            "request_type": "Taste change",
                            "dish_name": dish,
                            "direction": "improve",
                            "quote": clause[:160],
                        }
                    )

    return found


def _build_plain_title(req_type: str, dish_name: Optional[str], direction: str) -> str:
    dish_label = dish_name or "food"
    if req_type == "Taste change":
        if direction == "improve":
            return f"Improve {dish_label}"
        return f"Make {dish_label} {direction}"
    if req_type == "New dish request":
        return f"Add {dish_name or 'requested dish'} to menu"
    if req_type == "Quantity or portion":
        return f"Increase {dish_name} portion size" if dish_name else "Increase portion size"
    if req_type == "Price or combo":
        if direction == "add combo":
            return f"Add {dish_name} combo option" if dish_name else "Add value combo options"
        return f"Offer better value for {dish_name}" if dish_name else "Improve pricing & value"
    if req_type == "Temperature or freshness":
        if direction == "fresher":
            return f"Serve {dish_label} fresher"
        return f"Serve {dish_label} hotter"
    if req_type == "Variety or menu option":
        return "Add more menu variety & options"
    if req_type == "Service or timing":
        return "Improve service speed & availability"
    return f"Customer request for {dish_label}"


def _build_request_key(req_type: str, dish_name: Optional[str], direction: str) -> str:
    t_slug = re.sub(r"[^a-z0-9]+", "_", req_type.lower()).strip("_")
    d_slug = re.sub(r"[^a-z0-9]+", "_", (dish_name or "general").lower()).strip("_")
    dir_slug = re.sub(r"[^a-z0-9]+", "_", (direction or "general").lower()).strip("_")
    return f"{t_slug}|{d_slug}|{dir_slug}"[:200]


def _compute_done_impact(
    reviews: List[Review],
    dish_name: Optional[str],
    action_date: date,
    lexicon_map: Dict[str, str],
    dish_reviews_by_id: Dict[int, List[str]],
) -> Dict[str, Any]:
    """Compare negative complaints for this dish before vs after action_date."""
    before_total = 0
    before_neg = 0
    before_pos = 0
    after_total = 0
    after_neg = 0
    after_pos = 0

    target_lower = (dish_name or "").lower()
    for r in reviews:
        r_date = getattr(r, "review_date", None)
        if not r_date:
            continue
        if target_lower:
            extracted = [d.lower() for d in dish_reviews_by_id.get(r.id, [])]
            in_extracted = any(target_lower in d or (_canonicalize_dish(d, lexicon_map) or "").lower() == target_lower for d in extracted)
            in_text = target_lower in (r.review_text or "").lower()
            if not (in_extracted or in_text):
                continue

        is_neg = r.sentiment == "Negative" or (r.rating_detail is not None and r.rating_detail.overall_rating <= 2.5)
        is_pos = r.sentiment == "Positive"
        if r_date < action_date:
            before_total += 1
            if is_neg:
                before_neg += 1
            elif is_pos:
                before_pos += 1
        else:
            after_total += 1
            if is_neg:
                after_neg += 1
            elif is_pos:
                after_pos += 1

    target_label = dish_name or "this area"
    if after_total == 0:
        summary = f"Marked Done on {action_date.isoformat()}. {before_neg} complaints recorded before change; no new reviews after this date yet."
    else:
        summary = f"Complaints about {target_label} changed from {before_neg} to {after_neg} after {action_date.isoformat()}."

    return {
        "action_date": action_date.isoformat(),
        "before_total": before_total,
        "before_negative": before_neg,
        "before_positive_pct": round((before_pos / before_total) * 100) if before_total else 0,
        "after_total": after_total,
        "after_negative": after_neg,
        "after_positive_pct": round((after_pos / after_total) * 100) if after_total else 0,
        "summary": summary,
    }


def get_customer_requests(
    db: Session,
    restaurant: Restaurant,
    request_type: Optional[str] = None,
    dish: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    search: Optional[str] = None,
) -> Dict[str, Any]:
    """Detect, classify, group, and enrich customer requests for a restaurant."""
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

    lexicon = build_restaurant_lexicon(db, restaurant.id)
    lexicon_map: Dict[str, str] = {}
    for phrase in getattr(lexicon, "known_phrases", []) or []:
        lexicon_map[phrase.lower()] = format_dish_display(phrase)
    for variant, target in (getattr(lexicon, "variants", {}) or {}).items():
        lexicon_map[variant.lower()] = format_dish_display(target)

    ext_rows = db.execute(
        select(ReviewDishExtraction.review_id, ReviewDishExtraction.canonical_dish)
        .where(ReviewDishExtraction.restaurant_id == restaurant.id)
    ).all()
    dish_reviews_by_id: Dict[int, List[str]] = defaultdict(list)
    dish_mention_counts: Counter = Counter()
    for rid, c_dish in ext_rows:
        disp = _canonicalize_dish(c_dish, lexicon_map) or c_dish
        dish_reviews_by_id[rid].append(disp)
        dish_mention_counts[disp] += 1

    popular_dishes = {d for d, cnt in dish_mention_counts.most_common(5) if cnt >= 3}
    for d, cnt in dish_mention_counts.items():
        if cnt >= 10:
            popular_dishes.add(d)

    # Persisted owner states
    state_rows = db.scalars(
        select(CustomerRequestState).where(CustomerRequestState.restaurant_id == restaurant.id)
    ).all()
    state_by_key = {s.request_key: s for s in state_rows}

    # Date midpoint for rising/falling trend
    dated = [getattr(r, "review_date", None) for r in reviews if getattr(r, "review_date", None)]
    mid_date: Optional[date] = None
    if dated:
        min_d, max_d = min(dated), max(dated)
        if min_d < max_d:
            mid_date = min_d + (max_d - min_d) / 2

    grouped: Dict[str, Dict[str, Any]] = {}
    q_norm = (search or "").strip().lower()
    dish_filter_norm = (dish or "").strip().lower()

    for r in reviews:
        r_date = getattr(r, "review_date", None)
        if start_date and (r_date is None or r_date < start_date):
            continue
        if end_date and (r_date is None or r_date > end_date):
            continue

        extracted = _extract_requests_from_review(
            r, dish_reviews_by_id.get(r.id, []), lexicon_map
        )
        for item in extracted:
            r_type = item["request_type"]
            d_name = item["dish_name"]
            direction = item["direction"]

            if request_type and request_type != "All" and r_type != request_type:
                continue
            if dish_filter_norm and dish_filter_norm != "all":
                if not d_name or d_name.lower() != dish_filter_norm:
                    continue

            req_key = _build_request_key(r_type, d_name, direction)
            plain_title = _build_plain_title(r_type, d_name, direction)

            if q_norm:
                hay = f"{plain_title} {r_type} {d_name or ''} {direction} {item['quote']}".lower()
                if q_norm not in hay:
                    continue

            if req_key not in grouped:
                grouped[req_key] = {
                    "request_key": req_key,
                    "request_type": r_type,
                    "dish_name": d_name,
                    "direction": direction,
                    "title": plain_title,
                    "review_ids_set": set(),
                    "review_ids": [],
                    "review_codes": [],
                    "quotes": [],
                    "recent_count": 0,
                    "previous_count": 0,
                }

            grp = grouped[req_key]
            if r.id not in grp["review_ids_set"]:
                grp["review_ids_set"].add(r.id)
                grp["review_ids"].append(r.id)
                grp["review_codes"].append(r.review_code)
                if len(grp["quotes"]) < 2:
                    grp["quotes"].append(
                        {
                            "review_id": r.id,
                            "review_code": r.review_code,
                            "quote": item["quote"],
                            "rating": round(float(r.rating_detail.overall_rating), 1) if r.rating_detail else 3.0,
                            "review_date": r_date.isoformat() if r_date else None,
                        }
                    )
                if mid_date and r_date:
                    if r_date >= mid_date:
                        grp["recent_count"] += 1
                    else:
                        grp["previous_count"] += 1

    items: List[Dict[str, Any]] = []
    taste_by_dish: Dict[str, Counter] = defaultdict(Counter)
    all_dishes_set = set()

    for req_key, grp in grouped.items():
        cnt = len(grp["review_ids"])
        d_name = grp["dish_name"]
        if d_name:
            all_dishes_set.add(d_name)
        if grp["request_type"] == "Taste change" and d_name:
            taste_by_dish[d_name][grp["direction"]] += cnt

        is_popular = bool(d_name and d_name in popular_dishes)
        if cnt >= 3 or is_popular:
            priority = "High"
        elif cnt == 2:
            priority = "Medium"
        else:
            priority = "Low"

        rec_c = grp["recent_count"]
        prev_c = grp["previous_count"]
        if rec_c > prev_c:
            trend = "rising"
        elif rec_c < prev_c:
            trend = "falling"
        else:
            trend = "steady"

        st = state_by_key.get(req_key)
        status_val = st.status if st else "New"
        owner_note = st.owner_note if st else ""
        action_date = st.action_date if st else None

        impact = None
        if status_val == "Done":
            eff_date = action_date or (st.updated_at.date() if st else date.today())
            impact = _compute_done_impact(reviews, d_name, eff_date, lexicon_map, dish_reviews_by_id)

        items.append(
            {
                "request_key": req_key,
                "request_type": grp["request_type"],
                "dish_name": d_name,
                "direction": grp["direction"],
                "title": grp["title"],
                "customer_count": cnt,
                "priority": priority,
                "trend": trend,
                "recent_count": rec_c,
                "previous_count": prev_c,
                "review_ids": grp["review_ids"],
                "review_codes": grp["review_codes"],
                "quotes": grp["quotes"],
                "status": status_val,
                "owner_note": owner_note or "",
                "action_date": action_date.isoformat() if action_date else None,
                "impact": impact,
            }
        )

    items.sort(key=lambda x: (-x["customer_count"], x["title"]))

    taste_chart = []
    for d_name, dir_counter in sorted(
        taste_by_dish.items(), key=lambda kv: sum(kv[1].values()), reverse=True
    )[:8]:
        taste_chart.append(
            {
                "dish_name": d_name,
                "total": sum(dir_counter.values()),
                "directions": [
                    {"direction": dir_name, "count": c}
                    for dir_name, c in dir_counter.most_common()
                ],
            }
        )

    total_mentions = sum(it["customer_count"] for it in items)
    most_requested_change = items[0]["title"] if items else None
    new_dish_items = [it for it in items if it["request_type"] == "New dish request"]
    most_requested_new_dish = (
        (new_dish_items[0]["dish_name"] or new_dish_items[0]["title"])
        if new_dish_items
        else None
    )
    top_taste_dish = taste_chart[0]["dish_name"] if taste_chart else None
    done_items = [it for it in items if it["status"] == "Done"]

    return {
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.short_name or restaurant.name,
        "summary": {
            "total_requests": total_mentions,
            "unique_requests": len(items),
            "most_requested_change": most_requested_change,
            "most_requested_new_dish": most_requested_new_dish,
            "top_taste_dish": top_taste_dish,
            "done_requests_count": len(done_items),
            "done_customers_helped": sum(it["customer_count"] for it in done_items),
        },
        "items": items,
        "taste_chart": taste_chart,
        "available_dishes": sorted(all_dishes_set),
        "request_types": REQUEST_TYPES,
    }


def upsert_request_state(
    db: Session,
    restaurant_id: int,
    request_key: str,
    status_val: str,
    owner_note: Optional[str] = None,
    action_date: Optional[date] = None,
) -> CustomerRequestState:
    row = db.scalar(
        select(CustomerRequestState).where(
            CustomerRequestState.restaurant_id == restaurant_id,
            CustomerRequestState.request_key == request_key,
        )
    )
    now = datetime.now(timezone.utc)
    if status_val == "Done" and action_date is None:
        action_date = date.today()

    if row:
        row.status = status_val
        row.owner_note = owner_note.strip() if owner_note else None
        row.action_date = action_date
        row.updated_at = now
    else:
        row = CustomerRequestState(
            restaurant_id=restaurant_id,
            request_key=request_key,
            status=status_val,
            owner_note=owner_note.strip() if owner_note else None,
            action_date=action_date,
            created_at=now,
            updated_at=now,
        )
        db.add(row)
    db.commit()
    db.refresh(row)
    return row


def list_dish_ideas(db: Session, restaurant_id: int) -> List[MenuDishIdea]:
    return (
        db.scalars(
            select(MenuDishIdea)
            .where(MenuDishIdea.restaurant_id == restaurant_id)
            .order_by(MenuDishIdea.created_at.desc(), MenuDishIdea.id.desc())
        )
        .all()
    )


def add_dish_idea(
    db: Session,
    restaurant_id: int,
    title: str,
    request_type: str,
    request_key: Optional[str] = None,
    dish_name: Optional[str] = None,
    direction: Optional[str] = None,
    notes: Optional[str] = None,
    support_count: int = 1,
) -> MenuDishIdea:
    if request_key:
        existing = db.scalar(
            select(MenuDishIdea).where(
                MenuDishIdea.restaurant_id == restaurant_id,
                MenuDishIdea.request_key == request_key,
            )
        )
        if existing:
            return existing

    idea = MenuDishIdea(
        restaurant_id=restaurant_id,
        request_key=request_key,
        title=title.strip()[:200],
        request_type=request_type,
        dish_name=dish_name,
        direction=direction,
        notes=notes.strip() if notes else None,
        support_count=max(1, int(support_count)),
        created_at=datetime.now(timezone.utc),
    )
    db.add(idea)
    db.commit()
    db.refresh(idea)
    return idea


def delete_dish_idea(db: Session, idea_id: int) -> bool:
    idea = db.scalar(select(MenuDishIdea).where(MenuDishIdea.id == idea_id))
    if not idea:
        return False
    db.delete(idea)
    db.commit()
    return True
