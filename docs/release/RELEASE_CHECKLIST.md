# CAVIL MVP release checklist

**Release candidate:** `feat/e2e-release-hardening`

**As of:** 18 December 2026

**Owner:** Aarushi + Oajjas

**No automatic merge/tag:** final PR review and merge are required before tagging.

## Verification status

| Area | Status | Evidence |
| --- | --- | --- |
| Backend integration/security suite | **PASS** | 97 tests passed on 18 Dec 2026; includes full persisted workflow, public-source timeout/content-type failures, prompt injection, SSRF, approval and export. |
| Backend lint | **PASS** | `ruff check backend/app backend/tests` passed. |
| Frontend checks | **PASS** | `npm run lint`, `npx tsc --noEmit`, `npm run build`. |
| Local Qwen | **PASS** | `scripts/check_local_models.py` verified loopback Ollama `qwen3:4b` JSON inference. |
| Optional NLI | **BLOCKED / DEGRADED** | Revision is not pinned and `sentence-transformers` is absent; the runtime surfaced NLI unavailable and preserved human-review states. |
| Paid inference scan | **PASS** | Static runtime scan and release-readiness test found no paid inference provider calls. |
| Responsive spot-check | **PARTIAL** | Firefox screenshots at 320/375/1280 px for landing; 375 px workspace loading state. Fixed hero copy contrast and workspace header clipping. Other routes/states still require teammate manual pass. |
| Keyboard/accessibility browser pass | **NOT COMPLETE** | No browser automation driver/test runner; ESLint checks pass, but keyboard/focus/200% zoom need human sign-off. |
| Time saved | **NOT CALCULATED** | System timings are recorded; no comparable manual baseline was timed. |
| Three-minute demo rehearsal | **SCRIPT READY; REHEARSAL PENDING** | Timed run-of-show exists; both owners still need to record a real delivery. |

## Automated checks

- [x] Final backend suite: `cd backend && .venv/bin/python -m pytest tests -q` — 97 passed (one optional dependency warning).
- [x] Backend Ruff: `cd backend && .venv/bin/ruff check app tests` — passed.
- [x] Frontend lint: `cd frontend && npm run lint` — passed.
- [x] Frontend types: `cd frontend && npx tsc --noEmit` — passed.
- [x] Production build: `cd frontend && npm run build` — passed.
- [x] `git diff --check` — passed at verification; final commit should be checked again.
- [x] Deterministic API vertical smoke: CSV parsing/persistence → research candidates → NLI test signal → persisted human review → experiment approval → JSON export.
- [x] URL failure coverage: timeout, 5xx, unsupported content type, redirect validation, and retry/failure reporting. Size limit coverage remains in source tests.
- [x] SSRF coverage: disallowed schemes, loopback/private IP literals, private DNS resolution, and redirect-to-private targets.
- [x] Prompt-injection coverage: source-instruction markers are sanitized; release smoke asserts the injected directive does not appear in retrieved excerpts. Retrieval uses fixed adapters, not source-directed tools.
- [x] Local inference: `cd backend && .venv/bin/python scripts/check_local_models.py` — Qwen JSON inference ready; NLI reports not pinned/unavailable without attempting a download.
- [x] Static no-paid-inference scan/test: runtime paths contain no paid inference provider client/endpoint calls.

## Manual product and UI checks

- [x] Run a clean isolated API founder flow with synthetic fixtures and a real read-only Google SRE public URL; export contains the same source IDs, 12 evidence records, 12 review events, and the approved experiment snapshot.
- [x] Verify CSV dataset/row provenance, synthetic labels, public canonical URL, excerpt, locator, and NLI-unavailable state. Human overrides were assigned only after inspecting excerpts; non-evidence was marked neutral/qualifying.
- [x] Verify both research branches, source status, quality/limitations, and safe NLI-unavailable fallback.
- [x] Edit evidence; subsequent experiment compile/export read persisted overrides, timestamps, actors, notes, and event history.
- [x] Approve explicitly; export includes the approval event and immutable snapshot.
- [x] Firefox headless visual spot-check at 320, 375, and 1280 px for the landing page; 375 px workspace-loading header was checked and its clipped controls fixed.
- [ ] Check 768, 1024, and 1440 px, all workspace loaded/empty/error states, keyboard-only navigation, focus order, 200% zoom, and reduced-motion behavior with both teammates before release.
- [ ] Save/reload experiment draft in an interactive browser and confirm no unsaved changes are lost.

## Demo and submission artifacts

- [ ] Synthetic fixtures remain explicitly labelled; no local DB, user CSV, `.env`, or model weights are tracked.
- [ ] Architecture diagram: `docs/architecture/CAVIL_MVP_ARCHITECTURE.md`.
- [ ] AI disclosure: `docs/release/AI_DISCLOSURE.md`.
- [ ] Time-saved report: `docs/release/TIME_SAVED_REPORT.md`; no savings claim until a matched manual baseline is measured.
- [ ] Three-minute run-of-show: `docs/release/THREE_MINUTE_DEMO.md`; both owners record an actual rehearsal time before saying “rehearsed”.
- [ ] Rebuild demo DB from clean fixtures and check it does not depend on prior local state.
- [ ] Independently verify public-source citation, failure/retry path, approval and exported record immediately before demo capture.

## Current limitations to carry into review

- The inspected workstation has local Ollama `qwen3:4b` and its structured JSON smoke passed. The optional NLI model is not release-ready here: `NLI_REVISION` is unset and `sentence-transformers` is missing. Do not present candidate evidence as NLI-verified; retain unverified status and founder review.
- No frontend unit/browser test runner is configured. Frontend lint/typecheck/build pass, but manual browser, keyboard, and responsive checks must be signed off by a teammate.
- A founder/manual comparison has not been timed; time saved is intentionally uncalculated.
- The three-minute narration is drafted but not yet rehearsed/recorded.
- Live public URLs can change, rate-limit, or fail. The demo operator must show actual adapter state and may not substitute a fabricated successful response.
