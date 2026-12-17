from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from typing import Any, Protocol


class CrossEncoderProtocol(Protocol):
    def predict(self, pairs: list[list[str]]) -> Any:
        ...


NliLoader = Callable[[str, str | None], CrossEncoderProtocol]


def _lazy_cross_encoder_loader(model_id: str, revision: str | None) -> CrossEncoderProtocol:
    try:
        from sentence_transformers import CrossEncoder
    except Exception as exc:
        raise RuntimeError(
            "sentence-transformers is not installed or could not be imported"
        ) from exc

    kwargs: dict[str, Any] = {}
    if revision:
        kwargs["revision"] = revision
    try:
        return CrossEncoder(model_id, **kwargs)
    except Exception as exc:
        raise RuntimeError(f"Unable to load local NLI model '{model_id}'") from exc


def _get_runtime_label_mapping(model: CrossEncoderProtocol) -> dict[str, str] | None:
    config = getattr(model, "config", None)
    nested = getattr(model, "model", None)
    nested_config = getattr(nested, "config", None)
    for candidate in (config, nested_config):
        if candidate is None:
            continue
        id2label = getattr(candidate, "id2label", None)
        if isinstance(id2label, dict) and id2label:
            normalized: dict[str, str] = {}
            for key, value in id2label.items():
                key_text = str(key)
                if key_text.isdigit():
                    normalized[key_text] = str(value)
                elif key_text.rsplit("-", 1)[-1].isdigit():
                    normalized[key_text.rsplit("-", 1)[-1]] = str(value)
                elif key_text.rsplit("_", 1)[-1].isdigit():
                    normalized[key_text.rsplit("_", 1)[-1]] = str(value)
            if normalized:
                return normalized
        label2id = getattr(candidate, "label2id", None)
        if isinstance(label2id, dict) and label2id:
            inverted: dict[str, str] = {}
            for label, index in label2id.items():
                inverted[str(index)] = str(label)
            if inverted:
                return inverted
    return None


def _semantic_label(raw_label: str) -> str | None:
    label = raw_label.strip().lower().replace("_", "-").replace(" ", "-")
    if "contradiction" in label:
        return "contradiction"
    if "entailment" in label:
        return "entailment"
    if "neutral" in label:
        return "neutral"
    return None


def _softmax(values: Sequence[float]) -> list[float]:
    shifted = [value - max(values) for value in values]
    exp_values = [math.exp(value) for value in shifted]
    denominator = sum(exp_values)
    return [value / denominator for value in exp_values]


def _to_score_row(output: Any, index: int) -> list[float] | None:
    try:
        ndim = getattr(output, "ndim", None)
        if ndim is not None and ndim == 2 or isinstance(output, (list, tuple)) and output and isinstance(output[0], (list, tuple)):
            row = output[index]
        else:
            row = output
        if hasattr(row, "tolist"):
            row = row.tolist()
        if isinstance(row, (int, float)):
            row = [float(row)]
        if not isinstance(row, list):
            row = list(row)
        if not row or not all(isinstance(value, (int, float)) for value in row):
            return None
        return [float(value) for value in row]
    except (AttributeError, IndexError, TypeError, ValueError, OverflowError):
        return None


def verify_nli_pair(
    model: CrossEncoderProtocol,
    model_id: str,
    revision: str | None,
    hypothesis: str,
    passage: str,
) -> dict[str, Any]:
    """Run one local cross-encoder pair and return a transparent verification result."""
    mapping = _get_runtime_label_mapping(model)
    if not mapping:
        return {
            "status": "failed",
            "model_id": model_id,
            "revision": revision,
            "runtime_label_mapping": None,
            "raw_label": None,
            "suggested_relation": "unverified",
            "relation_reason": "NLI model label mapping was unavailable; no relation was inferred.",
        }

    try:
        output = model.predict([[passage, hypothesis]])
    except Exception as exc:  # noqa: BLE001 - model/runtime failures become explicit unverified results.
        return {
            "status": "failed",
            "model_id": model_id,
            "revision": revision,
            "runtime_label_mapping": mapping,
            "raw_label": None,
            "suggested_relation": "unverified",
            "relation_reason": f"NLI inference failed: {type(exc).__name__}.",
        }

    scores = _to_score_row(output, 0)
    if scores is None:
        return {
            "status": "failed",
            "model_id": model_id,
            "revision": revision,
            "runtime_label_mapping": mapping,
            "raw_label": None,
            "suggested_relation": "unverified",
            "relation_reason": "NLI returned an invalid or non-numeric output.",
        }

    probabilities = _softmax(scores)
    winner = max(range(len(probabilities)), key=probabilities.__getitem__)
    raw_label = mapping.get(str(winner))
    semantic = _semantic_label(raw_label or "")
    if semantic is None:
        return {
            "status": "failed",
            "model_id": model_id,
            "revision": revision,
            "runtime_label_mapping": mapping,
            "raw_label": raw_label,
            "suggested_relation": "unverified",
            "relation_reason": "The runtime label mapping could not be mapped to entailment, contradiction, or neutral.",
        }

    top_two = sorted(probabilities, reverse=True)[:2]
    ambiguous = len(top_two) < 2 or top_two[0] - top_two[1] < 0.12
    if ambiguous:
        suggested: str | None = None
        reason = "NLI scores were ambiguous; no relation is suggested and evidence is marked for human review."
        status = "ambiguous"
    else:
        status = "verified"
        suggested = {
            "entailment": "supports",
            "contradiction": "contradicts",
            "neutral": "neutral",
        }[semantic]
        reason = f"Runtime NLI label '{raw_label}' mapped to {suggested}."

    return {
        "status": status,
        "model_id": model_id,
        "revision": revision,
        "runtime_label_mapping": mapping,
        "raw_label": raw_label,
        "suggested_relation": suggested,
        "relation_reason": reason,
    }
