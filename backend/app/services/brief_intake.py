from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import (
    DecisionMessageRecord,
    DecisionRecord,
    WorkflowEventRecord,
    utcnow,
)
from app.schemas.decision import (
    AddMessageRequest,
    BriefFieldKey,
    ConfirmDecisionRequest,
    CreateDecisionRequest,
    DecisionBrief,
    DecisionDetailResponse,
    DecisionListResponse,
    DecisionMessage,
    DecisionStatus,
    DecisionSummaryItem,
    DecisionType,
    GapSeverity,
    MissingFieldItem,
    RestartDecisionRequest,
    UpdateDecisionRequest,
    WorkflowStageGate,
)

DEFAULT_TITLE = "Untitled Decision Brief"
NONE_PROVIDED_TEXT = "None provided by founder at intake"

FIELD_ORDER: tuple[BriefFieldKey, ...] = (
    "proposed_decision",
    "target_segment",
    "desired_outcome",
    "company_context",
    "constraints",
    "known_evidence",
)

REQUIRED_FIELDS: frozenset[BriefFieldKey] = frozenset(
    {
        "proposed_decision",
        "target_segment",
        "desired_outcome",
        "company_context",
    }
)

RECOMMENDED_FIELDS: frozenset[BriefFieldKey] = frozenset(
    {
        "constraints",
        "known_evidence",
    }
)

FIELD_METADATA: dict[BriefFieldKey, dict[str, Any]] = {
    "proposed_decision": {
        "label": "Proposed Decision",
        "severity": "required",
        "question": "What specific product, feature, pricing, or workflow decision are you considering?",
        "reason": "CAVIL needs a concrete bet to decompose into falsifiable hypotheses.",
    },
    "target_segment": {
        "label": "Target Segment",
        "severity": "required",
        "question": "Which specific customer segment or user role is this decision aimed at?",
        "reason": "Evidence and experiment cohorts depend on who you are evaluating this for.",
    },
    "desired_outcome": {
        "label": "Desired Outcome",
        "severity": "required",
        "question": "What measurable customer or business outcome do you expect this decision to improve?",
        "reason": "Hypotheses and experiment metrics require an explicit success target.",
    },
    "company_context": {
        "label": "Company Context",
        "severity": "required",
        "question": "Briefly, what does your company do and what stage or scale are you at?",
        "reason": "Context scopes relevance and constrains what counts as comparable evidence.",
    },
    "constraints": {
        "label": "Constraints",
        "severity": "recommended",
        "question": "Are there timeline, engineering, compliance, or human-in-the-loop constraints?",
        "reason": "Constraints shape guardrail metrics and keep experiment proposals realistic.",
    },
    "known_evidence": {
        "label": "Known Evidence",
        "severity": "recommended",
        "question": "What internal data (tickets, feature requests, usage) or competitor context do you already have?",
        "reason": "Surfacing existing signals early helps focus supporting and disconfirming research.",
    },
}

LABEL_TO_FIELD: dict[str, str] = {
    "company": "company_context",
    "company context": "company_context",
    "context": "company_context",
    "about": "company_context",
    "startup": "company_context",
    "organization": "company_context",
    "decision": "proposed_decision",
    "proposed decision": "proposed_decision",
    "feature": "proposed_decision",
    "proposal": "proposed_decision",
    "bet": "proposed_decision",
    "idea": "proposed_decision",
    "segment": "target_segment",
    "target": "target_segment",
    "target segment": "target_segment",
    "audience": "target_segment",
    "icp": "target_segment",
    "customers": "target_segment",
    "users": "target_segment",
    "outcome": "desired_outcome",
    "desired outcome": "desired_outcome",
    "goal": "desired_outcome",
    "objective": "desired_outcome",
    "metric": "desired_outcome",
    "success metric": "desired_outcome",
    "kpi": "desired_outcome",
    "constraints": "constraints",
    "constraint": "constraints",
    "guardrails": "constraints",
    "limits": "constraints",
    "limitations": "constraints",
    "timeline": "constraints",
    "budget": "constraints",
    "evidence": "known_evidence",
    "known evidence": "known_evidence",
    "data": "known_evidence",
    "signals": "known_evidence",
    "sources": "known_evidence",
    "existing evidence": "known_evidence",
    "type": "decision_type",
    "decision type": "decision_type",
}

_LABEL_PATTERN = re.compile(
    r"^\s*(?:[-*]\s*)?("
    + "|".join(sorted((re.escape(k) for k in LABEL_TO_FIELD), key=len, reverse=True))
    + r")\s*:\s*(.+)$",
    re.IGNORECASE,
)

_COMPANY_CONTEXT_HINT_RE = re.compile(
    r"\b(?:b2b\s+saas|saas\s+(?:startup|company|platform)|"
    r"(?:pre-?seed|seed|series\s+[a-e]|early|growth)[- ]stage(?:\s+(?:startup|company|team|b2b|saas))?|"
    r"bootstrapped(?:\s+(?:startup|company|saas|team))?|"
    r"\d+\s*[- ]?(?:person|people|employees?|staff|headcount|engineers?)\b|"
    r"(?:team|company|startup|org|organization)\s+of\s+\d+|"
    r"startup\s+with\s+\d+)\b",
    re.IGNORECASE,
)

_OUTCOME_VERBS = (
    r"reduce|cut|decrease|lower|improve|increase|boost|grow|accelerate|"
    r"save|shorten|eliminate|retain|convert|drive|achieve|raise|lift|prevent"
)

_NEGATIVE_GENERIC_RE = re.compile(
    r"^(?:none|no|n/?a|nothing|none\s+yet|not\s+yet|not\s+applicable|"
    r"skip|no\s+idea|unsure|not\s+sure)\.?$",
    re.IGNORECASE,
)
_NEGATIVE_EVIDENCE_RE = re.compile(
    r"\b(?:no\s+(?:prior|known|existing)?\s*evidence(?:\s+yet)?|"
    r"don'?t\s+have\s+(?:any\s+)?evidence|do\s+not\s+have\s+(?:any\s+)?evidence|"
    r"no\s+internal\s+data(?:\s+yet)?)\b",
    re.IGNORECASE,
)
_NEGATIVE_CONSTRAINTS_RE = re.compile(
    r"\b(?:no\s+(?:specific|hard|known)?\s*constraints(?:\s+yet)?|"
    r"no\s+budget\s+or\s+timeline\s+constraints|no\s+guardrails\s+yet)\b",
    re.IGNORECASE,
)


