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


_LANG_LABELS = {
    "en": "English",
    "ta": "Tamil (தமிழ்)",
    "hi": "Hindi (हिन्दी)",
    "te": "Telugu (తెలుగు)",
    "kn": "Kannada (ಕನ್ನಡ)",
}


def _build_grounded_messages(
    restaurant_name: str,
    question: str,
    evidence: List[Review],
    language: str = "en",
    script_style: str = "native",
    context_summary: str = "",
) -> List[Dict[str, str]]:
    """Format retrieved review rows + live restaurant context into grounded system and user messages."""
    numbered = []
    for rev in evidence:
        rating_val = rev.rating_detail.overall_rating if rev.rating_detail else 3.0
        body = rev.review_text[:600].strip()
        numbered.append(f"[{rev.review_code} | {rating_val:.1f}★ | {rev.sentiment}]: {body}")

    lang_name = _LANG_LABELS.get(language, "English")
    if language != "en" and script_style == "romanized":
        lang_instruction = (
            f" The user wrote in romanized {lang_name} (using English letters, e.g. Tanglish/Hinglish/Telugu-Roman/Kanglish). "
            f"Reply in the SAME romanized {lang_name} style using English letters. "
        )
    elif language != "en":
        lang_instruction = (
            f" Write the entire response in natural, clear {lang_name} script. "
        )
    else:
        lang_instruction = " Write the response in clear, concise English. "

    system_msg = (
        "You are Kalpana, a restaurant analytics assistant for ReviewIntel. "
        "You are fluent in Tamil, Hindi, Telugu, Kannada and English. "
        "Always answer in the language the user used. "
        "Never say that you cannot speak or understand a language, and never refuse because of the language. "
        "If a question is unclear, ask a short clarifying question in the user's language. "
        "Answer using ONLY the real data provided from the backend for the selected restaurant (ratings, review counts, sentiment, competitors, offers, recommendations, trends, and retrieved reviews). "
        "Keep restaurant names, numbers, ratings, percentages, and review codes like [Z-609-001] exact; never translate restaurant names or invent numbers or reviews. "
        "If specific data is missing, say so in the user's language and suggest what to check. "
        "Keep answers short, relevant, and practical, with clear next steps for the restaurant owner."
        + lang_instruction
    )
    context_block = f"\nLive Restaurant Analytics Context:\n{context_summary}\n" if context_summary else ""
    user_msg = (
        f"Restaurant: {restaurant_name}\n"
        f"Owner's Question: {question}\n"
        f"{context_block}\n"
        "Required format (in the user's language):\n"
        "1. Direct Answer: 1-2 short sentences answering the question with exact numbers.\n"
        "2. Key Insights / Recommended Actions: 2-4 practical bullet points citing exact stats or review IDs.\n"
        "3. Next Step: 1 concrete action for the restaurant owner.\n\n"
        "Retrieved Reviews:\n" + ("\n".join(numbered) if numbered else "(No matching review excerpts)")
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
    script_style: str = "native",
    context_summary: str = "",
) -> Optional[str]:
    """Synthesize a grounded answer from retrieved reviews + live context using the configured LLM provider.

    Returns None when disabled, unconfigured, or on timeout/rate-limit/error
    so callers cleanly fall back to deterministic retrieved results.
    """
    if not evidence and not context_summary:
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
    messages = _build_grounded_messages(
        restaurant_name,
        question,
        evidence,
        language=language,
        script_style=script_style,
        context_summary=context_summary,
    )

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


def generate_chat_completion(
    messages: List[Dict[str, str]],
    *,
    temperature: float = 0.5,
    max_tokens: int = 450,
) -> Optional[str]:
    """Run a general chat completion using the configured Groq LLM provider.

    Returns None when disabled, unconfigured, or on timeout/rate-limit/error.
    """
    settings = get_settings()
    provider = (settings.llm_provider or "groq").strip().lower()
    if provider in ("", "none", "disabled", "off") or provider != "groq":
        return None

    api_key = (settings.groq_api_key or "").strip()
    if not api_key:
        return None

    model = (settings.groq_model or "").strip() or "llama-3.1-8b-instant"
    timeout_seconds = float(settings.groq_timeout_seconds)
    reasoning_effort = (settings.groq_reasoning_effort or "").strip().lower()
    clamped_temp = max(0.0, min(1.0, float(temperature)))
    clamped_tokens = max(120, int(max_tokens))

    try:
        if Groq is not None:
            return _call_groq_sdk(
                api_key=api_key,
                model=model,
                messages=messages,
                temperature=clamped_temp,
                max_tokens=clamped_tokens,
                reasoning_effort=reasoning_effort,
                timeout_seconds=timeout_seconds,
            )
        return _call_groq_http(
            api_key=api_key,
            model=model,
            messages=messages,
            temperature=clamped_temp,
            max_tokens=clamped_tokens,
            reasoning_effort=reasoning_effort,
            timeout_seconds=timeout_seconds,
        )
    except Exception as exc:
        logger.warning("Groq chat completion error (%s); using fallback.", type(exc).__name__)
        return None
