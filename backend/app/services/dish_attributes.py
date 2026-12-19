"""Configurable attribute analyzer (taste, freshness, portion, quality) at dish level."""

import re
from typing import Any, Dict, List

from app.services.cuisine_lexicon import load_menu_config
from app.services.dish_sentiment import NEGATION_WORDS


def analyze_dish_attributes(
    clause_texts: List[str],
    dish_sentiment: str,
) -> Dict[str, Dict[str, Any]]:
    """
    Detect attribute signals (taste, freshness, portion, quality) within dish clauses.
    Returns mapping of attribute -> {'polarity': ..., 'score': ..., 'terms': [...]}.
    """
    cfg = load_menu_config()
    attr_cfg = cfg.get("attribute_keywords") or {}
    joined = " ".join(clause_texts).lower()
    tokens = [t.replace("'", "") for t in re.findall(r"[a-z']+", joined)]

    results: Dict[str, Dict[str, Any]] = {}
    for attr_name in ("taste", "freshness", "portion", "quality"):
        kw_map = attr_cfg.get(attr_name) or {}
        pos_hits: List[str] = []
        neg_hits: List[str] = []

        # Multi-word attribute phrases
        for phrase in kw_map.get("positive", []):
            if " " in phrase and phrase in joined:
                if f"not {phrase}" in joined:
                    neg_hits.append(f"not {phrase}")
                else:
                    pos_hits.append(phrase)
        for phrase in kw_map.get("negative", []):
            if " " in phrase and phrase in joined:
                neg_hits.append(phrase)

        pos_single = {w for w in kw_map.get("positive", []) if " " not in w}
        neg_single = {w for w in kw_map.get("negative", []) if " " not in w}

        for idx, tok in enumerate(tokens):
            negated = any(tokens[j] in NEGATION_WORDS for j in range(max(0, idx - 3), idx))
            if tok in pos_single:
                if negated:
                    neg_hits.append(f"not {tok}")
                else:
                    pos_hits.append(tok)
            elif tok in neg_single:
                if negated:
                    pos_hits.append(f"not {tok}")
                else:
                    neg_hits.append(tok)

        if not pos_hits and not neg_hits:
            continue

        if len(pos_hits) > len(neg_hits):
            polarity = "positive"
            score = 4.5
        elif len(neg_hits) > len(pos_hits):
            polarity = "negative"
            score = 1.8
        else:
            polarity = "negative" if dish_sentiment == "Negative" else "positive"
            score = 2.5 if polarity == "negative" else 3.8

        results[attr_name] = {
            "polarity": polarity,
            "score": score,
            "terms": list(dict.fromkeys([*pos_hits, *neg_hits]))[:5],
        }

    return results