class DecisionNotFoundError(Exception):
    """Raised when a decision_id does not exist."""

    def __init__(self, decision_id: str) -> None:
        self.decision_id = decision_id
        super().__init__(f"Decision '{decision_id}' was not found.")


class BriefIncompleteError(Exception):
    """Raised when confirmation is attempted before required fields are filled."""

    def __init__(self, missing_fields: list[MissingFieldItem]) -> None:
        self.missing_fields = missing_fields
        super().__init__(
            "Cannot confirm Decision Brief until all required fields are populated."
        )


class BriefNotConfirmedError(Exception):
    """Raised when downstream research is requested before brief confirmation."""

    def __init__(
        self,
        decision_id: str,
        status: DecisionStatus,
        missing_fields: list[MissingFieldItem],
    ) -> None:
        self.decision_id = decision_id
        self.status = status
        self.missing_fields = missing_fields
        super().__init__(
            "Research is blocked until the founder confirms the Decision Brief."
        )


class HypothesisEnginePendingError(Exception):
    """Raised when brief is confirmed and ready for Prompt 03 hypothesis engine."""

    def __init__(self, decision_id: str, confirmed_brief: DecisionBrief) -> None:
        self.decision_id = decision_id
        self.confirmed_brief = confirmed_brief
        super().__init__(
            "Decision Brief is confirmed and ready for Prompt 03 hypothesis decomposition."
        )


def _clean_text(value: str | None) -> str | None:
    """Normalize whitespace and convert blank strings to None."""
    if value is None:
        return None
    cleaned = re.sub(r"\s+", " ", value).strip()
    return cleaned or None


def _split_sentences(text: str) -> list[str]:
    """Split text into sentence-like chunks without breaking decimals."""
    parts = re.split(r"(?<=[.?!])\s+|\n+", text.strip())
    return [part.strip() for part in parts if part.strip()]


def _infer_decision_type(text: str | None) -> DecisionType:
    """Deterministically infer decision_type from decision text."""
    if not text:
        return "feature_rollout"
    lowered = text.lower()
    if any(
        kw in lowered
        for kw in (
            "pricing",
            "packaging",
            "tier",
            "usage-based",
            "seat-based",
            "subscription",
            "paywall",
            "freemium",
            "monetiz",
        )
    ):
        return "pricing_packaging"
    if re.search(
        r"\b(?:expand(?:ing)?\b[^.?!]*\binto|new\s+segment|new\s+market|"
        r"segment\s+expansion|new\s+vertical|upmarket|downmarket)\b",
        lowered,
    ):
        return "segment_expansion"
    if any(
        kw in lowered
        for kw in (
            "workflow change",
            "onboarding flow",
            "approval flow",
            "internal process",
            "replace manual",
            "process change",
        )
    ):
        return "workflow_change"
    if any(
        kw in lowered
        for kw in (
            "feature",
            "build",
            "roll out",
            "rollout",
            "launch",
            "copilot",
            "assistant",
            "remediation",
            "integration",
            "dashboard",
            "ai-assisted",
        )
    ):
        return "feature_rollout"
    return "feature_rollout"


def _normalize_decision_type(raw_value: str) -> DecisionType | None:
    """Map user-provided decision type labels to allowed DecisionType literals."""
    normalized = raw_value.strip().lower().replace("-", "_").replace(" ", "_")
    mapping: dict[str, DecisionType] = {
        "feature_rollout": "feature_rollout",
        "feature": "feature_rollout",
        "pricing_packaging": "pricing_packaging",
        "pricing": "pricing_packaging",
        "segment_expansion": "segment_expansion",
        "expansion": "segment_expansion",
        "workflow_change": "workflow_change",
        "workflow": "workflow_change",
        "other": "other",
    }
    return mapping.get(normalized)


def derive_title(
    proposed_decision: str | None = None,
    initial_prompt: str | None = None,
    explicit_title: str | None = None,
) -> str:
    """Derive a concise readable title from explicit title, proposed_decision, or prompt."""
    cleaned_explicit = _clean_text(explicit_title)
    if cleaned_explicit:
        return cleaned_explicit[:120]

    candidate = _clean_text(proposed_decision) or _clean_text(initial_prompt)
    if not candidate:
        return DEFAULT_TITLE

    candidate = re.sub(
        r"^(?:should we|whether to|we are considering|we want to|considering|evaluate whether to)\s+",
        "",
        candidate,
        flags=re.IGNORECASE,
    )
    candidate = candidate.rstrip("?.! ").strip()
    if not candidate:
        return DEFAULT_TITLE

    if len(candidate) > 84:
        truncated = candidate[:81].rsplit(" ", 1)[0].strip()
        candidate = f"{truncated or candidate[:81]}..."

    return candidate[0].upper() + candidate[1:]


_INLINE_LABEL_SPLIT_RE = re.compile(
    r"(?:^|(?<=[\s.;,|]))("
    + "|".join(sorted((re.escape(k) for k in LABEL_TO_FIELD), key=len, reverse=True))
    + r")\s*:",
    re.IGNORECASE,
)


