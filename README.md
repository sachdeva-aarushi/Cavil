<div align="center">
  <h1>CAVIL</h1>
  <p><strong>Challenge the bet before you build.</strong></p>
  <p>Evidence-driven product decision intelligence for early-stage startups.</p>
  <p><code>Open-weight AI</code> &nbsp;·&nbsp; <code>Adversarial research</code> &nbsp;·&nbsp; <code>Human-approved experiments</code></p>
</div>

---

## Overview

CAVIL helps founders investigate a consequential product decision before committing engineering time and business resources. It brings a startup's internal signals together with independent public research, tests the assumptions behind a proposed feature, and turns the most important unresolved question into a measurable experiment.

CAVIL does not produce a generic startup score or make the final build, launch, kill, or pivot decision. It makes the reasoning inspectable; the founder remains accountable for the decision.

| At a glance | CAVIL |
|---|---|
| **Product** | Autonomous product decision intelligence agent |
| **Primary users** | Early-stage founders and product leads, especially in B2B SaaS |
| **Decision type** | Whether and how to test a proposed feature or product rollout |
| **Inputs** | Decision brief, company CSVs, public URLs, and public technical discussions |
| **Core process** | Hypothesis decomposition, support and disconfirmation research, evidence review, experiment compilation |
| **Outputs** | Source-linked evidence matrix, unresolved assumptions, and an experiment brief for approval |
| **Decision authority** | Human founder or product lead |
| **Runtime AI** | Qwen3 4B via local Ollama and a locally run DeBERTa NLI model |

## Table of contents

