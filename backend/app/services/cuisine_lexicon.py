"""Configurable cuisine food lexicon, variant canonicalization, and owner overrides."""

import json
from pathlib import Path
import re
from typing import Any, Dict, List, Optional, Tuple

from rapidfuzz import fuzz
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.menu import MenuItem

CONFIG_PATH = Path(__file__).resolve().parents[1] / "core" / "menu_config.json"

_CACHE: Dict[str, Any] = {"mtime": None, "data": None}


def load_menu_config(force_reload: bool = False) -> Dict[str, Any]:
    """Load configurable lexicons, thresholds, and attribute keyword settings from JSON."""
    mtime = CONFIG_PATH.stat().st_mtime
    if force_reload or _CACHE["data"] is None or _CACHE["mtime"] != mtime:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            _CACHE["data"] = json.load(f)
            _CACHE["mtime"] = mtime
    return _CACHE["data"]


def save_menu_config(updates: Dict[str, Any]) -> Dict[str, Any]:
    """Persist threshold or model_version updates cleanly to menu_config.json."""
    cfg = dict(load_menu_config(force_reload=True))
    for key, val in updates.items():
        if val is not None:
            cfg[key] = val
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2)
    return load_menu_config(force_reload=True)


def format_dish_display(name: str) -> str:
    return " ".join(part.capitalize() for part in name.strip().split())


def normalize_phrase(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\s]+", " ", (text or "").lower())
    return re.sub(r"\s+", " ", cleaned).strip()


class RestaurantLexicon:
    """Merged global config lexicon + per-restaurant DB menu items & owner overrides."""

    def __init__(self, config: Dict[str, Any], db_items: List[MenuItem]):
        self.config = config
        self.fuzzy_threshold = int(config.get("fuzzy_match_threshold", 88))
        self.non_food_stopwords = {w.lower() for w in config.get("non_food_stopwords", [])}

        # Build canonical dish -> cuisine map from config
        self.dish_to_cuisine: Dict[str, str] = {}
        self.known_phrases: List[str] = []
        for cuisine, terms in (config.get("cuisine_lexicon") or {}).items():
            for term in terms:
                norm = normalize_phrase(term)
                if norm:
                    self.dish_to_cuisine[norm] = cuisine
                    self.known_phrases.append(norm)

        self.variants: Dict[str, str] = {
            normalize_phrase(k): normalize_phrase(v)
            for k, v in (config.get("spelling_variants") or {}).items()
        }

        self.structured_items: List[Dict[str, Any]] = []
        self.hidden_dishes: set[str] = set()
        self.merge_map: Dict[str, str] = {}
        self.cuisine_overrides: Dict[str, str] = {}

        for row in db_items:
            canon = normalize_phrase(row.canonical_name)
            if not canon:
                continue
            if row.is_hidden:
                self.hidden_dishes.add(canon)
            if row.merged_into:
                target = normalize_phrase(row.merged_into)
                if target:
                    self.merge_map[canon] = target
            if row.cuisine:
                self.cuisine_overrides[canon] = row.cuisine
                if canon not in self.dish_to_cuisine:
                    self.dish_to_cuisine[canon] = row.cuisine
            for alias in row.aliases or []:
                al_norm = normalize_phrase(alias)
                if al_norm:
                    self.variants[al_norm] = normalize_phrase(row.merged_into or canon)
            if row.source == "structured_menu" and not row.is_hidden:
                self.structured_items.append(
                    {
                        "canonical": canon,
                        "cuisine": row.cuisine or self.dish_to_cuisine.get(canon, "Other"),
                        "aliases": [normalize_phrase(a) for a in (row.aliases or []) if normalize_phrase(a)],
                    }
                )
                if canon not in self.known_phrases:
                    self.known_phrases.append(canon)

        # Deduplicate longest first
        self.known_phrases = sorted(set(self.known_phrases), key=len, reverse=True)
        all_matchable = set(self.known_phrases) | set(self.variants.keys())
        self.match_phrases = sorted(all_matchable, key=len, reverse=True)

    def resolve_canonical(self, raw_phrase: str) -> Optional[str]:
        """Normalize spelling variants, plurals, owner merges, and safe fuzzy matches."""
        norm = normalize_phrase(raw_phrase)
        if not norm or norm in self.non_food_stopwords:
            return None

        # Exact or configured variant
        canon = self.variants.get(norm, norm)

        # Plural fallback (only if plural ends in s and base exists)
        if canon not in self.dish_to_cuisine and canon.endswith("s") and len(canon) > 4:
            singular = canon[:-1]
            singular = self.variants.get(singular, singular)
            if singular in self.dish_to_cuisine:
                canon = singular

        # Fuzzy match multi-character typos (len >= 6 avoids short false matches like 'thai' -> 'thali')
        if canon not in self.dish_to_cuisine and len(canon) >= 6:
            best_score = 0.0
            best_target = None
            canon_words = len(canon.split())
            for candidate in self.known_phrases:
                if abs(len(candidate.split()) - canon_words) > 0:
                    continue
                if abs(len(candidate) - len(canon)) > 2:
                    continue
                score = fuzz.ratio(canon, candidate)
                if score >= self.fuzzy_threshold and score > best_score:
                    best_score = score
                    best_target = candidate
            if best_target:
                canon = best_target

        # Apply persisted owner merges iteratively (prevent cycles)
        seen = set()
        while canon in self.merge_map and canon not in seen:
            seen.add(canon)
            canon = self.merge_map[canon]

        if canon in self.hidden_dishes or canon in self.non_food_stopwords:
            return None

        return canon

    def resolve_cuisine(self, canonical_dish: str) -> str:
        norm = normalize_phrase(canonical_dish)
        if norm in self.cuisine_overrides:
            return self.cuisine_overrides[norm]
        if norm in self.dish_to_cuisine:
            return self.dish_to_cuisine[norm]

        words = set(norm.split())
        if words & {"biryani", "dosa", "idli", "vada", "paneer", "tikka", "masala", "naan", "roti", "paratha", "kebab", "dal", "curry", "chaat", "thali", "pulao", "sambar", "chutney"}:
            return "Indian"
        if words & {"manchurian", "schezwan", "hakka", "noodles", "momos", "dumplings", "chilli", "wonton", "thukpa", "lollipop"} or "fried rice" in norm or "spring roll" in norm:
            return "Chinese"
        if words & {"pizza", "pasta", "penne", "alfredo", "arrabbiata", "lasagna", "risotto", "tiramisu", "spaghetti", "ravioli", "bruschetta", "focaccia", "gnocchi"} or "garlic bread" in norm:
            return "Italian"
        return "Other"


def build_restaurant_lexicon(db: Session, restaurant_id: int) -> RestaurantLexicon:
    cfg = load_menu_config()
    items = db.scalars(
        select(MenuItem).where(MenuItem.restaurant_id == restaurant_id)
    ).all()
    return RestaurantLexicon(cfg, items)
