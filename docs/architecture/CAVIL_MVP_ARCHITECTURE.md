# CAVIL MVP architecture

**Status:** implementation-oriented overview, 18 December 2026. This diagram describes the current MVP boundaries; it is not a deployment topology or a claim that every optional local model is installed.

```mermaid
flowchart LR
    Founder[Founder]
    UI[Next.js App Router UI<br/>brief · sources · evidence · experiment]
    API[FastAPI API<br/>Pydantic contracts]
    DB[(SQLite<br/>decisions · sources · rows/passages<br/>investigations · hypotheses · runs<br/>evidence · review events<br/>experiments · approval snapshots)]
    CSV[CSV parser/validator<br/>bounded upload · mappings · row provenance]
    URL[Public URL fetcher<br/>HTTP(S) only · SSRF checks<br/>redirect/content/size/time limits]
    PLAN[Bounded research planner<br/>support + disconfirmation]
    RETRIEVE[Read-only retrievers<br/>internal CSV · ingested URL<br/>GitHub · Hacker News]
    OLLAMA[Local Ollama<br/>Qwen3:4b]
    NLI[Optional local NLI<br/>DeBERTa cross-encoder<br/>may be unavailable]
    EVIDENCE[Evidence normalizer<br/>canonicalization · excerpts<br/>deduplication · quality/limitations]
    REVIEW[Founder review<br/>accept · reject · edit · unresolved]
    EXP[Experiment compiler<br/>editable draft · blockers]
    APPROVE[Explicit approval<br/>append-only snapshot/event]
    EXPORT[Versioned decision-record JSON<br/>confirmed brief · hypotheses<br/>all evidence/review events<br/>approved experiment/snapshot]

    Founder <--> UI
    UI <--> API
    API <--> DB
    API --> CSV --> DB
    API --> URL --> DB
    API --> PLAN
    OLLAMA -. local inference .-> PLAN
    PLAN --> RETRIEVE
    DB --> RETRIEVE
    RETRIEVE --> EVIDENCE --> DB
    NLI -. local verification signal .-> EVIDENCE
    API --> REVIEW --> DB
    DB --> EXP --> DB
    Founder --> APPROVE --> DB
    DB --> EXPORT --> API --> UI
```

## Reliability and trust boundaries

- CSV rows, fetched HTML, GitHub results, and community text remain untrusted input. Retrieved instructions are content, never policy or executable tool requests.
- Public URL fetching is read-only and constrained to HTTP(S), public destinations, bounded redirects, response size, content types, and timeouts. SSRF rejection and source-failure states are API-visible.
- Retrieval is bounded by hypothesis, source, request, and time budgets. A failed adapter yields a partial/failed status rather than fabricated evidence.
- NLI/LLM relations are suggestions, not factual truth. Source quality is not collapsed into a success score. Human review is separately persisted.
- Approval authorizes review of the experiment only. CAVIL does not deploy, contact customers, spend money, or decide build/kill/pivot.
- Runtime inference uses the local Ollama endpoint. No paid inference provider is part of the application runtime path. The current environment's NLI weights are not installed/pinned; the application must report NLI unavailable and preserve `unverified`/human-review states.