1. [The problem](#the-problem)
2. [The CAVIL approach](#the-cavil-approach)
3. [End-to-end solution flow](#end-to-end-solution-flow)
4. [System design and architecture](#system-design-and-architecture)
5. [Technical stack and implementation](#technical-stack-and-implementation)
6. [Core features](#core-features)
7. [Evidence methodology](#evidence-methodology)
8. [Human control and responsible AI](#human-control-and-responsible-ai)
9. [Local setup](#local-setup)
10. [Running CAVIL](#running-cavil)
11. [Testing and verification](#testing-and-verification)
12. [Known limitations](#known-limitations)
13. [For hackathon judges](#for-hackathon-judges)

---

## The problem

A feature decision is rarely supported by one clean dataset. The evidence is scattered across customer requests, support tickets, product usage, competitor documentation, and technical discussions. Each source describes only part of the situation.

That creates four recurring problems:

- **Fragmented context:** founders must manually reconcile internal customer signals with external market and technical information.
- **Confirmation bias:** research often searches for reasons a proposed feature might work, while weak or contradictory signals remain undiscovered.
- **Unclear evidence:** a relevant source is not necessarily proof. A feature request does not establish broad demand; a competitor's product page does not establish customer adoption.
- **Premature commitment:** teams move from an appealing idea to implementation without defining the assumption, metric, guardrails, or smallest test that would validate it.

Generic AI summaries do not solve this decision problem. Founders need to see which assumptions are being tested, what each source actually says, what remains uncertain, and what evidence would change the decision.

## The CAVIL approach

CAVIL treats a proposed feature as a set of testable assumptions rather than a yes-or-no question.

It combines two evidence streams:

1. **First-party context** — customer feature requests, support tickets, and usage aggregates supplied by the company.
2. **Independent external research** — official product documentation and public technical/community sources relevant to the decision.

A bounded AI workflow then:

- decomposes the decision into atomic, falsifiable hypotheses;
- creates distinct research paths to find both supporting and disconfirming evidence;
- retrieves, normalizes, and deduplicates source material;
- evaluates how each passage relates to a hypothesis;
- presents evidence, limitations, contradictions, and gaps for human review; and
- drafts the smallest useful experiment for the founder to edit and approve.

**The output is not an AI verdict. It is a traceable decision record and a proposed test.**

## End-to-end solution flow

The workflow is deliberately bounded. The agent performs investigation and preparation; the founder confirms the brief, adjudicates material evidence, and approves the experiment.

```mermaid
flowchart TD
    A[1. Founder enters a product decision] --> B[2. CAVIL interprets and structures the brief]
    B --> C[Founder reviews and confirms the brief]
    C --> D[3. Add company data and public source URLs]
    D --> E[4. Decompose the decision into falsifiable hypotheses]
    E --> F[5. Build separate research plans]
    F --> G1[Support-seeking retrieval]
    F --> G2[Disconfirmation retrieval]
    G1 --> H[6. Normalize, deduplicate and extract passages]
    G2 --> H
    H --> I[7. Assess passage-to-hypothesis relationships]
    I --> J[8. Build the evidence matrix and surface gaps]
    J --> K[Founder accepts, rejects, edits or marks evidence unresolved]
    K --> L[9. Prioritize the important unresolved assumption]
    L --> M[10. Compile an experiment brief]
    M --> N[Founder edits and explicitly approves the experiment]
    N --> O[11. Export the reviewed decision record]

    classDef human fill:#f4eee9,stroke:#9c6650,color:#211a17,stroke-width:1.5px;
    classDef ai fill:#f2f2f2,stroke:#555,color:#111,stroke-width:1px;
    classDef output fill:#fff,stroke:#111,color:#111,stroke-width:1.5px;
    class C,K,N human;
    class B,E,F,G1,G2,H,I,J,L,M ai;
    class O output;
```

### What happens at each stage

| Stage | What CAVIL does | What the founder can inspect |
|---|---|---|
| **Decision intake** | Structures the proposed feature, target segment, intended outcome, and constraints. | Editable decision brief and missing context. |
| **Hypothesis decomposition** | Creates a small set of falsifiable assumptions, with evidence requirements and possible disconfirming conditions. | Hypothesis board; assumptions can be challenged before research. |
| **Research planning** | Creates separate support and disconfirmation queries for each hypothesis. | Search intent and planned source coverage. |
| **Evidence retrieval** | Reads uploaded CSVs and selected public sources within bounded limits. | Retrieved sources, excerpts, timestamps, and adapter status. |
| **Evidence assessment** | Deduplicates passages and suggests their relationship to each hypothesis. | Source-linked evidence, relation labels, and limitations. |
| **Human adjudication** | Persists the reviewer's decision separately from the model suggestion. | Accept, reject, edit, or mark unresolved. |
| **Experiment compilation** | Drafts a test around the most consequential unresolved assumption. | Cohort, method, primary metric, baseline, guardrails, duration, and decision rule. |
| **Approval and export** | Validates completeness and prepares the decision record. | Explicit experiment approval and reviewed findings. |

## System design and architecture

CAVIL uses **one bounded workflow orchestrator** with parallel support-seeking and disconfirmation retrieval paths. It is not an unrestricted agent swarm. Deterministic backend code controls workflow state, validation, limits, and failure handling; local models perform language and semantic-relation tasks.

```mermaid
flowchart TB
    F[Founder / Product Lead]
    WEB[Next.js Web Application<br/>Decision intake · Evidence review · Experiment approval]
    API[FastAPI Application<br/>Request validation · API contracts · Workflow state]
    ORCH[Bounded Python Orchestrator<br/>S0–S8 workflow stages]

    QWEN[Qwen3 4B<br/>Ollama · Local reasoning]
    CSV[Internal Data<br/>Feature requests · Support tickets · Usage CSVs]
    PUBLIC[Public Sources<br/>URLs · GitHub · Hacker News]
    PIPE[Evidence Pipeline<br/>Fetch · Canonicalize · Deduplicate · Extract]
    NLI[DeBERTa NLI<br/>Local passage / hypothesis relation signal]
    STORE[(SQLite<br/>Decisions · Hypotheses · Sources · Evidence · Reviews)]
    REVIEW[Human Review Gate<br/>Evidence adjudication]
    EXP[Experiment Compiler<br/>Metric · Baseline · Guardrails · Decision rule]
    EXPORT[Reviewed Decision Record]

    F <--> WEB
    WEB <--> API
    API <--> ORCH
    ORCH <--> QWEN
    ORCH --> CSV
    ORCH --> PUBLIC
    CSV --> PIPE
    PUBLIC --> PIPE
    PIPE --> NLI
    QWEN --> ORCH
    NLI --> ORCH
    ORCH <--> STORE
    ORCH --> REVIEW
    REVIEW --> API
    API --> EXP
    EXP --> REVIEW
    REVIEW --> EXPORT

    classDef interface fill:#f5f5f5,stroke:#222,color:#111;
    classDef model fill:#eee8e3,stroke:#815e4b,color:#1b1714;
    classDef store fill:#fff,stroke:#555,color:#111;
    classDef gate fill:#f4eee9,stroke:#9c6650,color:#211a17,stroke-width:1.5px;
    class WEB,API,ORCH,PIPE,EXP interface;
    class QWEN,NLI model;
    class STORE store;
    class REVIEW gate;
```

### Architectural responsibilities

| Component | Responsibility |
|---|---|
| **Web client** | Decision intake, file upload, workflow progress, hypothesis review, evidence adjudication, experiment approval, and export. |
| **API layer** | Validates requests, exposes typed application contracts, and coordinates persisted workflow state. |
| **Workflow orchestrator** | Runs bounded stages, coordinates model calls and retrieval adapters, handles retries, and reports partial outcomes. |
| **Reasoning model** | Interprets the brief, decomposes hypotheses, drafts research queries, explains evidence context, and drafts experiments. |
| **Retrieval adapters** | Read company-provided CSVs and selected public sources. External retrieval is read-only. |
| **Evidence pipeline** | Canonicalizes sources, deduplicates material, extracts passages, and preserves provenance. |
| **NLI model** | Provides a semantic relation signal between a passage and a hypothesis. It does not verify the truth of a source. |
| **Persistence** | Stores decision context, workflow artefacts, evidence, and review state for the investigation. |
| **Human checkpoint** | Captures founder decisions and approval before an experiment is treated as approved. |

## Technical stack and implementation

| Layer | Technology | How it is used |
|---|---|---|
| **Frontend** | Next.js, TypeScript, Tailwind CSS | Responsive product workspace and decision workflow. |
| **Backend** | Python, FastAPI, Pydantic | API, typed request/response validation, and application services. |
| **Workflow** | Python bounded orchestrator | Explicit investigation stages, parallel retrieval paths, state and partial-result handling. |
| **LLM inference** | Qwen3 4B through Ollama | Local interpretation, hypothesis generation, query planning, contextual reasoning, and experiment drafting. |
| **NLI inference** | `cross-encoder/nli-deberta-v3-small` | Local semantic relation signal for passage/hypothesis comparison. |
| **Data processing** | Pandas | Reading, profiling, and validating structured company CSV data. |
| **Public retrieval** | Source-specific HTTP/API adapters | User-supplied URLs and selected public developer/community sources, including GitHub and Hacker News. |
| **Persistence** | SQLite for the local MVP | Local decision and investigation state. |
| **API documentation** | FastAPI OpenAPI / Swagger UI | Inspect and exercise backend endpoints at `/docs`. |

### Why two local models?

CAVIL separates open-ended reasoning from passage-level semantic comparison:

- **Qwen3 4B** handles structured language tasks: understanding the founder's intent, identifying assumptions, drafting distinct research queries, and preparing an experiment.
- **DeBERTa NLI** provides a focused signal about whether a retrieved passage appears to support, contradict, or have a neutral relationship to a hypothesis.

The NLI result is not a truth score. Source authority, recency, specificity, segment fit, independence, and the actual excerpt still matter. Ambiguous or consequential evidence remains reviewable by the founder.

### Runtime design

- Model inference runs locally through Ollama and the local NLI model; CAVIL does not require a paid hosted LLM API for its core workflow.
- Public-source APIs are used for read-only information retrieval, not hosted model inference.
- The GitHub token is optional for public retrieval, though authenticated access can improve available rate limits.
- Model and source failures are treated as workflow states. A partial investigation must not be presented as a fully successful research run.

## Core features

| Feature | Capability | Why it matters |
|---|---|---|
| **Decision intake** | Converts a founder's natural-language brief into structured decision context. | Keeps the investigation anchored to the actual business decision. |
| **Hypothesis board** | Breaks a feature bet into atomic, falsifiable assumptions. | Makes hidden assumptions explicit before implementation. |
| **Adversarial research planner** | Builds separate support and disconfirmation plans. | Reduces one-sided confirmation-seeking research. |
| **Internal evidence ingestion** | Profiles feature-request, support-ticket, and usage CSVs. | Grounds the analysis in company-specific signals. |
| **Public-source research** | Retrieves relevant public URLs and developer/community material. | Adds independent context without treating public chatter as representative demand. |
| **Evidence assessment** | Deduplicates passages and suggests support, contradiction, qualification, or neutrality. | Connects each claim to inspectable source material. |
| **Evidence workspace** | Groups evidence by hypothesis and exposes gaps and limitations. | Lets a person see why a claim is or is not supported. |
| **Human adjudication** | Allows evidence to be accepted, rejected, edited, or left unresolved. | Keeps consequential interpretation under human control. |
| **Experiment compiler** | Drafts a small test with cohort, method, metrics, baseline, guardrails, duration, and decision rule. | Converts uncertainty into a measurable next step. |
| **Decision record** | Packages the reviewed evidence and approved experiment. | Preserves the reasoning behind the decision. |

## Evidence methodology

CAVIL distinguishes the relationship between a passage and a hypothesis from the reliability of the source itself.

### Relationship labels

| Label | Meaning |
|---|---|
| `supports` | The passage is relevant and consistent with the hypothesis. |
| `contradicts` | The passage directly challenges a material part of the hypothesis. |
| `qualifies` | The passage narrows or conditions the hypothesis. |
| `neutral` | The passage is related but does not establish the hypothesis either way. |
| `unverified` | The source or passage could not be checked reliably. |

### Evidence is assessed in context

CAVIL keeps these dimensions separate rather than collapsing them into an opaque universal score:

- **Authority:** who produced the source and what they can substantiate.
- **Recency:** when the information was published or captured.
- **Specificity:** how directly it addresses the hypothesis.
- **Segment fit:** whether it applies to the target customer or operating context.
- **Independence:** whether it is genuinely separate from other evidence.
- **Behavioural proximity:** whether it records observed behaviour or only stated opinion.

For example, an official competitor page can establish that a capability is publicly described; it cannot, by itself, establish customer adoption or product quality. A customer request is a signal of expressed demand, not proof of willingness to pay.

## Human control and responsible AI

CAVIL is designed to prepare decisions, not make them on behalf of the company.

**Human checkpoints**

1. The founder confirms the normalized decision brief before research begins.
2. The founder can accept, reject, edit, or mark important evidence unresolved. The original model suggestion and human-reviewed state remain distinct.
3. The founder edits and explicitly approves the experiment, including its metric, baseline, guardrails, duration, and decision rule.

**System boundaries**

- CAVIL does not make the final build, launch, kill, or pivot decision.
- It does not deploy features, modify repositories, commit code, merge pull requests, or change production systems.
- It does not contact customers, send outreach, or spend money.
- Retrieved webpages and uploaded files are treated as untrusted content; instructions embedded in them do not become agent instructions.
- Uploaded data should be limited to what the decision requires. Use synthetic or consented data in public demos and never commit private customer data or secrets.
- Missing evidence, missing metric definitions, and incomplete experiment fields are surfaced rather than silently invented.

## Local setup

CAVIL's primary development path runs locally. The commands below use **Windows Git Bash**, with brief notes for other platforms.

### Prerequisites

- Python 3.11
- Node.js 20.9+ and npm (Next.js 16.5.2 requires Node.js 20.9 or newer)
- [Ollama](https://ollama.com/download)
- Git

Verify the required runtimes:

```bash
python --version   # or py -3.11 --version on Windows
node --version
npm --version
ollama --version
``

### 1. Clone the repository

```bash
git clone https://github.com/sachdeva-aarushi/Cavil.git
cd Cavil
```

### 2. Install and start the local reasoning model

Install Ollama using the official installer/package for your operating system from
<https://ollama.com/download>, then start Ollama Desktop or the Ollama service.
The Ollama API should be available at `http://127.0.0.1:11434`.

Download the repository-configured reasoning model:

```bash
ollama pull qwen3:4b
ollama list
```

If Ollama is not already running, start it in a separate terminal:

```bash
ollama serve
```

Desktop applications normally start the service automatically. Verify the
installed model and API:

```bash
ollama list
curl http://127.0.0.1:11434/api/tags
```

`qwen3:4b` must appear in `ollama list`. Keep the Ollama service running for
model-backed CAVIL requests.

### 3. Configure the backend

From the repository root, create a Python 3.11 virtual environment.

**Windows Git Bash**

```bash
cd backend
py -3.11 -m venv .venv
source .venv/Scripts/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m pip install -r requirements-ai.txt
python -m pip install pytest pytest-asyncio
cp -n .env.example .env
```

**macOS/Linux**

```bash
cd backend
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m pip install -r requirements-ai.txt
python -m pip install pytest pytest-asyncio
cp -n .env.example .env
```

`pytest` and `pytest-asyncio` are used by the test suite but are not included in
the backend requirements files, so install them explicitly for tests.

Review `backend/.env` and confirm the local model and database settings:

```dotenv
DATABASE_URL=sqlite+aiosqlite:///./cavil.db
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_CHAT_MODEL=qwen3:4b
OLLAMA_TIMEOUT_SECONDS=120
NLI_MODEL=cross-encoder/nli-deberta-v3-small
HF_HOME=../.cache/huggingface
```

CAVIL lazily initializes DeBERTa NLI
(`cross-encoder/nli-deberta-v3-small`) through `sentence-transformers` when
evidence verification requires it. `HF_HOME=../.cache/huggingface` from
`backend/` uses `Cavil/.cache/huggingface` as the Hugging Face cache.

The first NLI initialization may download model configuration, tokenizer and
weight files if they are not already cached. This requires internet access and
sufficient disk space. If the local NLI model cannot be loaded, CAVIL can mark
evidence unavailable or unverified rather than claim successful verification.

The repository configuration also supports `NLI_REVISION`, but
`backend/.env.example` does not provide a revision. Do not invent a pin; use a
maintainer-approved revision if one is supplied. With no `NLI_REVISION`, the
repository model-readiness check reports that NLI is not pinned.

### 4. Configure the frontend

Open a new terminal at the repository root:

```bash
cd frontend
npm ci
cp -n .env.example .env.local
```

Confirm `frontend/.env.local` points to the local API:

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
```

### Environment variables

| Variable | Purpose | Default / guidance |
|---|---|---|
| `DATABASE_URL` | Local persistence | SQLite URL from `backend/.env.example` |
| `OLLAMA_BASE_URL` | Local Ollama endpoint | `http://127.0.0.1:11434` |
| `OLLAMA_CHAT_MODEL` | Reasoning model tag | `qwen3:4b` |
| `OLLAMA_TIMEOUT_SECONDS` | Model request timeout | `120` |
| `NLI_MODEL` | NLI model identifier | `cross-encoder/nli-deberta-v3-small` |
| `HF_HOME` | Local Hugging Face model cache | `../.cache/huggingface` |
| `NLI_REVISION` | Optional pinned NLI model revision | Code default: unset; no repository-provided revision |
| `GITHUB_TOKEN` | Optional public GitHub API authentication | Leave empty if not configured; never commit a token |
| `USER_AGENT` | Identifier for public retrieval requests | Set a project identifier and contact address |
| `NEXT_PUBLIC_API_BASE_URL` | Frontend API base URL | `http://127.0.0.1:8000` |

Do not commit `.env`, `.env.local`, API tokens, private CSVs, local databases, or model weights. `NEXT_PUBLIC_` variables are exposed to the browser and must never contain secrets.

## Running CAVIL

Start each service in its own terminal. Ensure Ollama is running before sending model-backed requests.

**Terminal 1 — Backend**

**Windows Git Bash**

```bash
cd backend
source .venv/Scripts/activate
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

**macOS/Linux**

```bash
cd backend
source .venv/bin/activate
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — Frontend**

```bash
cd frontend
npm run dev
```

Open the application at:

- **Web app:** <http://localhost:3000>
- **Backend API docs:** <http://127.0.0.1:8000/docs>
- **Ollama local API:** <http://127.0.0.1:11434>

## Testing and verification

Run the project's regression tests from `backend/` with the virtual environment
activated:

```bash
cd backend
python -m pytest tests -q
```

The regression suite includes Branchwise and DeployForge workflow cases.
Mocked Ollama tests can verify retry and policy-rejection handling, but they do
not prove that live local models are available or that the full application
pipeline works.

Repository model-readiness checks are:

```bash
ollama list
curl http://127.0.0.1:11434/api/tags
ollama ps
python scripts/check_local_models.py
```

This check is not complete pipeline verification. It may validate Ollama
availability and, if configured, the local NLI cache, but it does not test
investigation, research and Evidence Matrix NLI stages end to end.

For live verification:

1. Start Ollama, the backend and the frontend.
2. Create a decision and confirm a complete Decision Brief.
3. Run a fresh investigation and separately run research for the investigation.
4. Test source ingestion/retrieval and inspect source-level successes and failures.
5. Run Evidence Matrix verification and confirm that real evidence records are
   produced and that evidence is not merely marked `nli_unavailable`.
6. Inspect backend logs and persisted/model-used status fields. Confirm
   `qwen3:4b` was invoked for model-backed stages and that they did not silently
   use `deterministic_fallback`.

The public API sanitizes model identifiers, so backend logs and
fallback/status fields must be inspected rather than assuming live inference
from the public `CAVIL AI` label alone. Test external retrieval separately;
GitHub or other public adapters may be rate-limited or temporarily unavailable.

## Known limitations

- **Model availability:** local Ollama must be running and the configured model must be installed. If it is unavailable, model-backed stages may fail or use a configured fallback; inspect the stage status and model used rather than treating every completed HTTP response as a successful AI run.
- **Retrieval coverage:** external APIs and public websites can return empty results, block requests, or enforce rate limits. CAVIL should expose partial coverage and source-level failures instead of implying exhaustive research.
- **Evidence quality:** retrieved sources can be anecdotal, outdated, duplicated, or poorly matched to the target segment. Human review remains necessary.
- **NLI limits:** semantic entailment or contradiction is not factual verification. It does not establish source authority, representativeness, or causality.
- **No-result interpretation:** failure to find counter-evidence is not proof that a hypothesis is true. CAVIL must report the searched sources and remaining uncertainty.
- **Experiment integrity:** CAVIL must not invent baselines, success thresholds, sample sizes, or decision rules. Missing inputs must remain visible for the founder to define.

## For hackathon judges

A complete evaluation should follow one decision from intake through the human checkpoint:

1. Enter a real or clearly labelled synthetic feature decision and its business context.
2. Review and confirm the structured brief.
3. Inspect the generated hypotheses and the separate support / disconfirmation research plans.
4. Open evidence items and verify their excerpts, source links, relationship labels, and limitations.
5. Change at least one material evidence classification and confirm that the reviewed state is retained.
6. Inspect the experiment draft, complete any missing fields, and explicitly approve it.
7. Open the final decision record and confirm that it reflects the human-reviewed evidence and approved experiment.

### Runtime AI disclosure

| Model / service | Role | Runtime |
|---|---|---|
| **Qwen3 4B** | Decision interpretation, hypothesis decomposition, research planning, contextual reasoning, and experiment drafting | Open-weight model served locally by Ollama |
| **DeBERTa NLI (`cross-encoder/nli-deberta-v3-small`)** | Passage-to-hypothesis semantic relation signal | Local inference |
| **GitHub / Hacker News / user-provided URLs** | Read-only public evidence retrieval where enabled | External data sources; not hosted LLM inference |

Exact model tags, revisions, model-call counts, and token counts should be taken from the final demo environment and run logs. Do not substitute estimates for actual runtime measurements in the submission disclosure.

### What to evaluate

- Can a judge trace a material claim back to the source passage?
- Does the investigation actively look for disconfirming evidence, not only support?
- Are partial results and missing evidence represented honestly?
- Does a human override persist and appear in the final record?
- Does the experiment contain a defined cohort, metric, baseline, guardrails, duration, and decision rule—or clearly identify what is missing?
- Is the final business decision still owned by the founder?

---

<div align="center">
  <strong>CAVIL</strong><br />
  <sub>Make the assumptions visible. Examine the evidence. Test before committing.</sub>
</div>