def _extract_labeled_fields(text: str) -> tuple[dict[str, str], str]:
    """Extract explicit `Label: value` pairs (multi-line or inline) and return remaining text."""
    extracted: dict[str, str] = {}
    unlabeled_lines: list[str] = []
    active_key: str | None = None

    # Split inline multi-label inputs like "Company: X. Segment: Y. Outcome: Z"
    normalized_lines: list[str] = []
    for raw_line in text.splitlines():
        matches = list(_INLINE_LABEL_SPLIT_RE.finditer(raw_line))
        if len(matches) > 1:
            prefix = raw_line[: matches[0].start()].strip(" .;,|")
            if prefix:
                normalized_lines.append(prefix)
            for idx, match in enumerate(matches):
                start = match.start(1)
                end = matches[idx + 1].start() if idx + 1 < len(matches) else len(raw_line)
                chunk = raw_line[start:end].strip(" .;,|")
                if chunk:
                    normalized_lines.append(chunk)
        else:
            normalized_lines.append(raw_line)

    for raw_line in normalized_lines:
        stripped = raw_line.strip()
        if not stripped:
            active_key = None
            continue

        match = _LABEL_PATTERN.match(stripped)
        if match:
            raw_label = match.group(1).strip().lower()
            raw_value = match.group(2).strip()
            mapped_key = LABEL_TO_FIELD.get(raw_label)
            if mapped_key and raw_value:
                extracted[mapped_key] = raw_value
                active_key = mapped_key
                continue

        if active_key and not stripped.startswith(("-", "*")):
            # Append continuation lines if they don't start with a new label.
            extracted[active_key] = f"{extracted[active_key]} {stripped}".strip()
        else:
            active_key = None
            unlabeled_lines.append(stripped)

    return extracted, "\n".join(unlabeled_lines)


def _extract_natural_cues(
    text: str,
    *,
    allow_decision_fallback: bool = False,
) -> dict[BriefFieldKey, str]:
    """Extract structured brief fields from unlabeled natural language text."""
    found: dict[BriefFieldKey, str] = {}
    cleaned = text.strip()
    if not cleaned:
        return found

    sentences = _split_sentences(cleaned)

    # 1. Explicit negative replies for recommended fields
    if _NEGATIVE_EVIDENCE_RE.search(cleaned):
        found["known_evidence"] = NONE_PROVIDED_TEXT
    if _NEGATIVE_CONSTRAINTS_RE.search(cleaned):
        found["constraints"] = NONE_PROVIDED_TEXT

    # 2. Company context cues
    for sentence in sentences:
        if "company_context" in found:
            break
        if _NEGATIVE_EVIDENCE_RE.search(sentence) or _NEGATIVE_CONSTRAINTS_RE.search(sentence):
            continue
        if re.match(
            r"^(?:we(?:'re| are)|our company(?:\s+is)?|my startup(?:\s+is)?|as\s+a|we\s+run)\b",
            sentence,
            re.IGNORECASE,
        ) and not re.match(r"^we\s+are\s+considering\b", sentence, re.IGNORECASE):
            # Strip trailing "Should we ..." if concatenated in one sentence.
            ctx = re.split(r"\bshould\s+we\b", sentence, maxsplit=1, flags=re.IGNORECASE)[0]
            ctx = ctx.strip(" .,-")
            if ctx:
                found["company_context"] = ctx
                break
        if _COMPANY_CONTEXT_HINT_RE.search(sentence) and not re.match(
            r"^(?:should\s+we|build|launch|roll\s+out)\b", sentence, re.IGNORECASE
        ):
            found["company_context"] = sentence.rstrip(".")
            break

    # 3. Target segment cues
    segment_patterns = (
        r"\btarget(?:ing|ed\s+at|\s+segment(?:\s+is|:)?|\s+audience(?:\s+is|:)?|\s+customers?(?:\s+are|:)?)\s+([^.;?!\n]{3,90}?)(?=\s+(?:to|in order to|so that|with|within|because|without|compared)\b|[.;?!\n]|$)",
        r"\baimed\s+at\s+([^.;?!\n]{3,90}?)(?=\s+(?:to|in order to|so that|with|within|because|without|compared)\b|[.;?!\n]|$)",
        r"\bexpand(?:ing)?\s+(?:our\s+[^.;?!\n]{2,50}\s+)?into\s+([^.;?!\n]{3,90}?)(?=\s+(?:to|in order to|so that|with|within)\b|[.;?!\n]|$)",
        r"\bfor\s+(?!\d+\s+(?:days?|weeks?|months?|years?)\b)(?!example\b)(?!now\b)(?!the\s+mvp\b)((?:mid-market|enterprise|smb|small[- ]business|early-stage|growth-stage|b2b|saas|devops|platform|security|compliance[- ]conscious|security[- ]conscious|regulated|engineering|product|finance|healthcare|developer|cloud|ops|sre|support|data|sales|marketing|it)\b[^.;?!\n]{2,80}?)(?=\s+(?:to|in order to|so that|with|within|because|without|compared)\b|[.;?!\n]|$)",
        r"\bfor\s+([^.;?!\n]{3,55}?\b(?:teams?|buyers?|customers?|accounts?|orgs?|organizations?|companies|startups?|developers?|engineers?|admins?|founders?)\b[^.;?!\n]{0,25}?)(?=\s+(?:to|in order to|so that|with|within|because|without|compared)\b|[.;?!\n]|$)",
    )
    for pattern in segment_patterns:
        match = re.search(pattern, cleaned, re.IGNORECASE)
        if match:
            seg = match.group(1).strip(" .,-?")
            if seg and len(seg) >= 3:
                found["target_segment"] = seg
                break

    # 4. Desired outcome cues
    outcome_patterns = (
        rf"\b(?:in\s+order\s+to|so\s+that\s+we\s+can|so\s+we\s+can|to)\s+((?:{_OUTCOME_VERBS})\b[^.;?!\n]{{3,110}}?)(?=\s+(?:within|without|while)\b|[.;?!\n]|$)",
        r"\b(?:desired\s+outcome|goal|objective|outcome|aim)\s+(?:is\s+)?(?:to\s+)?([^.;?!\n]{5,120})",
        rf"^((?:{_OUTCOME_VERBS})\b[^.;?!\n]{{3,110}})$",
    )
    for pattern in outcome_patterns:
        match = re.search(pattern, cleaned, re.IGNORECASE)
        if match:
            outcome = match.group(1).strip(" .,-?")
            if outcome and len(outcome) >= 4:
                found["desired_outcome"] = outcome
                break

    # 5. Constraints cues
    if "constraints" not in found:
        constraint_clauses: list[str] = []
        for sentence in sentences:
            if _NEGATIVE_CONSTRAINTS_RE.search(sentence):
                continue
            if re.search(
                r"\b(?:constraints?|guardrails?|within\s+\d+\s+(?:days?|weeks?|months?|quarters?)|"
                r"under\s+\$?\d+|budget|cannot|can't|must\s+not|human[- ]in[- ]the[- ]loop|"
                r"without\s+human\s+approval|no\s+auto[- ]?(?:deploy|execut|rollout)|"
                r"(?:soc\s*2|hipaa|gdpr)\s+(?:audit\s+trail|compliance|certification|require\w*)|must\s+ship)\b",
                sentence,
                re.IGNORECASE,
            ):
                # Prefer extracting the constraint-bearing clause if it's a compound sentence
                clause_match = re.search(
                    r"(?:constraints?\s*[:\-]\s*(.+)|((?:must\s+(?:keep|ship|not)|cannot|can't|within\s+\d+\s+(?:days?|weeks?|months?)|human[- ]in[- ]the[- ]loop)[^.;?!\n]*))",
                    sentence,
                    re.IGNORECASE,
                )
                if clause_match:
                    chosen = (clause_match.group(1) or clause_match.group(2) or sentence).strip(" .,-?")
                    constraint_clauses.append(chosen)
                else:
                    constraint_clauses.append(sentence.rstrip("."))
        if constraint_clauses:
            found["constraints"] = "; ".join(dict.fromkeys(constraint_clauses))

    # 6. Known evidence cues
    if "known_evidence" not in found:
        evidence_clauses: list[str] = []
        for sentence in sentences:
            if _NEGATIVE_EVIDENCE_RE.search(sentence):
                continue
            if re.search(
                r"\b(?:support\s+tickets?|feature\s+requests?|usage\s+data|product\s+usage|"
                r"competitor\s+docs?|documentation|changelog|pricing\s+page|"
                r"user\s+interviews?|customer\s+feedback|survey|churn\s+data|"
                r"github\s+issues?|hacker\s+news|csv)\b",
                sentence,
                re.IGNORECASE,
            ):
                ev_match = re.search(
                    r"(?:we\s+(?:already\s+)?have|based\s+on|from|existing\s+evidence\s*(?:is|:)?|test\s+whether)\s+([^.;?!\n]+?)(?=\s+(?:justify|show|prove|indicate|suggest)\b|[.;?!\n]|$)",
                    sentence,
                    re.IGNORECASE,
                )
                if ev_match and re.search(
                    r"ticket|request|usage|doc|interview|feedback|csv|data|issue|churn",
                    ev_match.group(1),
                    re.IGNORECASE,
                ):
                    evidence_clauses.append(ev_match.group(1).strip(" .,-"))
                else:
                    evidence_clauses.append(sentence.rstrip("."))
        if evidence_clauses:
            found["known_evidence"] = "; ".join(dict.fromkeys(evidence_clauses))

    # 7. Proposed decision cues
    for sentence in sentences:
        if re.search(
            r"\b(?:should\s+we|whether\s+to|considering\s+(?:building|launching|rolling\s+out|adding|introducing|switching|moving|expanding|testing)|"
            r"we\s+want\s+to\s+(?:build|launch|roll\s+out|add|test|introduce|expand|switch)|"
            r"test\s+whether|propose\s+(?:to|building|launching)|"
            r"^(?:build|launch|roll\s+out|add|introduce|switch\s+to|expand)\b)",
            sentence,
            re.IGNORECASE,
        ):
            decision_text = re.sub(
                r"^(?:should\s+we|whether\s+to|we\s+want\s+to)\s+",
                "",
                sentence.strip(),
                flags=re.IGNORECASE,
            ).rstrip("?.! ")
            if decision_text:
                found["proposed_decision"] = decision_text[0].upper() + decision_text[1:]
                break

    if allow_decision_fallback and "proposed_decision" not in found:
        # Pick the first sentence that isn't purely company_context/constraints/evidence
        already_captured = {
            v.lower()
            for k, v in found.items()
            if k in ("company_context", "constraints", "known_evidence")
        }
        for sentence in sentences:
            normalized = sentence.rstrip(".?! ").lower()
            if normalized and normalized not in already_captured:
                found["proposed_decision"] = sentence.rstrip(".?! ")
                break
        if "proposed_decision" not in found and cleaned:
            found["proposed_decision"] = cleaned.rstrip(".?! ")

    return found


