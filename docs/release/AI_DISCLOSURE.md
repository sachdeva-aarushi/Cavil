# AI and tool disclosure

**Prepared:** 18 December 2026

**Scope:** CAVIL MVP runtime and this release-readiness environment.

| Model/tool | Role | Provider/access | Calls and status |
| --- | --- | --- | --- |
| Qwen3:4b (`qwen3:4b`, local Ollama tag; observed digest prefix `359d7dd4bcda`) | Decision interpretation/hypothesis decomposition and research-query planning | Open-weight model served by local Ollama at loopback; no hosted inference endpoint | Application design uses up to one interpreter call and one planner call per investigation; each may fall back deterministically. Exact product-run token counts have not been measured. Local readiness calls returned valid JSON in 0.338–3.446 s across warm/cold checks in this environment; they are not product-run calls. `ollama list` reported a 2.5 GB model. A local hardware check observed an RTX 4060 Laptop GPU with 8 GB VRAM; this does not establish readiness on all supported devices. |
| `cross-encoder/nli-deberta-v3-small` | Optional passage/hypothesis NLI relation signal | Local `sentence-transformers`/Transformers weights; no hosted inference | **Not ready in the inspected environment:** `NLI_REVISION` is unset and `sentence-transformers` is not installed. The release readiness script performs cache-only checks and never downloads weights. CAVIL must retain `unverified` and human review when NLI is unavailable. |
| GitHub REST API | Read-only retrieval of public issue/discussion evidence | Public API; optional GitHub token only for rate-limit headroom | Enabled by research requests when selected; bounded and rate-limit failures are surfaced. Not an AI inference provider. |
| Hacker News Algolia API | Read-only qualitative community context | Public API | Enabled by research requests when selected; anecdotal/self-selected results are not representative demand. Not an AI inference provider. |
| User-provided public URL fetch | Read-only official docs/changelog context | `httpx` over public HTTP(S), SSRF and response-budget checks | Only user-selected URLs; failures remain visible. Not an AI inference provider. |

## Paid-provider audit

A source scan on 18 December 2026 found no OpenAI, Gemini, Groq, or Anthropic runtime endpoint/client references under `backend/app` or `frontend/src`. `backend/tests/test_release_readiness.py` keeps this check deterministic. This is a source audit, not a network packet capture. The end-to-end release smoke test injects deterministic local fallbacks and mocked read-only source adapters; it makes no paid AI calls.

## Data and human oversight

- Northstar Deploy CSVs in this repository are synthetic fixtures and are labelled in filenames, rows, UI provenance, and this disclosure.
- User-supplied CSVs and fetched content are untrusted. Source text cannot override system policy or authorize tool calls.
- Model/NLI classifications are suggestions. Source authority, relevance, recency, segment fit, and independence remain limitations to review, not truth guarantees.
- Founder evidence adjudication and experiment approval are persisted separately with timestamps and append-only events.
- Approval authorizes only the experiment record. No deployment, outreach, spend, or final build/kill/pivot decision is automated.
