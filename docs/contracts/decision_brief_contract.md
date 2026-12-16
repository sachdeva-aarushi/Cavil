# Decision Brief & Investigation Gate Contract

**Scope:** CAVIL Prompt 02 (Main Agent Chat & Decision Intake)  
**Target Consumers:** Prompt 03 (Hypothesis Decomposition & Adversarial Research Engine — Aarushi) and Frontend Client (`frontend/src/types/decision.ts`, `frontend/src/lib/api/decisions.ts`)  
**Source of Truth:**
- `backend/app/schemas/decision.py`
- `backend/app/api/routes/decisions.py`
- `backend/app/api/routes/health.py`
- `backend/app/services/brief_intake.py`

---

## 1. Shared Enums & Value Sets

| Type | Allowed Values | Notes |
| --- | --- | --- |
| `DecisionStatus` | `"draft"`, `"needs_clarification"`, `"confirmed"` | `"needs_clarification"` when any required brief field is missing; `"draft"` when all required fields are populated but not yet confirmed; `"confirmed"` after `POST /confirm`. |
| `DecisionType` | `"feature_rollout"`, `"pricing_packaging"`, `"segment_expansion"`, `"workflow_change"`, `"other"` | Defaults to `"feature_rollout"` when omitted or not inferred. |
| `BriefFieldKey` | `"company_context"`, `"proposed_decision"`, `"target_segment"`, `"desired_outcome"`, `"constraints"`, `"known_evidence"` | Required for confirmation: `proposed_decision`, `target_segment`, `desired_outcome`, `company_context`. Recommended (optional): `constraints`, `known_evidence`. |
| `GapSeverity` | `"required"`, `"recommended"` | Controls `can_confirm` and `422 BRIEF_INCOMPLETE` enforcement. |
| `MessageRole` | `"founder"`, `"cavil"`, `"system"` | Intake thread message speaker. |

---

## 2. Schemas

### `DecisionBrief`
```json
{
  "company_context": "string | null",
  "proposed_decision": "string | null",
  "target_segment": "string | null",
  "desired_outcome": "string | null",
  "constraints": "string | null",
  "known_evidence": "string | null",
  "decision_type": "feature_rollout | pricing_packaging | segment_expansion | workflow_change | other"
}
```

### `DecisionBriefPatch`
All fields optional (`undefined` = leave unchanged; `null` or blank string = clear field):
```json
{
  "company_context": "string | null",
  "proposed_decision": "string | null",
  "target_segment": "string | null",
  "desired_outcome": "string | null",
  "constraints": "string | null",
  "known_evidence": "string | null",
  "decision_type": "DecisionType | null"
}
```

### `MissingFieldItem`
```json
{
  "field": "BriefFieldKey",
  "label": "string",
  "severity": "required | recommended",
  "question": "string",
  "reason": "string"
}
```

### `DecisionMessage`
```json
{
  "message_id": "MSG-XXXXXXXX",
  "decision_id": "DEC-XXXXXX",
  "role": "founder | cavil | system",
  "content": "string",
  "extracted_fields": ["BriefFieldKey"],
  "asked_fields": ["BriefFieldKey"],
  "created_at": "ISO-8601 UTC datetime"
}
```
Note: `extracted_fields` is populated on `founder` messages for fields extracted from that turn; `asked_fields` is populated on `cavil` messages listing missing fields requested in that reply.

### `WorkflowStageGate`
```json
{
  "research_unlocked": "boolean",
  "blocked_reason": "string | null",
  "next_stage": "hypothesis_decomposition"
}
```

### `DecisionDetailResponse`
```json
{
  "decision_id": "DEC-XXXXXX",
  "title": "string",
  "status": "draft | needs_clarification | confirmed",
  "brief": "DecisionBrief",
  "missing_fields": ["MissingFieldItem"],
  "can_confirm": "boolean",
  "research_gate": "WorkflowStageGate",
  "messages": ["DecisionMessage"],
  "confirmed_at": "ISO-8601 UTC datetime | null",
  "created_at": "ISO-8601 UTC datetime",
  "updated_at": "ISO-8601 UTC datetime"
}
```

