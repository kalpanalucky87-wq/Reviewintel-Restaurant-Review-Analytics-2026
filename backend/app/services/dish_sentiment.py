"""Clause-level dish sentiment analyzer handling mixed multi-dish reviews & Hinglish."""

import re
from typing import Any, Dict, List, Optional, Tuple

from app.services.agentic_ai import clean_display_text
from app.services.cuisine_lexicon import load_menu_config
from app.services.nlp_sentiment import NEGATIVE_WORDS, POSITIVE_WORDS

NEGATION_WORDS = {"not", "no", "never", "neither", "nor", "hardly", "barely", "didnt", "wasnt", "werent", "isnt", "arent", "dont", "cant", "couldnt"}
CONTRAST_RE = re.compile(
    r"[.!?;]+|\s+\b(?:but|however|though|although|while|whereas|yet|except|par|lekin|magar)\b\s+",
    re.IGNORECASE,
)
SARCASM_PATTERNS = (
    "yeah right",
    "great way to waste",
    "best way to ruin",
    "never coming back",
    "thanks for ruining",
    "what a joke",
)


def _polarity_sets(cfg: Dict[str, Any]) -> Tuple[set, set]:
    pos = set(POSITIVE_WORDS)
    neg = set(NEGATIVE_WORDS)
    hinglish = cfg.get("hinglish_sentiment") or {}
    pos.update(w.lower() for w in hinglish.get("positive", []))
    neg.update(w.lower() for w in hinglish.get("negative", []))

    for attr_terms in (cfg.get("attribute_keywords") or {}).values():
        pos.update(w.lower() for w in attr_terms.get("positive", []) if " " not in w)
        neg.update(w.lower() for w in attr_terms.get("negative", []) if " " not in w)

    # Disambiguate words that can be neutral food nouns/modifiers or context-dependent
    neg.discard("hard")
    pos.discard("warm")
    return pos, neg


def split_clauses_with_spans(text: str) -> List[Tuple[int, int, str]]:
    """Split review into clauses on sentence boundaries, contrast conjunctions, and sentiment commas."""
    raw_spans: List[Tuple[int, int, str]] = []
    last = 0
    for m in CONTRAST_RE.finditer(text):
        s, e = m.span()
        if s > last:
            raw_spans.append((last, s, text[last:s]))
        last = e
    if last < len(text):
        raw_spans.append((last, len(text), text[last:]))

    cfg = load_menu_config()
    pos_set, neg_set = _polarity_sets(cfg)

    # Further split on commas when both sides carry explicit polarity or mention distinct phrases
    final_spans: List[Tuple[int, int, str]] = []
    for cs, ce, ctext in raw_spans:
        parts = [p for p in re.finditer(r"[^,]+", ctext)]
        if len(parts) <= 1:
            final_spans.append((cs, ce, ctext))
            continue

        # Check whether comma clauses carry distinct sentiments
        part_scores = []
        for pm in parts:
            toks = set(re.findall(r"[a-z']+", pm.group(0).lower()))
            has_sig = bool(toks & (pos_set | neg_set))
            part_scores.append(has_sig)

        if sum(1 for x in part_scores if x) >= 2:
            for pm in parts:
                ps, pe = pm.span()
                final_spans.append((cs + ps, cs + pe, pm.group(0)))
        else:
            final_spans.append((cs, ce, ctext))

    return final_spans


def score_clause_sentiment(
    clause_text: str,
    overall_rating: Optional[float],
    cfg: Dict[str, Any],
) -> Tuple[str, float]:
    """Score sentiment of a single clause with negation, Hinglish, and sarcasm guards."""
    lower = clause_text.lower()
    pos_set, neg_set = _polarity_sets(cfg)

    tokens = re.findall(r"[a-z']+", lower)
    clean_tokens = [t.replace("'", "") for t in tokens]

    pos_score = 0.0
    neg_score = 0.0

    # Check multi-word positive/negative phrases from Hinglish & attributes first
    for attr_terms in (cfg.get("attribute_keywords") or {}).values():
        for phrase in attr_terms.get("positive", []):
            if " " in phrase and phrase in lower:
                pos_score += 1.2
        for phrase in attr_terms.get("negative", []):
            if " " in phrase and phrase in lower:
                neg_score += 1.3

    for i, tok in enumerate(clean_tokens):
        negated = any(clean_tokens[j] in NEGATION_WORDS for j in range(max(0, i - 3), i))
        if tok in pos_set:
            if negated:
                neg_score += 1.2
            else:
                pos_score += 1.0
        elif tok in neg_set:
            if negated:
                pos_score += 0.6
            else:
                neg_score += 1.2

    if any(pat in lower for pat in SARCASM_PATTERNS) and (overall_rating is None or overall_rating <= 2.5):
        neg_score += 2.0

    net = pos_score - neg_score

    # Rating acts as tie-breaker only when clause lacks strong explicit polarity
    if abs(net) < 0.5 and overall_rating is not None:
        if overall_rating >= 4.0:
            net += 0.8
        elif overall_rating <= 2.5:
            net -= 0.8

    if net > 0.3:
        sentiment = "Positive"
    elif net < -0.3:
        sentiment = "Negative"
    else:
        sentiment = "Neutral"

    signal = pos_score + neg_score
    conf = round(min(0.98, 0.58 + 0.1 * signal), 2)
    return sentiment, conf


def analyze_dish_sentiment(
    review_text: str,
    dish_spans: List[Tuple[int, int]],
    overall_rating: Optional[float] = None,
) -> Tuple[str, float, List[str]]:
    """Evaluate dish sentiment strictly across clauses where that dish appears."""
    cleaned = clean_display_text(review_text)
    cfg = load_menu_config()
    clauses = split_clauses_with_spans(cleaned)

    matched_clauses: List[str] = []
    for ds, de in dish_spans:
        for cs, ce, ctext in clauses:
            if not (de <= cs or ds >= ce):
                matched_clauses.append(ctext)

    if not matched_clauses:
        matched_clauses = [cleaned]

    pos_votes = 0
    neg_votes = 0
    confs = []
    for ctext in matched_clauses:
        sent, conf = score_clause_sentiment(ctext, overall_rating, cfg)
        confs.append(conf)
        if sent == "Positive":
            pos_votes += 1
        elif sent == "Negative":
            neg_votes += 1

    if pos_votes > neg_votes:
        final_sent = "Positive"
    elif neg_votes > pos_votes:
        final_sent = "Negative"
    else:
        final_sent = "Neutral"

    avg_conf = round(sum(confs) / len(confs), 2) if confs else 0.6
    return final_sent, avg_conf, matched_clauses
