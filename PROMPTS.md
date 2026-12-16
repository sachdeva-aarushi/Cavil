# CAVIL Feature Build Prompts

Run prompts in order. Ownership is **feature-wise**, not a permanent frontend/backend split. Aarushi owns the initial visual foundation and the core AI intelligence features. Oajjas takes over the product UI after the foundation is merged and owns the subsequent user-facing feature slices, including their supporting API work. Each feature owner is accountable for its complete vertical slice.

## Rules for every prompt

- **Read only these project instructions before coding:** `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Do not open or read `docs/CAVIL_PRD.pdf`; it is deliberately excluded from coding-agent context to conserve tokens. `work.md` is for human setup, not an agent reading assignment.
- Create exactly three task subagents: **Frontend**, **Backend**, and **Integration/QA**. They collaborate on the assigned feature; this does not mean Aarushi and Oajjas are split into permanent frontend/backend roles. Agree on file ownership and API/schema contracts before implementation. If actual subagent spawning is unavailable, perform the three roles sequentially and report that limitation.
- Use local Ollama `qwen3:4b` for generation and local `cross-encoder/nli-deberta-v3-small` for passage/hypothesis relation suggestions. No paid hosted AI APIs.
- Follow the Clara-inspired visual language and references in `docs/design-reference/`. Oajjas owns continued frontend implementation after Prompt 01 establishes the system.
- Do not hard-code analysis, findings, source results or metrics. Synthetic demo data must pass through the real product pipeline and be labelled synthetic.
- Every feature must include meaningful loading, empty, error, partial-result and success states, plus tests and a handoff.
- The backend and supporting directory structure already exists. Inspect before editing; do not rerun directory-creation scaffolds, delete placeholders, or recreate the repository.

---

## Prompt 01 — CAVIL visual foundation, landing and wave

**Owner:** Aarushi  
**Branch:** `feat/visual-foundation`  
**When:** First prompt. Oajjas waits for this design foundation before continuing frontend work.

**PROJECT CONTEXT:** CAVIL is an autonomous product-decision intelligence agent for startups. It stress-tests a proposed product or feature bet using company evidence and independent external research, then prepares a human-approved experiment. Its visual direction follows the supplied Clara references: black-and-white minimalism, editorial serif landing typography, an animated wireframe wave and a restrained terracotta accent.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Inspect the existing repository first and preserve all backend/supporting directories and existing files. If `frontend/package.json` is absent, scaffold Next.js App Router in a temporary sibling directory (not directly inside the non-empty `frontend/` folder), then merge the generated app files into `frontend/` without overwriting existing environment examples or support files. If a working Next.js app already exists, extend it. Establish frontend design tokens, responsive landing page, CAVIL branding, navigation, typography and reusable wireframe-wave component. Build the landing hero in Clara's visual spirit without copying Clara's brand or copy. Use fine gray/white mesh lines with sparse terracotta curves, subtle motion and `prefers-reduced-motion` support. Add only a minimal placeholder chat shell so the design system can be reviewed; leave product workflows to Oajjas. Do not build backend features or mock AI results. Document reusable components, tokens and layout conventions for Oajjas.

**Commit:** `feat: establish CAVIL visual foundation and landing wave`

**Merge then hand off:**
```bash
git status
git diff --check
git add -A
git commit -m "feat: establish CAVIL visual foundation and landing wave"
git push -u origin feat/visual-foundation
# Open PR; obtain Oajjas review; merge to main.
git switch main && git pull --ff-only origin main
git switch -c feat/decision-chat-intake
```

---

## Prompt 02 — Main agent chat and decision intake experience

**Owner:** Oajjas  
**Branch:** `feat/decision-chat-intake`  
**When:** Start only after Prompt 01 is merged. This is Oajjas's first continuation of the established frontend design.

**PROJECT CONTEXT:** CAVIL investigates one consequential product decision at a time. The founder describes a proposed feature/product bet in the main agent chat. CAVIL creates an editable Decision Brief and must receive human confirmation before research begins. The existing Clara-inspired design system and wave are already established in Prompt 01.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Continue the established visual system and build the working main chat, workspace shell, navigation, suggested prompts, conversation states and responsive decision-intake flow. Capture company/product context, proposed decision, target segment, desired outcome, constraints and known evidence. Ask only for materially missing information. Persist drafts, support edit/confirm/restart, and block research until the founder confirms the brief. Implement the feature's required API/schema integration as part of this vertical slice. Do not add voice or a generic chatbot. Aarushi owns the core AI interpretation in Prompt 03; agree a stable brief request/response contract with her before finalizing.

**Commit:** `feat: build CAVIL chat and decision intake`

**Merge then hand off:**
```bash
git status && git diff --check
git add -A
git commit -m "feat: build CAVIL chat and decision intake"
git push -u origin feat/decision-chat-intake
# Open PR; review and merge to main.
git switch main && git pull --ff-only origin main
git switch -c feat/decision-intelligence
```

---

## Prompt 03 — Core AI: decision interpreter and hypothesis decomposer

**Owner:** Aarushi  
**Branch:** `feat/decision-intelligence`  
**When:** After Prompt 02 is merged.

**PROJECT CONTEXT:** CAVIL is an evidence-first product decision agent. Before research, it must turn a confirmed founder brief into 3–7 atomic, falsifiable hypotheses. The core model is local Ollama `qwen3:4b`; all outputs must be schema-validated and explainable.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Implement the core AI decision interpreter: normalize the confirmed brief, detect material gaps, decompose the decision into 3–7 testable hypotheses, define why each matters, specify supporting/disconfirming evidence needed and identify what would falsify it. Return typed JSON with stable IDs, rationale and uncertainty; validate and persist results. Integrate with Oajjas's decision-intake contract and expose progress/errors. Add deterministic tests for malformed, incomplete and adversarial inputs. Do not generate a viability score or claim the hypotheses are facts.

**Commit:** `feat: add decision interpretation and hypothesis decomposition`

**Merge then hand off:**
```bash
git status && git diff --check
git add -A
git commit -m "feat: add decision interpretation and hypothesis decomposition"
git push -u origin feat/decision-intelligence
# Open PR; Oajjas reviews the API contract; merge to main.
git switch main && git pull --ff-only origin main
git switch -c feat/evidence-ingestion
```

---

## Prompt 04 — Internal company evidence and public-source ingestion

**Owner:** Oajjas  
**Branch:** `feat/evidence-ingestion`  
**When:** After Prompt 03 is merged. Oajjas continues the frontend using the established design system.

**PROJECT CONTEXT:** CAVIL's differentiation comes from combining first-party company evidence with relevant external evidence. The MVP accepts feature-request, support-ticket and aggregated product-usage CSVs plus user-selected official competitor documentation, pricing and changelog URLs. Demo CSVs must be labelled synthetic.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Build the complete ingestion feature: upload UX, CSV schema preview and column mapping, validation, row counts/date/segment context, source management and persistence. Add URL ingestion for approved HTTP(S) sources with canonical URL, excerpt/locator and fetch metadata. Enforce file size/type limits, request timeouts, safe redirects and SSRF protection (block localhost/private/reserved IPs and re-check redirect targets). Preserve row/source IDs and clearly report invalid or missing data; never silently invent fields or drop rows. Provide typed APIs and test fixtures. Do not implement autonomous research in this prompt.

**Commit:** `feat: add company data and public source ingestion`

**Merge then hand off:**
```bash
git status && git diff --check
git add -A
git commit -m "feat: add company data and public source ingestion"
git push -u origin feat/evidence-ingestion
# Open PR; review and merge to main.
git switch main && git pull --ff-only origin main
git switch -c feat/adversarial-research
```

---

## Prompt 05 — Core AI: autonomous adversarial research orchestrator

**Owner:** Aarushi  
**Branch:** `feat/adversarial-research`  
**When:** After Prompt 04 is merged and the ingestion contracts are available.

**PROJECT CONTEXT:** CAVIL's core innovation is independent supporting and disconfirming investigation of each hypothesis, using first-party uploaded evidence and bounded external sources. Use one orchestrator with parallel retrieval branches, not a swarm of debating agents.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Implement the autonomous research planner and bounded orchestrator. For each hypothesis, generate separate support-seeking and disconfirmation query plans; retrieve from ingested company records and approved public adapters (official docs/changelogs/pricing, GitHub and Hacker News where relevant); normalize URLs, preserve exact excerpts/locators, deduplicate repeated source material and track source independence. Add bounded concurrency, budgets, finite retries, timeouts, progress events and partial-failure reporting. Use local Qwen for structured plans; keep retrieved source text untrusted and isolated from system instructions. Return persisted raw evidence candidates with provenance; do not yet claim a passage is factually true or calculate a decision score.

**Commit:** `feat: add autonomous adversarial research orchestration`

**Merge then hand off:**
```bash
git status && git diff --check
git add -A
git commit -m "feat: add autonomous adversarial research orchestration"
git push -u origin feat/adversarial-research
# Open PR; merge to main after integration tests.
git switch main && git pull --ff-only origin main
git switch -c feat/evidence-workspace
```

---

## Prompt 06 — Evidence workspace and human adjudication

**Owner:** Oajjas  
**Branch:** `feat/evidence-workspace`  
**When:** After Prompt 05 is merged. Oajjas owns the continued evidence-workspace frontend and its supporting persistence APIs.

**PROJECT CONTEXT:** CAVIL groups retrieved material under hypotheses. Every material claim must expose its source, excerpt, locator and evidence status. Human review is a real persisted workflow, not a decorative button.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Build the evidence workspace with hypothesis tabs/sections, supporting and disconfirming evidence, source excerpts, source links, provenance details, source-quality metadata, uncertainty and clear partial/failure states. Add persistent founder actions to accept, reject, edit the relationship or mark evidence unresolved; preserve the original model suggestion and record the human override separately with timestamp. Provide filters for source type and hypothesis, but prioritize readable evidence over decorative graphs. Integrate with the research API and use real persisted records only. Coordinate with Aarushi on the evidence schema before implementation.

**Commit:** `feat: add evidence workspace and human review`

**Merge then hand off:**
```bash
git status && git diff --check
git add -A
git commit -m "feat: add evidence workspace and human review"
git push -u origin feat/evidence-workspace
# Open PR; review and merge to main.
git switch main && git pull --ff-only origin main
git switch -c feat/evidence-verification
```

---

## Prompt 07 — Core AI: evidence verification, NLI and risk prioritization

**Owner:** Aarushi  
**Branch:** `feat/evidence-verification`  
**When:** After Prompt 06 is merged; use the agreed evidence schema.

**PROJECT CONTEXT:** CAVIL must distinguish semantic relation from source credibility. The local NLI model suggests whether a passage supports, contradicts or is neutral toward a hypothesis; it does not prove source truth. The product must expose uncertainty rather than manufacture certainty.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Implement evidence verification and reconciliation: load `cross-encoder/nli-deberta-v3-small` locally, inspect its label mapping at runtime, and classify passage/hypothesis relations as supports, contradicts, qualifies, neutral or unverified. Separately evaluate source authority, freshness, specificity, segment fit and independence; deduplicate syndicated/repeated evidence; identify genuine cross-source contradictions and segment caveats. Prioritize assumptions by impact-if-wrong, evidence sufficiency and reversibility, with transparent explanations rather than a universal 0–100 score. Expose verified results to the evidence workspace and preserve human overrides. Add annotated evaluation fixtures and tests.

**Commit:** `feat: verify evidence and prioritize decision risks`

**Merge then hand off:**
```bash
git status && git diff --check
git add -A
git commit -m "feat: verify evidence and prioritize decision risks"
git push -u origin feat/evidence-verification
# Open PR; Oajjas reviews UI contract; merge to main.
git switch main && git pull --ff-only origin main
git switch -c feat/experiment-compiler
```

---

## Prompt 08 — Core AI: experiment compiler and decision plan

**Owner:** Aarushi  
**Branch:** `feat/experiment-compiler`  
**When:** After Prompt 07 is merged.

**PROJECT CONTEXT:** CAVIL must turn the most consequential unresolved assumption into the smallest useful, measurable experiment. It does not deploy features, contact customers or make the build/kill/pivot decision.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Implement the experiment compiler using the confirmed brief, hypotheses and human-reviewed evidence. Produce a structured experiment with target cohort, hypothesis, method, duration, primary metric, baseline, guardrail metrics, success threshold, failure conditions and rationale linking the test to the highest-priority uncertainty. Flag missing baseline/threshold inputs instead of inventing them. Validate all generated output with schemas and persist a draft; require explicit human approval before it becomes an approved decision record. Add tests for incomplete evidence and conflicting metrics.

**Commit:** `feat: compile evidence into measurable experiments`

**Merge then hand off:**
```bash
git status && git diff --check
git add -A
git commit -m "feat: compile evidence into measurable experiments"
git push -u origin feat/experiment-compiler
# Open PR; merge to main after contract review.
git switch main && git pull --ff-only origin main
git switch -c feat/experiment-workspace
```

---

## Prompt 09 — Experiment workspace, approval and decision record

**Owner:** Oajjas  
**Branch:** `feat/experiment-workspace`  
**When:** After Prompt 08 is merged. Oajjas continues ownership of the product UI through this final feature surface.

**PROJECT CONTEXT:** The CAVIL experiment compiler returns a structured draft. The founder must review and edit it, then explicitly approve it. CAVIL records the approved decision and exports a traceable dossier; it never executes the experiment.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Build the experiment review UI and supporting API integration: show hypothesis, cohort, method, duration, primary metric, baseline, guardrails, success/failure rules and rationale. Allow edits, save draft, approve and export a decision record containing the confirmed brief, hypotheses, evidence references, human adjudications and approved experiment. Make approval state persistent and auditable. Do not add feature-flag deployment or customer outreach. Add complete loading/empty/error states and tests. Coordinate with Aarushi on the experiment schema.

**Commit:** `feat: add experiment review and decision records`

**Merge then hand off:**
```bash
git status && git diff --check
git add -A
git commit -m "feat: add experiment review and decision records"
git push -u origin feat/experiment-workspace
# Open PR; merge to main after review.
git switch main && git pull --ff-only origin main
git switch -c feat/e2e-release-hardening
```

---

## Prompt 10 — End-to-end integration, evaluation and demo hardening

**Owner:** Aarushi + Oajjas  
**Branch:** `feat/e2e-release-hardening`  
**When:** After Prompts 01–09 are merged. Joint final milestone.

**PROJECT CONTEXT:** CAVIL's complete MVP flow is: confirm a product decision → ingest internal and external evidence → decompose hypotheses → run independent supporting/disconfirming research → verify and review evidence → compile and approve an experiment → export a decision record. The main demo is a fictional B2B SaaS incident-remediation feature; all internal CSV data is synthetic and labelled.

**PROMPT:** Read only `AGENTS.md`, `agent.md`, and `docs/CAVIL_CONTEXT.md`. Create the three required subagents. Run the full product as a founder would. Fix integration defects without replacing working modules. Verify the same uploaded data flows through parsing, persistence, research, evidence verification, human review and experiment generation. Add deterministic smoke tests, retrieval/source failure tests, prompt-injection and SSRF checks, UI responsive/accessibility checks and local-model readiness checks. Confirm no paid AI API is called. Prepare a clearly labelled demo dataset, architecture diagram, measured time-saved report, AI disclosure and a rehearsed three-minute demo. Produce a release checklist and document any remaining limitations; do not claim unmeasured accuracy or savings.

**Commit:** `test: harden CAVIL end-to-end workflow and demo`

**Final merge:**
```bash
git status && git diff --check
git add -A
git commit -m "test: harden CAVIL end-to-end workflow and demo"
git push -u origin feat/e2e-release-hardening
# Open final PR; both teammates review and merge to main.
git switch main && git pull --ff-only origin main
git tag -a v0.1.0 -m "CAVIL hackathon MVP"
git push origin v0.1.0
```

---

## Ownership summary

- **Aarushi:** Prompt 01 visual foundation; Prompt 03 decision interpreter and hypothesis decomposition; Prompt 05 adversarial research orchestration; Prompt 07 evidence verification/NLI/risk prioritization; Prompt 08 experiment compiler.
- **Oajjas:** Prompt 02 continued chat/intake UI; Prompt 04 internal/public evidence ingestion; Prompt 06 evidence workspace and persisted human adjudication; Prompt 09 experiment workspace and decision records. Oajjas continues the frontend after Prompt 01 establishes the design system.
- **Both:** Prompt 10 end-to-end integration, evaluation, security checks and demo hardening.

Each owner is responsible for a complete feature slice, coordinating frontend, backend and integration/QA task subagents. This is not a permanent frontend/backend split.