### `DecisionSummaryItem` & `DecisionListResponse`
```json
{
  "items": [
    {
      "decision_id": "DEC-XXXXXX",
      "title": "string",
      "status": "draft | needs_clarification | confirmed",
      "can_confirm": "boolean",
      "research_unlocked": "boolean",
      "missing_required_count": "integer",
      "created_at": "ISO-8601 UTC datetime",
      "updated_at": "ISO-8601 UTC datetime"
    }
  ]
}
```

---

## 3. Endpoints

| Method & Path | Request Body | Success Status & Response | Error Statuses |
| --- | --- | --- | --- |
| `GET /api/health` | — | `200 OK` `{ "status": "ok", "app": "CAVIL", "environment": "development" }` | — |
| `POST /api/decisions` | Optional `CreateDecisionRequest` (`initial_prompt`, `title`, `brief`) | `201 Created` `DecisionDetailResponse` | `422` (schema validation) |
| `GET /api/decisions` | — | `200 OK` `DecisionListResponse` (ordered by `updated_at` desc) | — |
| `GET /api/decisions/{decision_id}` | — | `200 OK` `DecisionDetailResponse` | `404 DECISION_NOT_FOUND` |
| `POST /api/decisions/{decision_id}/messages` | `AddMessageRequest` (`content` non-blank, optional `target_field`) | `200 OK` `DecisionDetailResponse` | `404 DECISION_NOT_FOUND`, `422` (blank/invalid) |
| `PATCH /api/decisions/{decision_id}` | `UpdateDecisionRequest` (`title`, `brief`) | `200 OK` `DecisionDetailResponse` | `404 DECISION_NOT_FOUND`, `422` (schema validation) |
| `POST /api/decisions/{decision_id}/confirm` | Optional `ConfirmDecisionRequest` (`confirmed_by`) | `200 OK` `DecisionDetailResponse` | `404 DECISION_NOT_FOUND`, `422 BRIEF_INCOMPLETE` |
| `POST /api/decisions/{decision_id}/restart` | Optional `RestartDecisionRequest` (`mode: "reset_current"`) | `200 OK` `DecisionDetailResponse` | `404 DECISION_NOT_FOUND`, `422` (schema validation) |
| `DELETE /api/decisions/{decision_id}` | — | `204 No Content` (empty body) | `404 DECISION_NOT_FOUND` |
| `POST /api/decisions/{decision_id}/investigations` | — (Prompt 02 gate; Prompt 03 may add optional run options) | Prompt 02: gate stub returns `501` when confirmed; Prompt 03 replaces `501` with active investigation creation (`201`/`200`) | `404 DECISION_NOT_FOUND`, `409 BRIEF_NOT_CONFIRMED`, `501 HYPOTHESIS_ENGINE_PENDING` (Prompt 02 placeholder) |

### Confirmation & Mutation Invariants
- `can_confirm` is `true` if and only if all 4 required fields (`proposed_decision`, `target_segment`, `desired_outcome`, `company_context`) are non-empty.
- If a `confirmed` decision is modified via `PATCH /api/decisions/{decision_id}` (changing any `brief` field or `decision_type`) or via `POST /api/decisions/{decision_id}/messages` (updating any brief field or `decision_type`), `confirmed_at` is reset to `null`, `research_gate.research_unlocked` reverts to `false`, and `status` reverts to `"draft"` or `"needs_clarification"`.
- `POST /api/decisions/{decision_id}/restart` resets `title` to `"Untitled Decision Brief"`, clears all 6 brief fields, resets `decision_type` to `"feature_rollout"`, deletes all `DecisionMessageRecord` rows for the decision, sets `status` to `"needs_clarification"`, sets `confirmed_at` to `null`, and re-locks `research_gate`.

---

## 4. Error Codes & Payloads