def _extract_all_fields(
    text: str,
    *,
    allow_decision_fallback: bool = False,
) -> tuple[dict[BriefFieldKey, str], DecisionType | None]:
    """Extract brief fields from both labeled lines and natural language cues."""
    labeled_raw, unlabeled_text = _extract_labeled_fields(text)
    extracted: dict[BriefFieldKey, str] = {}
    inferred_type: DecisionType | None = None

    for key, val in labeled_raw.items():
        if key == "decision_type":
            inferred_type = _normalize_decision_type(val)
            continue
        field_key: BriefFieldKey = key  # type: ignore[assignment]
        if field_key in ("constraints", "known_evidence") and (
            _NEGATIVE_GENERIC_RE.match(val)
            or _NEGATIVE_EVIDENCE_RE.search(val)
            or _NEGATIVE_CONSTRAINTS_RE.search(val)
        ):
            extracted[field_key] = NONE_PROVIDED_TEXT
        else:
            extracted[field_key] = val

    # Run natural language cues on unlabeled text
    if unlabeled_text.strip():
        nl_found = _extract_natural_cues(
            unlabeled_text,
            allow_decision_fallback=(
                allow_decision_fallback and "proposed_decision" not in extracted
            ),
        )
        for field_key, val in nl_found.items():
            if field_key not in extracted:
                extracted[field_key] = val

    # Also inspect labeled proposed_decision for embedded segment/outcome/constraints cues
    if "proposed_decision" in extracted:
        embedded = _extract_natural_cues(
            extracted["proposed_decision"],
            allow_decision_fallback=False,
        )
        for field_key in ("target_segment", "desired_outcome", "constraints"):
            if field_key not in extracted and field_key in embedded:
                extracted[field_key] = embedded[field_key]

    return extracted, inferred_type


