# CAVIL Workstation Setup and Next Steps

This guide reflects the current repository state: **the backend and supporting directory structure have already been created**. Do not rerun the old `mkdir -p` scaffold commands. This kit supplies the project instructions, prompt playbook, environment templates, model setup and design references to merge into that repository.

This guide is for Aarushi and Oajjas. Both machines should use the same Python version, Node version, Ollama model tag and API contracts.

## 1. Current ownership

| Owner | Feature ownership | Prompts |
|---|---|---|
| **Aarushi** | Initial visual foundation; decision interpretation and hypothesis decomposition; adversarial research orchestration; evidence verification/NLI/risk prioritization; experiment compilation | 01, 03, 05, 07, 08 |
| **Oajjas** | Continued product UI after Prompt 01; agent chat and decision intake; evidence ingestion; evidence workspace and human adjudication; experiment workspace and decision records | 02, 04, 06, 09 |
| **Both** | End-to-end integration, evaluation, demo and release hardening | 10 |

Ownership is **feature-wise**, not a permanent frontend/backend split. The feature owner is accountable for the complete vertical slice and coordinates the required three task subagents: Frontend, Backend and Integration/QA.

## 2. What is already scaffolded

The repository already has the backend and supporting folders. Preserve them. Do not recreate or delete existing folders just to match this list.

The starter kit contains only supporting files and references to merge into the repository:

- `AGENTS.md`, `agent.md`, `PROMPTS.md`, `README.md`, `work.md`
- `backend/.env.example`, `backend/requirements.txt`, `backend/requirements-ai.txt`
- `frontend/.env.example`
- `docs/CAVIL_CONTEXT.md`, `docs/CAVIL_PRD.pdf`
- `docs/design-reference/` with the three Clara reference images

The detailed PRD is for human reference only. Coding agents must **not** read it. They should read only `AGENTS.md`, `agent.md` and `docs/CAVIL_CONTEXT.md`.

## 3. Merge the updated starter-kit files into your existing clone

1. Download and extract `CAVIL_STARTER_KIT_POST_SCAFFOLD.zip` somewhere outside the repository.
2. Open Git Bash at the root of your already-cloned CAVIL repository.
3. Set `KIT` to the extracted `cavil_starter` folder. Replace the sample path below with your actual Downloads path.

```bash
KIT="/c/Users/<YOUR_USERNAME>/Downloads/cavil_starter"
```

Copy the maintained instruction files into the repository root:

```bash
cp -f "$KIT/AGENTS.md" ./AGENTS.md
cp -f "$KIT/agent.md" ./agent.md
cp -f "$KIT/PROMPTS.md" ./PROMPTS.md
cp -f "$KIT/README.md" ./README.md
cp -f "$KIT/work.md" ./work.md
cp -f "$KIT/.gitignore" ./.gitignore
```

Copy environment and dependency templates into the folders that already exist:

```bash
cp -f "$KIT/backend/.env.example" backend/.env.example
cp -f "$KIT/backend/requirements.txt" backend/requirements.txt
cp -f "$KIT/backend/requirements-ai.txt" backend/requirements-ai.txt
cp -f "$KIT/frontend/.env.example" frontend/.env.example
```

Copy the product context, PRD reference and visual references:

```bash
cp -f "$KIT/docs/CAVIL_CONTEXT.md" docs/CAVIL_CONTEXT.md
cp -f "$KIT/docs/CAVIL_PRD.pdf" docs/CAVIL_PRD.pdf
cp -a "$KIT/docs/design-reference/." docs/design-reference/
```

These commands do not recreate your backend/supporting directory tree. They copy the latest project guidance and assets into the existing folders. If you have already customized any of these exact instruction or template files, compare them before overwriting.

Confirm the old filename is not present:

```bash
ls agent.md
ls agend.md 2>/dev/null
```

Use `agent.md` from now on. If an obsolete `agend.md` remains in the repository and has no unique content, remove it after confirming its contents have been migrated:

```bash
rm agend.md
```

## 4. Frontend scaffold: do not overwrite existing work