All domain HTTP errors return FastAPI's `{ "detail": { ... } }` envelope:

| HTTP Status | `detail.code` | When Raised | Additional `detail` Fields |
| --- | --- | --- | --- |
| `404` | `DECISION_NOT_FOUND` | `decision_id` does not exist | `message`, `decision_id` |
| `422` | `BRIEF_INCOMPLETE` | `POST /confirm` called while >=1 required field is missing | `message`, `missing_fields: MissingFieldItem[]` |
| `409` | `BRIEF_NOT_CONFIRMED` | `POST /investigations` called when `status != "confirmed"` | `message`, `decision_id`, `status`, `missing_fields: MissingFieldItem[]` |
| `501` | `HYPOTHESIS_ENGINE_PENDING` | Prompt 02 placeholder when `POST /investigations` is called on a `confirmed` brief | `message`, `decision_id`, `confirmed_brief: DecisionBrief` |

FastAPI/Pydantic request validation errors (e.g., whitespace-only `AddMessageRequest.content`) return standard HTTP `422` with `detail` as a list of validation error objects.

---

## 5. Example Payloads

### 5.1 `DecisionDetailResponse` — `needs_clarification`
Returned by `POST /api/decisions` with a partial prompt:
```json
{
  "decision_id": "DEC-A1B2C3",
  "title": "Build an AI-assisted incident remediation feature for mid-market DevOps teams",
  "status": "needs_clarification",
  "brief": {
    "company_context": null,
    "proposed_decision": "Build an AI-assisted incident remediation feature for mid-market DevOps teams",
    "target_segment": "mid-market DevOps teams",
    "desired_outcome": null,
    "constraints": null,
    "known_evidence": null,
    "decision_type": "feature_rollout"
  },
  "missing_fields": [
    {
      "field": "desired_outcome",
      "label": "Desired Outcome",
      "severity": "required",
      "question": "What measurable customer or business outcome do you expect this decision to improve?",
      "reason": "Hypotheses and experiment metrics require an explicit success target."
    },
    {
      "field": "company_context",
      "label": "Company Context",
      "severity": "required",
      "question": "Briefly, what does your company do and what stage or scale are you at?",
      "reason": "Context scopes relevance and constrains what counts as comparable evidence."
    },
    {
      "field": "constraints",
      "label": "Constraints",
      "severity": "recommended",
      "question": "Are there timeline, engineering, compliance, or human-in-the-loop constraints?",
      "reason": "Constraints shape guardrail metrics and keep experiment proposals realistic."
    },
    {
      "field": "known_evidence",
      "label": "Known Evidence",
      "severity": "recommended",
      "question": "What internal data (tickets, feature requests, usage) or competitor context do you already have?",
      "reason": "Surfacing existing signals early helps focus supporting and disconfirming research."
    }
  ],
  "can_confirm": false,
  "research_gate": {
    "research_unlocked": false,
    "blocked_reason": "Confirm the Decision Brief before starting hypothesis decomposition and research.",
    "next_stage": "hypothesis_decomposition"
  },
  "messages": [
    {
      "message_id": "MSG-11223344",
      "decision_id": "DEC-A1B2C3",
      "role": "founder",
      "content": "Should we build an AI-assisted incident remediation feature for mid-market DevOps teams?",
      "extracted_fields": ["proposed_decision", "target_segment"],
      "asked_fields": [],
      "created_at": "2026-12-16T12:00:00Z"
    },
    {
      "message_id": "MSG-55667788",
      "decision_id": "DEC-A1B2C3",
      "role": "cavil",
      "content": "Captured: Proposed Decision, Target Segment.\nBefore you can confirm this Decision Brief and unlock research, please clarify:\n- Desired Outcome: What measurable customer or business outcome do you expect this decision to improve?\n- Company Context: Briefly, what does your company do and what stage or scale are you at?\nOptional context you can also share now or later: Constraints, Known Evidence.",
      "extracted_fields": [],
      "asked_fields": ["desired_outcome", "company_context"],
      "created_at": "2026-12-16T12:00:00.000001Z"
    }
  ],
  "confirmed_at": null,
  "created_at": "2026-12-16T12:00:00Z",
  "updated_at": "2026-12-16T12:00:00Z"
}
```