def _split_followup_parts(content: str) -> list[str]:
    """Split multi-part follow-up answers on newlines, bullets, or semicolons."""
    if "\n" in content:
        raw_parts = content.splitlines()
    elif ";" in content:
        raw_parts = content.split(";")
    else:
        return [content.strip()]

    cleaned_parts: list[str] = []
    for part in raw_parts:
        stripped = re.sub(r"^\s*(?:\d+[.)]|[-*])\s*", "", part).strip()
        if stripped:
            cleaned_parts.append(stripped)
    return cleaned_parts or [content.strip()]


def _is_negative_reply_for_field(text: str, field: BriefFieldKey) -> bool:
    """Return True if text explicitly indicates no value for a recommended field."""
    cleaned = text.strip()
    if field == "known_evidence" and (
        _NEGATIVE_EVIDENCE_RE.search(cleaned) or _NEGATIVE_GENERIC_RE.match(cleaned)
    ):
        return True
    return bool(
        field == "constraints"
        and (
            _NEGATIVE_CONSTRAINTS_RE.search(cleaned)
            or _NEGATIVE_GENERIC_RE.match(cleaned)
        )
    )


def _get_current_brief_dict(record: DecisionRecord) -> dict[BriefFieldKey, str | None]:
    """Return current brief values as a mutable dictionary."""
    return {
        "company_context": record.company_context,
        "proposed_decision": record.proposed_decision,
        "target_segment": record.target_segment,
        "desired_outcome": record.desired_outcome,
        "constraints": record.constraints,
        "known_evidence": record.known_evidence,
    }


_INVESTIGATION_QUESTION_START_RE = re.compile(
    r"^\s*(?:what|which|how|why|can|could|would|should\s+we|do\s+we|are\s+there|is\s+there)\b",
    re.IGNORECASE,
)
_INVESTIGATION_TOPIC_RE = re.compile(
    r"\b(?:hypothes(?:es|is)|evidence|contradict(?:s|ion|ions)?|disconfirm(?:ing)?|"
    r"unknowns?|gaps?|limitations?|experiments?|metrics?|guardrails?|falsifier|uncertainty)\b",
    re.IGNORECASE,
)


def _is_investigation_question(content: str) -> bool:
    """Return True when the message is clearly a question about investigation artifacts."""
    stripped = content.strip()
    if not stripped:
        return False
    is_question = "?" in stripped or bool(_INVESTIGATION_QUESTION_START_RE.match(stripped))
    return is_question and bool(_INVESTIGATION_TOPIC_RE.search(stripped))


def extract_followup_updates(
    content: str,
    existing_brief: dict[BriefFieldKey, str | None],
    last_asked_fields: list[BriefFieldKey],
    target_field: BriefFieldKey | None = None,
) -> tuple[dict[BriefFieldKey, str], DecisionType | None]:
    """Extract field updates from a founder follow-up message."""
    updates: dict[BriefFieldKey, str] = {}
    inferred_type: DecisionType | None = None

    # 1. Explicit target_field routing (unless 2+ distinct fields were explicitly labeled)
    labeled_raw, _ = _extract_labeled_fields(content)
    distinct_labeled_fields = {k for k in labeled_raw if k != "decision_type"}
    if target_field is not None and len(distinct_labeled_fields) < 2:
        raw_val = labeled_raw[target_field] if target_field in labeled_raw else content
        if _is_negative_reply_for_field(raw_val, target_field):
            updates[target_field] = NONE_PROVIDED_TEXT
        else:
            cleaned = _clean_text(raw_val)
            if cleaned:
                updates[target_field] = cleaned
        return updates, None

    if target_field is None and not labeled_raw and _is_investigation_question(content):
        return {}, None

    unfilled_asked = [f for f in last_asked_fields if not existing_brief.get(f)]
    parts = _split_followup_parts(content)

    if not labeled_raw and len(parts) > 1 and unfilled_asked:
        remaining = list(unfilled_asked)
        for part in parts:
            part_nl, part_type = _extract_all_fields(part, allow_decision_fallback=False)
            if part_type is not None and inferred_type is None:
                inferred_type = part_type
            assigned = False
            for fk, fv in part_nl.items():
                if not existing_brief.get(fk) and fk not in updates:
                    updates[fk] = fv
                    if fk in remaining:
                        remaining.remove(fk)
                    assigned = True
            if not assigned and remaining:
                if "company_context" in part_nl or _COMPANY_CONTEXT_HINT_RE.search(part):
                    continue
                next_field = remaining.pop(0)
                if _is_negative_reply_for_field(part, next_field):
                    updates[next_field] = NONE_PROVIDED_TEXT
                else:
                    cleaned_part = _clean_text(part)
                    if cleaned_part:
                        updates[next_field] = cleaned_part
        return updates, inferred_type

    # 3. Single-part or labeled follow-up extraction
    labeled_or_nl, inferred_type = _extract_all_fields(
        content,
        allow_decision_fallback=False,
    )
    for field_key, val in labeled_or_nl.items():
        # Never silently overwrite an already-populated field unless explicitly labeled
        is_explicitly_labeled = field_key in labeled_raw
        if is_explicitly_labeled or not existing_brief.get(field_key):
            updates[field_key] = val

    # 4. Single unlabeled answer directly answering the first asked missing field
    remaining_asked = [f for f in unfilled_asked if f not in updates]
    if not updates and remaining_asked:
        target = remaining_asked[0]
        if _is_negative_reply_for_field(content, target):
            updates[target] = NONE_PROVIDED_TEXT
        else:
            cleaned = _clean_text(content)
            if cleaned:
                updates[target] = cleaned

    # 5. If still nothing matched and proposed_decision itself is missing, capture it
    if not updates and not existing_brief.get("proposed_decision"):
        cleaned = _clean_text(content)
        if cleaned:
            updates["proposed_decision"] = cleaned

    return updates, inferred_type


def compute_missing_fields(brief: DecisionBrief) -> list[MissingFieldItem]:
    """Identify materially missing required and recommended Decision Brief fields."""
    missing: list[MissingFieldItem] = []
    for field in FIELD_ORDER:
        value = getattr(brief, field)
        if value is not None and value.strip():
            continue
        meta = FIELD_METADATA[field]
        severity: GapSeverity = meta["severity"]
        missing.append(
            MissingFieldItem(
                field=field,
                label=meta["label"],
                severity=severity,
                question=meta["question"],
                reason=meta["reason"],
            )
        )
    return missing