Prompt 01 owns the initial frontend foundation. First inspect whether `frontend/package.json` exists.

```bash
if [ -f frontend/package.json ]; then
  echo "Next.js app already exists. Preserve it and extend it."
else
  echo "Next.js scaffold is not initialized. Prompt 01 must scaffold safely."
fi
```

If `frontend/package.json` does not exist, **do not run create-next-app directly inside a non-empty `frontend/` folder**. Prompt 01 instructs the coding agent to scaffold Next.js in a temporary sibling directory, then merge the scaffold into `frontend/` without overwriting the existing `.env.example`, design references, or supporting files. If a working Next.js app already exists, the agent must extend it rather than recreate it.

## 5. Commit the existing scaffold and starter instructions

Check the current state first:

```bash
git status
git branch --show-current
git remote -v
```

If the repository has no baseline commit yet and the remote is empty:

```bash
git branch -M main
git add -A
git diff --cached --check
git commit -m "chore: add CAVIL scaffold and project instructions"
git push -u origin main
```

If you already made a baseline commit, do not create another initialization commit. Commit only the newly merged starter-kit updates:

```bash
git add AGENTS.md agent.md PROMPTS.md README.md work.md .gitignore backend/.env.example backend/requirements.txt backend/requirements-ai.txt frontend/.env.example docs/CAVIL_CONTEXT.md docs/CAVIL_PRD.pdf docs/design-reference
git diff --cached --check
git commit -m "docs: add CAVIL build instructions and design references"
git push
```

Before proceeding, both teammates should see the same updated files on `main`:

```bash
git switch main
git pull --ff-only origin main
```

## 6. Python environment (both Aarushi and Oajjas)

Use Python 3.11 for the shared project environment. From the repository root:

```bash
cd backend
py -3.11 -m venv .venv
source .venv/Scripts/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Install the NLI/AI dependencies when Prompt 07 is about to be developed, or earlier if you want to smoke-test the model:

```bash
pip install -r requirements-ai.txt
```

Use CPU inference for the small NLI cross-encoder initially. Ollama runs the generative model separately. Do not spend time tuning CUDA unless profiling shows CPU inference is a bottleneck.

Exit the environment with:

```bash
deactivate
```

## 7. Open-weight model setup (both machines)

CAVIL's MVP must not rely on paid hosted LLM APIs. Both Aarushi and Oajjas should install Ollama and use the same local Qwen model:

```bash
ollama pull qwen3:4b
ollama list
ollama run qwen3:4b
```

Ollama's local API is normally available at `http://127.0.0.1:11434`. Local calls do not need an API key. Keep Ollama bound to localhost; do not expose port 11434 publicly.

| Component | Model/runtime | Purpose |
|---|---|---|
| Main reasoning and structured generation | `qwen3:4b` via Ollama | Decision brief interpretation, hypothesis decomposition, research plans and experiment drafts |
| Lower-resource fallback | `qwen3:1.7b` via Ollama | Use only if Qwen3 4B is too slow or unstable; record this change in benchmark runs |
| Passage/hypothesis relationship suggestion | `cross-encoder/nli-deberta-v3-small` locally | Entailment, contradiction and neutral/qualifying relation suggestions |
| Optional later voice input | Local Whisper | Not required for the MVP or hackathon core workflow |

Model and runtime licences are separate. Check the exact model card and serving-runtime licence before public release or redistribution. NLI does not determine whether a source is true; it only suggests a semantic relationship between a passage and a hypothesis.

## 8. Environment variables

Copy example files without overwriting any personal environment files:

```bash
cp -n backend/.env.example backend/.env
cp -n frontend/.env.example frontend/.env.local
```

`backend/.env` baseline:

```dotenv
APP_ENV=development
APP_NAME=CAVIL
API_HOST=127.0.0.1
API_PORT=8000
DATABASE_URL=sqlite+aiosqlite:///./cavil.db
CORS_ORIGINS='["http://localhost:3000","http://127.0.0.1:3000"]'
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_CHAT_MODEL=qwen3:4b
OLLAMA_TIMEOUT_SECONDS=120
NLI_MODEL=cross-encoder/nli-deberta-v3-small
HF_HOME=../.cache/huggingface
GITHUB_TOKEN=
USER_AGENT="CAVIL-dev/0.1 (replace-with-contact-email)"
MAX_HYPOTHESES=7
MAX_SOURCES_PER_HYPOTHESIS=6
MAX_TOTAL_FETCHED_PAGES=30
REQUEST_TIMEOUT_SECONDS=20
MAX_UPLOAD_MB=15
```

`frontend/.env.local` baseline:

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000/api/v1
```

Replace `USER_AGENT` with a project identifier and contact email before automated retrieval from services that require one. `GITHUB_TOKEN` is optional for public-source retrieval; it can help with rate limits. Keep all tokens in `.env`. No OpenAI, Gemini or Groq API key is required for the local MVP. Never expose private secrets via `NEXT_PUBLIC_` variables.

## 9. Start development in the right order

### Step A — Aarushi starts Prompt 01

From the repository root:

```bash
git switch main
git pull --ff-only origin main
git switch -c feat/visual-foundation
```

Run Prompt 01 from `PROMPTS.md` in your coding agent. It must read only `AGENTS.md`, `agent.md` and `docs/CAVIL_CONTEXT.md`. It establishes the black-and-white design system, landing page, wave component and minimal chat shell. It must preserve the existing backend/supporting directories. If the frontend is not yet a Next.js app, it scaffolds safely in a temporary sibling folder and merges without deleting existing files.

When Prompt 01 is complete:

```bash
git status
git diff --check
git add -A
git commit -m "feat: establish CAVIL visual foundation and landing wave"
git push -u origin feat/visual-foundation
```

Open a PR to `main`. Oajjas reviews it. Merge only after the landing page, wave, design tokens and responsive states work.

### Step B — Oajjas starts Prompt 02 after Prompt 01 is merged

```bash
git switch main
git pull --ff-only origin main
git switch -c feat/decision-chat-intake
```

Oajjas extends Aarushi's design system to build the agent chat and decision intake as a complete feature. He must not redesign the landing or replace the wave. He should agree the request/response contract with Aarushi before finalizing the AI integration.

### Step C — Continue in prompt order

Run Prompts 03–09 in the order and on the branches listed in `PROMPTS.md`. Each prompt states its owner, branch, dependency, copy-ready instructions, commit message and next branch command. Do not start a dependent feature before its prerequisite PR has merged to `main`.

### Step D — Joint integration

After Prompts 01–09 are merged, both teammates run Prompt 10 on `feat/e2e-release-hardening` and test the complete workflow against the same labelled demo data.

## 10. Git workflow for every feature

- `main` is the integration branch.
- One prompt = one feature branch and one PR.
- Branch only from an up-to-date `main`.
- The named feature owner owns the branch and final commit; the other teammate reviews.
- Never push to the other person's feature branch or force-push a shared branch.

Start a feature:

```bash
git switch main
git pull --ff-only origin main
git switch -c feat/feature-name
```

Before commit and push:

```bash
git status
git diff --check
git add -A
git commit -m "feat: describe the feature"
git push -u origin feat/feature-name
```

After PR merge:

```bash
git switch main
git pull --ff-only origin main
git fetch --prune
```

## 11. Definition of ready before the next prompt

Do not move to the next prompt until the current feature has:

- A working vertical slice, not just placeholder UI or mocked results.
- Agreed API request/response contracts and matching TypeScript/Pydantic types.
- Loading, empty, validation, partial-result, error and success states where applicable.
- Tests for the feature's core logic and integration points.
- No committed `.env`, private dataset, local database, model cache or model weights.
- A brief handoff describing changed files, tests run, known limitations and the next prompt.

**Immediate next action:** merge these updated instruction files into the already-scaffolded repository, commit them if needed, then Aarushi starts Prompt 01. Oajjas waits until Prompt 01 is merged before starting Prompt 02.
