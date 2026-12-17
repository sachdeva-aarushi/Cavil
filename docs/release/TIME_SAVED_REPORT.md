# Time-saved report — measurement status

**Prepared:** 18 December 2026

**Conclusion:** no founder time-saved figure is claimed. A comparable manual baseline was not timed, so subtraction would be fabricated.

## Observed timings

| Measurement | Observed result | What it does / does not mean |
| --- | ---: | --- |
| Deterministic API release smoke test (`test_uploaded_synthetic_evidence_flows_through_export`) | 0.35 s | One isolated ASGI/SQLite test run with synthetic CSVs, mocked public URL transport, fallback planner, and deterministic fake NLI. This measures test execution, not founder work or production latency. |
| Live local workflow: brief → synthetic data → public Google SRE URL fetch → Ollama hypothesis/planning → candidate/evidence matrix | 82.17 s | Single local API run. It returned 3 hypotheses, 12 candidates/evidence items, and completed internal/URL adapters. NLI was unavailable, so items remained unverified until founder adjudication. This is system wall time, not founder task duration. |
| Scripted post-matrix review, experiment compile, approval, and JSON export | 0.09 s | API calls were scripted after reviewing excerpts and assigning explicit per-item overrides. This is not human deliberation/review time and must not be interpreted as founder effort. |
| Local Ollama structured readiness (`qwen3:4b`) | 0.338–3.446 s observed | Local `/api/chat` readiness request with `think=false`, JSON format, and a 40-token cap. It returned `{"ready": true}`. Timing varied across warm/cold checks; this is not an investigation run. |
| Backend suite | 97 tests in 8.67 s | Test-suite runtime on this workspace; not an end-user time measure. |

These are single observations from this environment, not stable performance benchmarks. They include no manual research, citation review, or founder decision time.

## Time saved

**Not measured / not calculated.** The product journey time and manual-baseline time are both `N/A`; therefore no percentage or minutes-saved estimate is reported.

## Measurement protocol for a defensible estimate

1. Use the same frozen synthetic decision and source set for both workflows.
2. Define task start as receiving the confirmed decision brief and source files; define task end as a reviewed, approved experiment plus exported dossier.
3. Time at least three independent manual runs and three CAVIL-assisted runs with the same operator skill level; record preparation, active review, and waiting time separately.
4. Report raw durations and median (do not exclude failed/partial runs; annotate them separately).
5. Calculate `median manual duration − median CAVIL duration` only after all measurements are recorded. Include uncertainty and the exact fixture/version.
6. Do not equate retrieval/model latency with time saved or treat synthetic evidence as a business outcome.
