"""Hybrid dish extractor: structured-menu priority + multi-word NLP & cuisine lexicon."""

import re
from typing import Any, Dict, List, Tuple

from rapidfuzz import fuzz

from app.services.agentic_ai import clean_display_text
from app.services.cuisine_lexicon import RestaurantLexicon, format_dish_display, normalize_phrase

# Quality/sentiment modifiers stripped from compound noun phrases so "cold biryani" != separate dish
MODIFIER_NOISE = {
    "good", "bad", "great", "best", "worst", "amazing", "awesome", "nice", "tasty",
    "delicious", "yummy", "fresh", "stale", "cold", "hot", "warm", "lukewarm",
    "spicy", "bland", "oily", "greasy", "salty", "sweet", "sour", "soggy", "crispy",
    "crisp", "tender", "juicy", "dry", "hard", "soft", "overcooked", "undercooked",
    "raw", "burnt", "average", "poor", "ok", "okay", "fine", "decent", "pathetic",
    "horrible", "terrible", "disappointing", "authentic", "expensive", "overpriced",
    "cheap", "small", "large", "big", "less", "more", "extra", "some", "few",
    "ordered", "tried", "loved", "hated", "enjoyed", "tasted", "served", "ate",
    "my", "our", "their", "your", "this", "that", "these", "those", "only", "just",
}


def _compile_phrase_pattern(phrases: List[str]) -> re.Pattern:
    escaped = [re.escape(p) for p in phrases if p]
    if not escaped:
        return re.compile(r"(?!x)x")
    return re.compile(r"\b(" + "|".join(escaped) + r")\b", re.IGNORECASE)


def extract_dishes_from_review(
    review_text: str,
    lexicon: RestaurantLexicon,
) -> List[Dict[str, Any]]:
    """
    Extract canonical dishes and their matched character spans from review text.

    - Uses restaurant structured_menu items first if configured.
    - Otherwise combines longest-match cuisine lexicon + noun-phrase head detection
      with variant canonicalization and non-food filtering.
    """
    cleaned = clean_display_text(review_text)
    if not cleaned:
        return []

    lower = cleaned.lower()
    # 1. Structured menu priority path
    if lexicon.structured_items:
        alias_to_item: Dict[str, Dict[str, Any]] = {}
        phrases: List[str] = []
        for item in lexicon.structured_items:
            canon = item["canonical"]
            alias_to_item[canon] = item
            phrases.append(canon)
            for al in item["aliases"]:
                alias_to_item[al] = item
                phrases.append(al)

        phrases = sorted(set(phrases), key=len, reverse=True)
        pat = _compile_phrase_pattern(phrases)
        found: Dict[str, Dict[str, Any]] = {}
        occupied_spans: List[Tuple[int, int]] = []

        for match in pat.finditer(lower):
            s, e = match.span()
            if any(not (e <= os or s >= oe) for os, oe in occupied_spans):
                continue
            occupied_spans.append((s, e))
            phrase = normalize_phrase(match.group(1))
            target_item = alias_to_item.get(phrase)
            if not target_item:
                continue
            canon = lexicon.resolve_canonical(target_item["canonical"])
            if not canon:
                continue
            entry = found.setdefault(
                canon,
                {
                    "dish_name": format_dish_display(canon),
                    "canonical": canon,
                    "cuisine": target_item.get("cuisine") or lexicon.resolve_cuisine(canon),
                    "matched_text": cleaned[s:e],
                    "spans": [],
                },
            )
            entry["spans"].append((s, e))

        # Fuzzy fallback on individual tokens/bigrams against structured menu items
        if not found:
            words = re.findall(r"[a-z]{4,}", lower)
            candidates = list(words) + [f"{words[i]} {words[i+1]}" for i in range(len(words) - 1)]
            for cand in candidates:
                if cand in lexicon.non_food_stopwords or cand in MODIFIER_NOISE:
                    continue
                for item in lexicon.structured_items:
                    if abs(len(cand.split()) - len(item["canonical"].split())) > 0:
                        continue
                    if fuzz.ratio(cand, item["canonical"]) >= lexicon.fuzzy_threshold:
                        canon = lexicon.resolve_canonical(item["canonical"])
                        if canon and canon not in found:
                            pos = lower.find(cand)
                            span = (pos, pos + len(cand)) if pos >= 0 else (0, len(cleaned))
                            found[canon] = {
                                "dish_name": format_dish_display(canon),
                                "canonical": canon,
                                "cuisine": item["cuisine"],
                                "matched_text": cand,
                                "spans": [span],
                            }
        return list(found.values())

    # 2. Hybrid NLP extraction (longest lexicon match + noun-phrase candidate head extraction)
    occupied: List[Tuple[int, int]] = []
    by_dish: Dict[str, Dict[str, Any]] = {}

    pat = _compile_phrase_pattern(lexicon.match_phrases)
    for match in pat.finditer(lower):
        s, e = match.span()
        if any(not (e <= os or s >= oe) for os, oe in occupied):
            continue
        raw = match.group(1)
        canon = lexicon.resolve_canonical(raw)
        if not canon:
            continue
        occupied.append((s, e))
        entry = by_dish.setdefault(
            canon,
            {
                "dish_name": format_dish_display(canon),
                "canonical": canon,
                "cuisine": lexicon.resolve_cuisine(canon),
                "matched_text": cleaned[s:e],
                "spans": [],
            },
        )
        entry["spans"].append((s, e))

    # Fuzzy scan for typo variants not covered in static dictionary (e.g., "panner", "bryani")
    for m in re.finditer(r"\b([a-z]{4,16})\b", lower):
        s, e = m.span()
        if any(not (e <= os or s >= oe) for os, oe in occupied):
            continue
        tok = m.group(1)
        if tok in lexicon.non_food_stopwords or tok in MODIFIER_NOISE:
            continue
        # Quick heuristic: only attempt fuzzy match if token isn't common English filler
        canon = lexicon.resolve_canonical(tok)
        if canon and canon in lexicon.dish_to_cuisine:
            occupied.append((s, e))
            entry = by_dish.setdefault(
                canon,
                {
                    "dish_name": format_dish_display(canon),
                    "canonical": canon,
                    "cuisine": lexicon.resolve_cuisine(canon),
                    "matched_text": cleaned[s:e],
                    "spans": [],
                },
            )
            entry["spans"].append((s, e))

    # Noun-phrase candidate discovery around configurable food heads for unseen multi-word dishes
    heads = [h for h in lexicon.config.get("noun_phrase_food_heads", []) if h]
    if heads:
        head_re = re.compile(
            r"\b((?:[a-z]{3,14}\s+){1,2}(?:" + "|".join(re.escape(h) for h in heads) + r"))\b",
            re.IGNORECASE,
        )
        for m in head_re.finditer(lower):
            s, e = m.span()
            if any(not (e <= os or s >= oe) for os, oe in occupied):
                continue
            words = m.group(1).lower().split()
            while words and (words[0] in lexicon.non_food_stopwords or words[0] in MODIFIER_NOISE):
                words.pop(0)
            if len(words) < 2:
                continue
            phrase = " ".join(words)
            if any(w in lexicon.non_food_stopwords for w in words):
                continue
            canon = lexicon.resolve_canonical(phrase)
            if not canon:
                continue
            occupied.append((s, e))
            entry = by_dish.setdefault(
                canon,
                {
                    "dish_name": format_dish_display(canon),
                    "canonical": canon,
                    "cuisine": lexicon.resolve_cuisine(canon),
                    "matched_text": phrase,
                    "spans": [],
                },
            )
            entry["spans"].append((s, e))

    return list(by_dish.values())
