from __future__ import annotations

import re

PUBLIC_AI_MODEL_LABEL = "CAVIL AI"
PUBLIC_FALLBACK_UNAVAILABLE_REASON = "AI service temporarily unavailable; using structured fallback."
PUBLIC_FALLBACK_VALIDATION_REASON = "AI output failed validation checks; using structured fallback."
PUBLIC_PLANNER_VALIDATION_REASON = "AI query plan failed validation checks; using structured fallback."
PUBLIC_EVIDENCE_UNAVAILABLE_REASON = "Evidence verification service is temporarily unavailable."

_EXACT_INTERNAL_LABELS = frozenset(
    {
        "qwen3:4b",
        "qwen3",
        "qwen",
        "ollama",
        "cross-encoder/nli-deberta-v3-small",
        "nli-deberta-v3-small",
        "deberta-v3-small",
        "deberta",
    }
)

_MODEL_REPLACEMENTS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"cross-encoder/nli-deberta-v3-small", re.IGNORECASE), PUBLIC_AI_MODEL_LABEL),
    (re.compile(r"nli-deberta-v3-small", re.IGNORECASE), PUBLIC_AI_MODEL_LABEL),
    (re.compile(r"\bdeberta(?:-v\d+(?:-\w+)?)?\b", re.IGNORECASE), PUBLIC_AI_MODEL_LABEL),
    (re.compile(r"\bqwen\d*(?::[a-z0-9._-]+)?\b", re.IGNORECASE), PUBLIC_AI_MODEL_LABEL),
    (re.compile(r"\blocal\s+nli\s+model\b", re.IGNORECASE), "evidence verification service"),
    (re.compile(r"\bollama\b", re.IGNORECASE), "AI service"),
)


def sanitize_public_model_text(text: str | None) -> str | None:
    """Replace internal model/provider identifiers with neutral CAVIL labels."""
    if text is None:
        return None
    stripped = text.strip()
    if stripped.lower() in _EXACT_INTERNAL_LABELS:
        return PUBLIC_AI_MODEL_LABEL

    cleaned = text
    for pattern, replacement in _MODEL_REPLACEMENTS:
        cleaned = pattern.sub(replacement, cleaned)
    return cleaned
