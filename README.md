# CAVIL

Autonomous product decision intelligence for startups. **Challenge the bet before you build.**

## Current repository status

The backend and supporting directory structure have already been created. This starter kit is a **post-scaffold update**: merge its instruction files, environment templates, dependencies and documentation into the existing clone. Do not rerun directory-creation commands or replace existing implementation files.

## Agent context and working agreements

- `AGENTS.md` — coding-agent entry point and reading boundary.
- `agent.md` — persistent product, engineering, design, ownership and Git rules.
- `docs/CAVIL_CONTEXT.md` — concise product context; the only product-context file coding agents should read.
- `PROMPTS.md` — ordered feature prompts, owners, branches and merge commands.
- `work.md` — human setup guide and the next steps after the directory scaffold.
- `docs/CAVIL_PRD.pdf` — detailed human reference; coding agents must not read it unless a human explicitly requests it.

## MVP entry point

Existing B2B SaaS feature-rollout decision using internal synthetic CSVs plus real public competitor evidence. CAVIL must produce a source-linked evidence matrix and a human-approved experiment. It must not deploy a feature or make the final decision.

## Feature-wise ownership

Aarushi owns the initial visual foundation and core AI intelligence features. Oajjas takes over continued product UI after the visual foundation is merged and owns subsequent feature slices, including their supporting API work. Both own final end-to-end integration. This is not a permanent frontend/backend split.

## Local run

Follow `work.md` for the Windows Git Bash setup. The shared model is local Ollama `qwen3:4b`; the local NLI model is `cross-encoder/nli-deberta-v3-small`. No paid hosted inference API is required for the MVP.

## Design references

See `docs/design-reference/` for the supplied Clara references. Recreate the restrained black-and-white editorial direction and animated wireframe wave; do not copy Clara's product content or branding.