### 5.2 `DecisionDetailResponse` — `draft`
All required fields populated (`can_confirm: true`), optional recommended fields still open, awaiting human confirmation:
```json
{
  "decision_id": "DEC-A1B2C3",
  "title": "Build an AI-assisted incident remediation feature for mid-market DevOps teams",
  "status": "draft",
  "brief": {
    "company_context": "Early-stage B2B SaaS observability startup with 450 customers",
    "proposed_decision": "Build an AI-assisted incident remediation feature for mid-market DevOps teams",
    "target_segment": "mid-market DevOps teams",
    "desired_outcome": "reduce MTTR by 30%",
    "constraints": null,
    "known_evidence": null,
    "decision_type": "feature_rollout"
  },
  "missing_fields": [
    {
      "field": "constraints",
      "label": "Constraints",
      "severity": "recommended",
      "question": "Are there timeline, engineering, compliance, or human-in-the-loop constraints?",
      "reason": "Constraints shape guardrail metrics and keep experiment proposals realistic."
    },
    {
      "field": "known_evidence",
      "label": "Known Evidence",
      "severity": "recommended",
      "question": "What internal data (tickets, feature requests, usage) or competitor context do you already have?",
      "reason": "Surfacing existing signals early helps focus supporting and disconfirming research."
    }
  ],
  "can_confirm": true,
  "research_gate": {
    "research_unlocked": false,
    "blocked_reason": "Confirm the Decision Brief before starting hypothesis decomposition and research.",
    "next_stage": "hypothesis_decomposition"
  },
  "messages": [
    {
      "message_id": "MSG-99AABBCC",
      "decision_id": "DEC-A1B2C3",
      "role": "cavil",
      "content": "Captured: Company Context, Desired Outcome.\nAll required Decision Brief fields are complete, so you can confirm the brief to unlock hypothesis decomposition.\nRecommended context still missing (optional):\n- Constraints: Are there timeline, engineering, compliance, or human-in-the-loop constraints?\n- Known Evidence: What internal data (tickets, feature requests, usage) or competitor context do you already have?",
      "extracted_fields": [],
      "asked_fields": ["constraints", "known_evidence"],
      "created_at": "2026-12-16T12:01:00.000001Z"
    }
  ],
  "confirmed_at": null,
  "created_at": "2026-12-16T12:00:00Z",
  "updated_at": "2026-12-16T12:01:00Z"
}
```

### 5.3 `DecisionDetailResponse` — `confirmed`
Returned after `POST /api/decisions/{decision_id}/confirm`:
```json
{
  "decision_id": "DEC-A1B2C3",
  "title": "AI Incident Remediation Pilot",
  "status": "confirmed",
  "brief": {
    "company_context": "Early-stage B2B SaaS observability startup with 450 customers",
    "proposed_decision": "Build an AI-assisted incident remediation feature for mid-market DevOps teams",
    "target_segment": "mid-market DevOps teams",
    "desired_outcome": "reduce MTTR by 30%",
    "constraints": "2 engineers for 6 weeks; human-in-the-loop approval required",
    "known_evidence": "None provided by founder at intake",
    "decision_type": "feature_rollout"
  },
  "missing_fields": [],
  "can_confirm": true,
  "research_gate": {
    "research_unlocked": true,
    "blocked_reason": null,
    "next_stage": "hypothesis_decomposition"
  },
  "messages": [],
  "confirmed_at": "2026-12-16T12:02:00Z",
  "created_at": "2026-12-16T12:00:00Z",
  "updated_at": "2026-12-16T12:02:00Z"
}
```

