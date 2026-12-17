from __future__ import annotations

import asyncio
import importlib.util
import ipaddress
import json
import sys
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings


def _is_loopback_url(url: str) -> bool:
    parsed = urlsplit(url)
    hostname = (parsed.hostname or "").lower()
    if hostname == "localhost":
        return parsed.scheme == "http"
    try:
        return ipaddress.ip_address(hostname).is_loopback and parsed.scheme == "http"
    except ValueError:
        return False


def _check_nli_cache() -> dict[str, Any]:
    sentence_transformers_installed = (
        importlib.util.find_spec("sentence_transformers") is not None
    )
    if not settings.NLI_REVISION:
        detail = "NLI_REVISION is unset; release readiness requires a pinned local model revision."
        if not sentence_transformers_installed:
            detail += " sentence-transformers is also not installed."
        return {
            "status": "not_pinned",
            "model": settings.NLI_MODEL,
            "revision": None,
            "sentence_transformers_installed": sentence_transformers_installed,
            "detail": detail,
        }

    if not sentence_transformers_installed:
        return {
            "status": "unavailable",
            "model": settings.NLI_MODEL,
            "revision": settings.NLI_REVISION,
            "detail": "sentence-transformers is not installed; no download was attempted.",
        }

    try:
        from huggingface_hub import snapshot_download

        path = snapshot_download(
            repo_id=settings.NLI_MODEL,
            revision=settings.NLI_REVISION,
            local_files_only=True,
        )
    except Exception as exc:  # noqa: BLE001 - offline cache check must report any loader failure.
        return {
            "status": "cache_missing",
            "model": settings.NLI_MODEL,
            "revision": settings.NLI_REVISION,
            "detail": f"Pinned NLI weights are not locally cached ({type(exc).__name__}); no download was attempted.",
        }

    return {
        "status": "ready",
        "model": settings.NLI_MODEL,
        "revision": settings.NLI_REVISION,
        "local_path": path,
    }


async def _check_ollama() -> dict[str, Any]:
    base_url = settings.OLLAMA_BASE_URL.rstrip("/")
    if not _is_loopback_url(base_url):
        return {
            "status": "blocked",
            "model": settings.OLLAMA_CHAT_MODEL,
            "detail": "Readiness checks allow only a local loopback Ollama endpoint.",
        }

    timeout = httpx.Timeout(settings.OLLAMA_TIMEOUT_SECONDS)
    async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
        try:
            tags_response = await client.get(f"{base_url}/api/tags")
            tags_response.raise_for_status()
            tags_data = tags_response.json()
        except (httpx.HTTPError, ValueError) as exc:
            return {
                "status": "unavailable",
                "model": settings.OLLAMA_CHAT_MODEL,
                "detail": f"Local Ollama tags endpoint failed ({type(exc).__name__}).",
            }

        installed = {
            str(item.get("name", ""))
            for item in tags_data.get("models", [])
            if isinstance(item, dict)
        }
        if settings.OLLAMA_CHAT_MODEL not in installed:
            return {
                "status": "model_missing",
                "model": settings.OLLAMA_CHAT_MODEL,
                "installed_models": sorted(installed),
                "detail": "Configured chat model is not present in the local Ollama model list.",
            }

        payload = {
            "model": settings.OLLAMA_CHAT_MODEL,
            "stream": False,
            "think": False,
            "format": "json",
            "options": {"temperature": 0, "num_predict": 40},
            "messages": [
                {
                    "role": "system",
                    "content": 'Return only the JSON object {"ready": true}.',
                },
                {"role": "user", "content": "Local structured-inference readiness check."},
            ],
        }
        started = time.perf_counter()
        try:
            response = await client.post(f"{base_url}/api/chat", json=payload)
            response.raise_for_status()
            data = response.json()
            content = data.get("message", {}).get("content", "")
            parsed = json.loads(content)
            if not isinstance(parsed, dict):
                raise TypeError("model response was not a JSON object")
        except (httpx.HTTPError, ValueError, TypeError) as exc:
            return {
                "status": "structured_inference_failed",
                "model": settings.OLLAMA_CHAT_MODEL,
                "detail": f"Local structured inference failed ({type(exc).__name__}).",
            }

        return {
            "status": "ready",
            "model": settings.OLLAMA_CHAT_MODEL,
            "elapsed_seconds": round(time.perf_counter() - started, 3),
            "returned_json": parsed,
        }


async def main() -> int:
    ollama = await _check_ollama()
    nli = _check_nli_cache()
    report = {"ollama": ollama, "nli": nli, "paid_ai_api_calls": 0}
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0 if ollama["status"] == "ready" else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