def compute_status(
    current_status: str,
    missing_fields: list[MissingFieldItem],
    *,
    force_unconfirm: bool = False,
) -> DecisionStatus:
    """Compute lifecycle status from missing required fields and confirmation state."""
    if current_status == "confirmed" and not force_unconfirm:
        return "confirmed"
    has_missing_required = any(item.severity == "required" for item in missing_fields)
    return "needs_clarification" if has_missing_required else "draft"


def build_cavil_reply(
    brief: DecisionBrief,
    extracted_fields: list[BriefFieldKey],
    missing_fields: list[MissingFieldItem],
) -> tuple[str, list[BriefFieldKey]]:
    """Build deterministic CAVIL intake message asking ONLY for missing fields."""
    captured_labels = [FIELD_METADATA[f]["label"] for f in extracted_fields]
    missing_required = [m for m in missing_fields if m.severity == "required"]
    missing_recommended = [m for m in missing_fields if m.severity == "recommended"]

    lines: list[str] = []
    if captured_labels:
        lines.append(f"Captured: {', '.join(captured_labels)}.")
    else:
        lines.append("Decision Brief updated.")

    asked_fields: list[BriefFieldKey] = []

    if missing_required:
        lines.append(
            "Before you can confirm this Decision Brief and unlock research, please clarify:"
        )
        for item in missing_required:
            lines.append(f"- {item.label}: {item.question}")
            asked_fields.append(item.field)
        if missing_recommended:
            rec_names = ", ".join(m.label for m in missing_recommended)
            lines.append(
                f"Optional context you can also share now or later: {rec_names}."
            )
    elif missing_recommended:
        lines.append(
            "All required Decision Brief fields are complete, so you can confirm the brief to unlock hypothesis decomposition."
        )
        lines.append("Recommended context still missing (optional):")
        for item in missing_recommended:
            lines.append(f"- {item.label}: {item.question}")
            asked_fields.append(item.field)
    else:
        lines.append(
            "Your Decision Brief is complete. Review the structured summary and click Confirm Brief when you are ready to unlock hypothesis decomposition."
        )

    return "\n".join(lines), asked_fields


def _brief_from_record(record: DecisionRecord) -> DecisionBrief:
    """Convert ORM record fields into DecisionBrief schema."""
    return DecisionBrief(
        company_context=record.company_context,
        proposed_decision=record.proposed_decision,
        target_segment=record.target_segment,
        desired_outcome=record.desired_outcome,
        constraints=record.constraints,
        known_evidence=record.known_evidence,
        decision_type=record.decision_type,  # type: ignore[arg-type]
    )


