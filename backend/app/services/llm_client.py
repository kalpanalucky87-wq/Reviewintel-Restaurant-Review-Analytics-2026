"""Shared provider-aware LLM client for ReviewIntel grounded review synthesis."""

import logging
from typing import Any, Dict, List, Optional

import httpx

from app.core.config import get_settings
from app.models import Review

try:
    from groq import (
        APIConnectionError,
        APIStatusError,
        APITimeoutError,
        BadRequestError,
        Groq,
        RateLimitError,
    )
except ImportError:  # pragma: no cover - fallback if groq package is unavailable
    APIConnectionError = Exception  # type: ignore[assignment,misc]
    APIStatusError = Exception  # type: ignore[assignment,misc]
    APITimeoutError = Exception  # type: ignore[assignment,misc]
    BadRequestError = Exception  # type: ignore[assignment,misc]
    Groq = None  # type: ignore[assignment,misc]
    RateLimitError = Exception  # type: ignore[assignment,misc]

logger = logging.getLogger(__name__)

GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions"


def _build_grounded_messages(
    restaurant_name: str,
    question: str,
    evidence: List[Review],
    language: str = "en",
) -> List[Dict[str, str]]:
    """Format retrieved review rows into grounded system and user messages."""
    numbered = []
    for rev in evidence:
        rating_val = rev.rating_detail.overall_rating if rev.rating_detail else 3.0
        body = rev.review_text[:600].strip()
        numbered.append(f"[{rev.review_code} | {rating_val:.1f}★ | {rev.sentiment}]: {body}")

    lang_instruction = (
        " Reply in the user's language. Write all headings and sentences in simple, natural Kannada (ಕನ್ನಡ) using only the facts from the reviews, keeping review codes like [Z-000001] as-is."
        if language == "kn"
        else " Reply in the user's language."
    )
    system_msg = (
        "You are ReviewIntel, a restaurant operations advisor. "
        "Reply in the user's language. "
        "Answer ONLY this question using ONLY the provided reviews. "
        "Do not write a general summary. Cite review IDs like [Z-000001]. "
        "Mention when reviewers disagree. "
        "If the evidence is weak or does not directly answer the question, say so clearly."
        + lang_instruction
    )
    user_msg = (
        f"Restaurant: {restaurant_name}\n"
        f"Owner's Question: {question}\n\n"
        "Required format:\n"
        "1. Direct Answer: 1-2 sentences directly answering the question.\n"
        "2. Recommended Actions: 3-5 specific bullet points tied to the question, each citing review IDs.\n"
        "3. Quick Win This Week: 1 concrete action to take this week.\n\n"
        "Retrieved Reviews:\n" + "\n".join(numbered)
    )
    return [
        {"role": "system", "content": system_msg},
        {"role": "user", "content": user_msg},
    ]


def _call_groq_sdk(
    *,
    api_key: str,
    model: str,
    messages: List[Dict[str, str]],
    temperature: float,
    max_tokens: int,
    reasoning_effort: str,
    timeout_seconds: float,
) -> Optional[str]:
    """Invoke Groq Chat Completions via the official groq SDK with safe fallbacks."""
    client = Groq(api_key=api_key, timeout=timeout_seconds, max_retries=1)
    kwargs: Dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if reasoning_effort:
        kwargs["reasoning_effort"] = reasoning_effort

    try:
        completion = client.chat.completions.create(**kwargs)
    except BadRequestError as exc:
        if "reasoning_effort" in kwargs and "reasoning_effort" in str(exc).lower():
            kwargs.pop("reasoning_effort", None)
            completion = client.chat.completions.create(**kwargs)
        else:
            raise

    choices = getattr(completion, "choices", None) or []
    if not choices:
        return None
    content = getattr(choices[0].message, "content", None) or ""
    return content.strip() or None


def _call_groq_http(
    *,
    api_key: str,
    model: str,
    messages: List[Dict[str, str]],
    temperature: float,
    max_tokens: int,
    reasoning_effort: str,
    timeout_seconds: float,
) -> Optional[str]:
    """Fallback HTTP call to Groq OpenAI-compatible chat completions endpoint."""
    payload: Dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if reasoning_effort:
        payload["reasoning_effort"] = reasoning_effort

    resp = httpx.post(
        GROQ_CHAT_COMPLETIONS_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=timeout_seconds,
    )
    if resp.status_code == 400 and "reasoning_effort" in payload and "reasoning_effort" in resp.text.lower():
        payload.pop("reasoning_effort", None)
        resp = httpx.post(
            GROQ_CHAT_COMPLETIONS_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=timeout_seconds,
        )

    if resp.status_code == 429:
        logger.warning("Groq rate limit exceeded (HTTP 429); falling back to retrieved results.")
        return None
    if resp.status_code != 200:
        logger.warning("Groq API returned HTTP %s; falling back to retrieved results.", resp.status_code)
        return None

    data = resp.json()
    choices = data.get("choices") or []
    if not choices:
        return None
    content = (choices[0].get("message") or {}).get("content") or ""
    return content.strip() or None


def synthesize_reviews(
    restaurant_name: str,
    question: str,
    evidence: List[Review],
    language: str = "en",
) -> Optional[str]:
    """Synthesize a grounded answer from retrieved reviews using the configured LLM provider.

    Returns None when disabled, unconfigured, empty evidence, or on timeout/rate-limit/error
    so callers cleanly fall back to deterministic retrieved results.
    """
    if not evidence:
        return None

    settings = get_settings()
    provider = (settings.llm_provider or "groq").strip().lower()
    if provider in ("", "none", "disabled", "off"):
        return None
    if provider != "groq":
        logger.warning("Unsupported LLM_PROVIDER=%s; falling back to retrieved results.", provider)
        return None

    api_key = (settings.groq_api_key or "").strip()
    if not api_key:
        return None

    model = (settings.groq_model or "").strip() or "llama-3.1-8b-instant"
    # Keep synthesis temperature in 0.4-0.7 so answers stay grounded yet tailored per question
    temperature = max(0.4, min(0.7, float(settings.groq_temperature)))
    max_tokens = max(500, int(settings.groq_max_tokens))
    reasoning_effort = (settings.groq_reasoning_effort or "").strip().lower()
    timeout_seconds = float(settings.groq_timeout_seconds)
    messages = _build_grounded_messages(restaurant_name, question, evidence, language=language)

    try:
        if Groq is not None:
            return _call_groq_sdk(
                api_key=api_key,
                model=model,
                messages=messages,
                temperature=temperature,
                max_tokens=max_tokens,
                reasoning_effort=reasoning_effort,
                timeout_seconds=timeout_seconds,
            )
        return _call_groq_http(
            api_key=api_key,
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            reasoning_effort=reasoning_effort,
            timeout_seconds=timeout_seconds,
        )
    except (APITimeoutError, httpx.TimeoutException):
        logger.warning(
            "Groq request timed out after %.1fs; falling back to retrieved results.",
            timeout_seconds,
        )
        return None
    except RateLimitError:
        logger.warning("Groq rate limit exceeded; falling back to retrieved results.")
        return None
    except APIStatusError as exc:
        logger.error(
            "Groq API status error (%s): %s; falling back to retrieved results.",
            getattr(exc, "status_code", "unknown"),
            exc,
        )
        return None
    except (APIConnectionError, httpx.HTTPError) as exc:
        logger.warning(
            "Groq connection error (%s); falling back to retrieved results.",
            type(exc).__name__,
        )
        return None
    except Exception as exc:
        logger.warning(
            "Unexpected Groq synthesis error (%s); falling back to retrieved results.",
            type(exc).__name__,
        )
        return None