### 5.4 `409 Conflict` — Gate Block (`BRIEF_NOT_CONFIRMED`)
Returned by `POST /api/decisions/{decision_id}/investigations` when `status != "confirmed"`:
```json
{
  "detail": {
    "code": "BRIEF_NOT_CONFIRMED",
    "message": "Research is blocked until the founder confirms the Decision Brief.",
    "decision_id": "DEC-A1B2C3",
    "status": "needs_clarification",
    "missing_fields": [
      {
        "field": "desired_outcome",
        "label": "Desired Outcome",
        "severity": "required",
        "question": "What measurable customer or business outcome do you expect this decision to improve?",
        "reason": "Hypotheses and experiment metrics require an explicit success target."
      }
    ]
  }
}
```

### 5.5 `422 Unprocessable Content` — Incomplete Confirmation (`BRIEF_INCOMPLETE`)
Returned by `POST /api/decisions/{decision_id}/confirm` when one or more required fields are missing:
```json
{
  "detail": {
    "code": "BRIEF_INCOMPLETE",
    "message": "Cannot confirm Decision Brief until all required fields are populated.",
    "missing_fields": [
      {
        "field": "company_context",
        "label": "Company Context",
        "severity": "required",
        "question": "Briefly, what does your company do and what stage or scale are you at?",
        "reason": "Context scopes relevance and constrains what counts as comparable evidence."
      }
    ]
  }
}
```

---

## 6. Prompt 03 Handoff Contract (`POST /api/decisions/{decision_id}/investigations`)

### Current Prompt 02 Gate Behavior (`501 HYPOTHESIS_ENGINE_PENDING`)
When `POST /api/decisions/{decision_id}/investigations` is called on a **confirmed** brief (`status == "confirmed"`), `attempt_investigation_gate_service` records a `WorkflowEventRecord(stage="research_gate", status="pending")` and returns HTTP `501`:
```json
{
  "detail": {
    "code": "HYPOTHESIS_ENGINE_PENDING",
    "message": "Decision Brief is confirmed and ready for Prompt 03 hypothesis decomposition.",
    "decision_id": "DEC-A1B2C3",
    "confirmed_brief": {
      "company_context": "Early-stage B2B SaaS observability startup with 450 customers",
      "proposed_decision": "Build an AI-assisted incident remediation feature for mid-market DevOps teams",
      "target_segment": "mid-market DevOps teams",
      "desired_outcome": "reduce MTTR by 30%",
      "constraints": "2 engineers for 6 weeks; human-in-the-loop approval required",
      "known_evidence": "None provided by founder at intake",
      "decision_type": "feature_rollout"
    }
  }
}
```

### Prompt 03 Integration Rules (for Aarushi)
1. **Preserve the confirmation gate:** Prompt 03 MUST continue to load the `DecisionRecord` via `DecisionNotFoundError` (`404 DECISION_NOT_FOUND`) and enforce `record.status == "confirmed"` (`409 BRIEF_NOT_CONFIRMED`) before creating or running an investigation.
2. **Consume `confirmed_brief` directly:** `DecisionBrief` (`company_context`, `proposed_decision`, `target_segment`, `desired_outcome`, `constraints`, `known_evidence`, `decision_type`) is the authoritative structured input to `S0 decision_interpreter` / `S1 hypothesis_decomposer`.
3. **Replace `HypothesisEnginePendingError` (`501`):** Once Prompt 03 creates an investigation and decomposes 3–7 falsifiable hypotheses, `POST /api/decisions/{decision_id}/investigations` should return `200`/`201` with the investigation record (`investigation_id`, `decision_id`, `status`, `hypotheses`, etc.) rather than raising `501`.
4. **Respect confirmation invalidation:** If the founder edits the brief (`PATCH /api/decisions/{decision_id}`), sends a brief-modifying chat message, or clicks Restart (`POST /api/decisions/{decision_id}/restart`), `status` drops out of `"confirmed"` and `research_gate.research_unlocked` becomes `false` again—subsequent `POST /investigations` calls must be blocked with `409 BRIEF_NOT_CONFIRMED` until re-confirmed.