def _to_detail_response(record: DecisionRecord) -> DecisionDetailResponse:
    """Serialize a DecisionRecord and its messages into DecisionDetailResponse."""
    brief = _brief_from_record(record)
    missing_fields = compute_missing_fields(brief)
    missing_required = [m for m in missing_fields if m.severity == "required"]
    can_confirm = len(missing_required) == 0
    research_unlocked = record.status == "confirmed"

    research_gate = WorkflowStageGate(
        research_unlocked=research_unlocked,
        blocked_reason=(
            None
            if research_unlocked
            else "Confirm the Decision Brief before starting hypothesis decomposition and research."
        ),
        next_stage="hypothesis_decomposition",
    )

    messages = [
        DecisionMessage(
            message_id=msg.message_id,
            decision_id=msg.decision_id,
            role=msg.role,  # type: ignore[arg-type]
            content=msg.content,
            extracted_fields=list(msg.extracted_fields_json or []),  # type: ignore[arg-type]
            asked_fields=list(msg.asked_fields_json or []),  # type: ignore[arg-type]
            created_at=msg.created_at,
        )
        for msg in record.messages
    ]

    return DecisionDetailResponse(
        decision_id=record.decision_id,
        title=record.title,
        status=record.status,  # type: ignore[arg-type]
        brief=brief,
        missing_fields=missing_fields,
        can_confirm=can_confirm,
        research_gate=research_gate,
        messages=messages,
        confirmed_at=record.confirmed_at,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def _to_summary_item(record: DecisionRecord) -> DecisionSummaryItem:
    """Serialize a DecisionRecord into DecisionSummaryItem."""
    brief = _brief_from_record(record)
    missing_fields = compute_missing_fields(brief)
    missing_required_count = sum(
        1 for item in missing_fields if item.severity == "required"
    )
    return DecisionSummaryItem(
        decision_id=record.decision_id,
        title=record.title,
        status=record.status,  # type: ignore[arg-type]
        can_confirm=(missing_required_count == 0),
        research_unlocked=(record.status == "confirmed"),
        missing_required_count=missing_required_count,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


async def _load_decision_or_raise(
    db: AsyncSession,
    decision_id: str,
) -> DecisionRecord:
    """Fetch a DecisionRecord with eager-loaded messages or raise DecisionNotFoundError."""
    stmt = (
        select(DecisionRecord)
        .options(selectinload(DecisionRecord.messages))
        .where(DecisionRecord.decision_id == decision_id)
        .execution_options(populate_existing=True)
    )
    result = await db.execute(stmt)
    record = result.scalar_one_or_none()
    if record is None:
        raise DecisionNotFoundError(decision_id)
    return record


async def create_decision_service(
    db: AsyncSession,
    request: CreateDecisionRequest,
) -> DecisionDetailResponse:
    """Create a new decision brief from an optional initial prompt and/or structured brief."""
    now = utcnow()
    extracted_fields: list[BriefFieldKey] = []
    field_values: dict[BriefFieldKey, str | None] = {
        key: None for key in FIELD_ORDER
    }
    decision_type: DecisionType = "feature_rollout"

    cleaned_prompt = _clean_text(request.initial_prompt)
    if cleaned_prompt:
        extracted_map, inferred_type = _extract_all_fields(
            request.initial_prompt or "",
            allow_decision_fallback=True,
        )
        for field_key in FIELD_ORDER:
            if field_key in extracted_map:
                field_values[field_key] = extracted_map[field_key]
                extracted_fields.append(field_key)
        if inferred_type is not None:
            decision_type = inferred_type
        else:
            decision_type = _infer_decision_type(
                field_values.get("proposed_decision") or cleaned_prompt
            )

    if request.brief is not None:
        patch_data = request.brief.model_dump(exclude_unset=True)
        for field_key in FIELD_ORDER:
            if field_key in patch_data:
                cleaned_val = _clean_text(patch_data[field_key])
                field_values[field_key] = cleaned_val
                if cleaned_val and field_key not in extracted_fields:
                    extracted_fields.append(field_key)
        if patch_data.get("decision_type"):
            decision_type = patch_data["decision_type"]
        elif field_values.get("proposed_decision") and not cleaned_prompt:
            decision_type = _infer_decision_type(field_values["proposed_decision"])

    title = derive_title(
        proposed_decision=field_values.get("proposed_decision"),
        initial_prompt=cleaned_prompt,
        explicit_title=request.title,
    )

    brief = DecisionBrief(
        **field_values,
        decision_type=decision_type,
    )
    missing_fields = compute_missing_fields(brief)
    status = compute_status("needs_clarification", missing_fields)

    record = DecisionRecord(
        title=title,
        status=status,
        decision_type=decision_type,
        company_context=field_values["company_context"],
        proposed_decision=field_values["proposed_decision"],
        target_segment=field_values["target_segment"],
        desired_outcome=field_values["desired_outcome"],
        constraints=field_values["constraints"],
        known_evidence=field_values["known_evidence"],
        confirmed_at=None,
        created_at=now,
        updated_at=now,
    )
    db.add(record)
    await db.flush()

    if cleaned_prompt:
        founder_msg = DecisionMessageRecord(
            decision_id=record.decision_id,
            role="founder",
            content=request.initial_prompt.strip(),  # type: ignore[union-attr]
            extracted_fields_json=list(extracted_fields),
            asked_fields_json=[],
            created_at=now,
        )
        db.add(founder_msg)

        cavil_text, asked_fields = build_cavil_reply(
            brief=brief,
            extracted_fields=extracted_fields,
            missing_fields=missing_fields,
        )
        cavil_msg = DecisionMessageRecord(
            decision_id=record.decision_id,
            role="cavil",
            content=cavil_text,
            extracted_fields_json=[],
            asked_fields_json=list(asked_fields),
            created_at=now + timedelta(microseconds=1),
        )
        db.add(cavil_msg)
    elif request.brief is not None:
        cavil_text, asked_fields = build_cavil_reply(
            brief=brief,
            extracted_fields=extracted_fields,
            missing_fields=missing_fields,
        )
        cavil_msg = DecisionMessageRecord(
            decision_id=record.decision_id,
            role="cavil",
            content=cavil_text,
            extracted_fields_json=[],
            asked_fields_json=list(asked_fields),
            created_at=now,
        )
        db.add(cavil_msg)

    db.add(
        WorkflowEventRecord(
            decision_id=record.decision_id,
            stage="intake",
            status="completed" if status == "draft" else "pending",
            detail=f"Created decision brief with status '{status}'.",
            created_at=now,
        )
    )

    await db.commit()
    loaded = await _load_decision_or_raise(db, record.decision_id)
    return _to_detail_response(loaded)


async def list_decisions_service(db: AsyncSession) -> DecisionListResponse:
    """List all persisted decisions ordered by most recently updated."""
    stmt = select(DecisionRecord).order_by(DecisionRecord.updated_at.desc())
    result = await db.execute(stmt)
    records = result.scalars().all()
    return DecisionListResponse(items=[_to_summary_item(r) for r in records])


async def get_decision_service(
    db: AsyncSession,
    decision_id: str,
) -> DecisionDetailResponse:
    """Fetch full decision detail by ID."""
    record = await _load_decision_or_raise(db, decision_id)
    return _to_detail_response(record)


async def add_message_service(
    db: AsyncSession,
    decision_id: str,
    request: AddMessageRequest,
) -> DecisionDetailResponse:
    """Append a founder message, extract missing fields, and return updated brief."""
    record = await _load_decision_or_raise(db, decision_id)
    now = utcnow()

    last_asked_fields: list[BriefFieldKey] = []
    for msg in reversed(record.messages):
        if msg.role == "cavil":
            last_asked_fields = list(msg.asked_fields_json or [])  # type: ignore[arg-type]
            break

    existing_brief = _get_current_brief_dict(record)
    updates, inferred_type = extract_followup_updates(
        content=request.content,
        existing_brief=existing_brief,
        last_asked_fields=last_asked_fields,
        target_field=request.target_field,
    )

    extracted_fields: list[BriefFieldKey] = []
    brief_changed = False
    for field_key in FIELD_ORDER:
        if field_key in updates:
            new_val = _clean_text(updates[field_key])
            if new_val and getattr(record, field_key) != new_val:
                setattr(record, field_key, new_val)
                brief_changed = True
            if new_val:
                extracted_fields.append(field_key)

    if inferred_type is not None and record.decision_type != inferred_type:
        record.decision_type = inferred_type
        brief_changed = True
    elif "proposed_decision" in extracted_fields and record.decision_type == "feature_rollout":
        record.decision_type = _infer_decision_type(record.proposed_decision)

    if record.title == DEFAULT_TITLE and record.proposed_decision:
        record.title = derive_title(proposed_decision=record.proposed_decision)

    brief = _brief_from_record(record)
    missing_fields = compute_missing_fields(brief)

    if record.status == "confirmed" and brief_changed:
        record.confirmed_at = None
        record.status = compute_status(record.status, missing_fields, force_unconfirm=True)
    else:
        record.status = compute_status(record.status, missing_fields)

    record.updated_at = now

    founder_msg = DecisionMessageRecord(
        decision_id=record.decision_id,
        role="founder",
        content=request.content,
        extracted_fields_json=list(extracted_fields),
        asked_fields_json=[],
        created_at=now,
    )
    db.add(founder_msg)

    cavil_text, asked_fields = build_cavil_reply(
        brief=brief,
        extracted_fields=extracted_fields,
        missing_fields=missing_fields,
    )
    cavil_msg = DecisionMessageRecord(
        decision_id=record.decision_id,
        role="cavil",
        content=cavil_text,
        extracted_fields_json=[],
        asked_fields_json=list(asked_fields),
        created_at=now + timedelta(microseconds=1),
    )
    db.add(cavil_msg)

    db.add(
        WorkflowEventRecord(
            decision_id=record.decision_id,
            stage="intake",
            status="completed" if record.status in ("draft", "confirmed") else "pending",
            detail=f"Processed follow-up message; extracted={extracted_fields}.",
            created_at=now,
        )
    )

    await db.commit()
    loaded = await _load_decision_or_raise(db, decision_id)
    return _to_detail_response(loaded)


async def update_decision_service(
    db: AsyncSession,
    decision_id: str,
    request: UpdateDecisionRequest,
) -> DecisionDetailResponse:
    """Apply inline edits to decision title or brief fields and re-evaluate confirmation."""
    record = await _load_decision_or_raise(db, decision_id)
    now = utcnow()
    brief_changed = False

    if request.brief is not None:
        patch_data = request.brief.model_dump(exclude_unset=True)
        for field_key in FIELD_ORDER:
            if field_key in patch_data:
                new_val = _clean_text(patch_data[field_key])
                if getattr(record, field_key) != new_val:
                    setattr(record, field_key, new_val)
                    brief_changed = True
        if (
            "decision_type" in patch_data
            and patch_data["decision_type"] is not None
            and record.decision_type != patch_data["decision_type"]
        ):
            record.decision_type = patch_data["decision_type"]
            brief_changed = True

    if "title" in request.model_fields_set:
        cleaned_title = _clean_text(request.title)
        if cleaned_title:
            record.title = cleaned_title[:120]
        else:
            record.title = derive_title(proposed_decision=record.proposed_decision)
    elif record.title == DEFAULT_TITLE and record.proposed_decision:
        record.title = derive_title(proposed_decision=record.proposed_decision)

    brief = _brief_from_record(record)
    missing_fields = compute_missing_fields(brief)

    if record.status == "confirmed" and brief_changed:
        record.confirmed_at = None
        record.status = compute_status(record.status, missing_fields, force_unconfirm=True)
    else:
        record.status = compute_status(record.status, missing_fields)

    record.updated_at = now

    db.add(
        WorkflowEventRecord(
            decision_id=record.decision_id,
            stage="intake",
            status="completed" if record.status in ("draft", "confirmed") else "pending",
            detail="Updated decision brief via inline edit.",
            created_at=now,
        )
    )

    await db.commit()
    loaded = await _load_decision_or_raise(db, record.decision_id)
    return _to_detail_response(loaded)


async def confirm_decision_service(
    db: AsyncSession,
    decision_id: str,
    request: ConfirmDecisionRequest | None = None,
) -> DecisionDetailResponse:
    """Confirm the Decision Brief if all required fields are present."""
    record = await _load_decision_or_raise(db, decision_id)
    brief = _brief_from_record(record)
    missing_fields = compute_missing_fields(brief)
    missing_required = [m for m in missing_fields if m.severity == "required"]

    if missing_required:
        raise BriefIncompleteError(missing_required)

    now = utcnow()
    record.status = "confirmed"
    record.confirmed_at = now
    record.updated_at = now

    actor = _clean_text(request.confirmed_by) if request else None
    detail_msg = (
        f"Decision Brief confirmed by {actor}."
        if actor
        else "Decision Brief confirmed by founder."
    )
    db.add(
        WorkflowEventRecord(
            decision_id=record.decision_id,
            stage="confirmation",
            status="completed",
            detail=detail_msg,
            created_at=now,
        )
    )

    await db.commit()
    loaded = await _load_decision_or_raise(db, record.decision_id)
    return _to_detail_response(loaded)


async def restart_decision_service(
    db: AsyncSession,
    decision_id: str,
    request: RestartDecisionRequest | None = None,
) -> DecisionDetailResponse:
    """Reset the current decision brief, clear messages, and re-block research."""
    _ = request
    record = await _load_decision_or_raise(db, decision_id)
    now = utcnow()

    record.title = DEFAULT_TITLE
    record.status = "needs_clarification"
    record.decision_type = "feature_rollout"
    record.company_context = None
    record.proposed_decision = None
    record.target_segment = None
    record.desired_outcome = None
    record.constraints = None
    record.known_evidence = None
    record.confirmed_at = None
    record.updated_at = now

    await db.execute(
        delete(DecisionMessageRecord).where(
            DecisionMessageRecord.decision_id == record.decision_id
        )
    )

    db.add(
        WorkflowEventRecord(
            decision_id=record.decision_id,
            stage="restart",
            status="completed",
            detail="Decision brief and intake conversation reset.",
            created_at=now,
        )
    )

    await db.commit()
    loaded = await _load_decision_or_raise(db, decision_id)
    return _to_detail_response(loaded)


async def delete_decision_service(db: AsyncSession, decision_id: str) -> None:
    """Delete a decision and its cascaded child records."""
    record = await _load_decision_or_raise(db, decision_id)
    await db.delete(record)
    await db.commit()


async def attempt_investigation_gate_service(
    db: AsyncSession,
    decision_id: str,
) -> None:
    """Enforce confirmation before research starts; raise 409 or 501 status error."""
    record = await _load_decision_or_raise(db, decision_id)
    brief = _brief_from_record(record)
    missing_fields = compute_missing_fields(brief)
    now = utcnow()

    if record.status != "confirmed":
        db.add(
            WorkflowEventRecord(
                decision_id=record.decision_id,
                stage="research_gate",
                status="blocked",
                detail="Research blocked because Decision Brief is not confirmed.",
                created_at=now,
            )
        )
        await db.commit()
        raise BriefNotConfirmedError(
            decision_id=record.decision_id,
            status=record.status,  # type: ignore[arg-type]
            missing_fields=missing_fields,
        )

    db.add(
        WorkflowEventRecord(
            decision_id=record.decision_id,
            stage="research_gate",
            status="pending",
            detail="Decision Brief confirmed; ready for Prompt 03 hypothesis decomposition.",
            created_at=now,
        )
    )
    await db.commit()
    raise HypothesisEnginePendingError(
        decision_id=record.decision_id,
        confirmed_brief=brief,
    )
