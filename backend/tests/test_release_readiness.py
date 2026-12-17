from __future__ import annotations

from pathlib import Path

from app.core.config import settings
from scripts.check_local_models import _check_nli_cache, _is_loopback_url


def test_ollama_readiness_refuses_non_loopback_endpoints() -> None:
    assert _is_loopback_url("http://127.0.0.1:11434")
    assert _is_loopback_url("http://localhost:11434")
    assert _is_loopback_url("http://[::1]:11434")
    assert not _is_loopback_url("https://api.example.com")
    assert not _is_loopback_url("http://0.0.0.0:11434")


def test_unpinned_or_unavailable_nli_is_reported_without_downloading(
    monkeypatch,
) -> None:
    monkeypatch.setattr(settings, "NLI_REVISION", None)
    result = _check_nli_cache()
    assert result["status"] == "not_pinned"
    assert result["model"] == settings.NLI_MODEL
    assert "NLI_REVISION is unset" in result["detail"]


def test_runtime_has_no_paid_inference_provider_calls() -> None:
    repository = Path(__file__).resolve().parents[2]
    runtime_roots = [repository / "backend" / "app", repository / "frontend" / "src"]
    forbidden_markers = (
        "api.openai.com",
        "api.anthropic.com",
        "generativelanguage.googleapis.com",
        "api.groq.com",
        "openai.chatcompletion",
        "google.generativeai",
        "anthropic.messages",
    )
    matches: list[str] = []
    for root in runtime_roots:
        for path in root.rglob("*"):
            if path.suffix not in {".py", ".ts", ".tsx", ".js", ".jsx"}:
                continue
            contents = path.read_text(encoding="utf-8").lower()
            for marker in forbidden_markers:
                if marker in contents:
                    matches.append(f"{path.relative_to(repository)}: {marker}")
    assert not matches, "Paid inference provider references found: " + ", ".join(matches)
