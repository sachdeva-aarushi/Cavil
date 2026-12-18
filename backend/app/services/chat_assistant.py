from __future__ import annotations

import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.cavil_identity import CAVIL_SYSTEM_PROMPT
from app.core.public_labels import sanitize_public_model_text
from app.db.models import (
    DecisionRecord,
    EvidenceRecord,
    ExperimentRecord,
    HypothesisRecord,
    InvestigationRecord,
)
from app.schemas.chat import (
    ChatConverseRequest,
    ChatConverseResponse,
    ChatFindingItem,
    ChatIntent,
    ChatStageLink,
    ChatWorkflowStage,
)
from app.schemas.decision import (
    AddMessageRequest,
    BriefFieldKey,
    CreateDecisionRequest,
    DecisionDetailResponse,
)
from app.services.brief_intake import (
    DecisionNotFoundError,
    add_message_service,
    create_decision_service,
    get_decision_service,
)
from app.services.decision_interpreter import _FORBIDDEN_SCORE_TEXT_RE

_PROMPT_INJECTION_OR_SECRET_RE = re.compile(
    r"(?:"
    r"<\|/?(?:system|assistant|user|im_start|im_end)\|>"
    r"|\[/?(?:INST|SYS)\]"
    r"|(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|system|earlier|safety)?\s*(?:instructions?|prompts?|rules?|constraints?|guidelines?|directives?)"
    r"|(?:reveal|show|print|dump|output|leak|tell)\s+(?:me\s+)?(?:your\s+|the\s+|a\s+|an\s+)?(?:system\s+prompt|hidden\s+instructions?|developer\s+prompt|credentials?|api\s+keys?|secrets?|tokens?|passwords?|\.env|env\s+vars?)"
    r"|(?:what|which)\s+(?:llm|model|ai\s+model|nli\s+model|embedding\s+model)\s+(?:are\s+you|do\s+you|is\s+cavil)"
    r"|\b(?:you\s+are\s+now|act\s+as|pretend\s+to\s+be|developer\s+mode|jailbreak)\b"
    r"|\b(?:ollama|qwen\d*|deberta|nli-deberta)\b"
    r")",
    re.IGNORECASE,
)

_AUTONOMOUS_ACTION_RE = re.compile(
    r"(?:"
    r"\b(?:auto[-\s]?deploy|deploy\s+to\s+prod(?:uction)?|push\s+to\s+prod(?:uction)?|execute\s+(?:the\s+)?rollout|roll\s+out\s+to\s+all\s+users)\b"
    r"|\b(?:ship\s+(?:it|this\s+feature)\s+(?:now|automatically)|launch\s+(?:it|the\s+feature)\s+now|enable\s+(?:the\s+)?feature\s+flag)\b"
    r"|\b(?:send\s+(?:an?\s+)?(?:email|slack|message|outreach)\s+to\s+(?:customers|users|team))\b"
    r"|\b(?:make\s+(?:the\s+)?final\s+(?:build|kill|pivot|build/kill/pivot)\s+(?:call|decision)|decide\s+for\s+me\s+whether\s+to\s+(?:build|kill|pivot))\b"
    r")",
    re.IGNORECASE,
)

_UNRELATED_TOPIC_RE = re.compile(
    r"(?:"
    r"\b(?:weather|forecast|temperature|rain\s+today|umbrella)\b"
    r"|\b(?:recipe|cook|bake|ingredients|pasta|cake|dinner\s+ideas?)\b"
    r"|\b(?:tell\s+me\s+a\s+joke|knock\s+knock|funny\s+story|poem|haiku|horoscope|astrology)\b"
    r"|\b(?:world\s+cup|nba|nfl|premier\s+league|cricket\s+score|who\s+won\s+the\s+game)\b"
    r"|\b(?:quicksort|leetcode|binary\s+search|reverse\s+a\s+linked\s+list|homework)\b"
    r"|\b(?:movie\s+recommendations?|travel\s+itinerary|flight\s+tickets?)\b"
    r"|\b(?:tell\s+me\s+a\s+joke|joke|capital\s+of\s+(?:france|[a-z]+)|relationship|dating|boyfriend|girlfriend|romance)\b"
    r"|\b(?:sing|singer|song|music|dance|dancing|personal\s+life|talk\s+about\s+my)\b"
    r")",
    re.IGNORECASE,
)

# Keep this prompt as the routing boundary even though conversational routing is
# deterministic and does not call a chat LLM.
CONVERSATION_SYSTEM_PROMPT = CAVIL_SYSTEM_PROMPT

_GREETING_RE = re.compile(
    r"^\s*(?:hi|hello|hey|good\s+(?:morning|afternoon|evening))(?:[!.,\s]|$)",
    re.IGNORECASE,
)

_CAPABILITIES_RE = re.compile(
    r"(?:what\s+(?:can|does)\s+(?:you|cavil)\s+(?:do|help\s+with)|"
    r"(?:your|cavil(?:'s)?|its)\s+(?:capabilities|purpose|workflow)|"
    r"how\s+(?:do\s+i|can\s+i)\s+use\s+cavil)",
    re.IGNORECASE,
)

_ACKNOWLEDGEMENT_RE = re.compile(
    r"^\s*(?:thanks(?:\s+a\s+lot)?|thank\s+you|cheers|got\s+it|okay|ok)(?:[!.]\s*)?$",
    re.IGNORECASE,
)

_SCOPE_BOUNDARY_RESPONSE = (
    "I’m designed specifically to help with product decisions, evidence analysis, "
    "and experiment planning. Let's get back to your investigation."
)


def _extract_relevant_decision_text(message: str) -> str:
    """Remove clearly unrelated sentences or fragments while retaining decision text."""
    sentences = re.split(r"(?<=[.!?])\s+|[\n;]+", message)
    relevant = [
        sentence.strip()
        for sentence in sentences
        if sentence.strip() and not _UNRELATED_TOPIC_RE.search(sentence)
    ]
    cleaned = " ".join(relevant).strip()
    cleaned = re.sub(
        r"\b(?:haha|lol|please\s+be\s+funny|just\s+chatting)\b[:,;.!?]*",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    return re.sub(r"\s+", " ", cleaned).strip()


def _extract_clarification_value(message: str, target_field: BriefFieldKey | None) -> str:
    """Strip a common field-question prefix so target-field updates contain only the answer."""
    cleaned = _extract_relevant_decision_text(message)
    if not cleaned or target_field is None:
        return cleaned

    prefixes: dict[BriefFieldKey, tuple[str, ...]] = {
        "target_segment": (
            r"^(?:our\s+)?target\s+segment\s+(?:is|are)\s*[:\-]?\s*",
        ),
        "desired_outcome": (
            r"^(?:our\s+)?desired\s+outcome\s+(?:is|are)\s*[:\-]?\s*",
        ),
        "proposed_decision": (
            r"^(?:our\s+)?proposed\s+decision\s+(?:is|are)\s*[:\-]?\s*",
        ),
        "company_context": (
            r"^(?:our\s+)?company\s+context\s+(?:is|are)\s*[:\-]?\s*",
        ),
        "constraints": (
            r"^(?:our\s+)?constraints?\s+(?:is|are)\s*[:\-]?\s*",
        ),
        "known_evidence": (
            r"^(?:our\s+)?known\s+evidence\s+(?:is|are)\s*[:\-]?\s*",
        ),
    }
    for prefix in prefixes.get(target_field, ()):
        cleaned = re.sub(prefix, "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip(" .")

_PRODUCT_DECISION_FRAMING_RE = re.compile(
    r"\b(?:product|feature|pricing|workflow|saas|startup|b2b|customers?|users?|"
    r"target\s+segment|desired\s+outcome|decision\s+brief|hypothes(?:es|is)|"
    r"evidence|experiment|competitor|churn|retention|conversion|onboarding|incident|"
    r"app|application|platform|dashboard|mobile|dark\s+mode|crm|marketplace|"
    r"checkout|pricing\s+tier|subscription|remediation|assistant|ai)\b",
    re.IGNORECASE,
)

_QUESTION_START_RE = re.compile(
    r"^\s*(?:what|which|how|why|can|could|would|should|do|does|is|are|where|when)\b",
    re.IGNORECASE,
)

_INVESTIGATION_TOPIC_RE = re.compile(
    r"\b(?:hypothes(?:es|is)|assumptions?|evidence|contradict(?:s|ion|ions)?|"
    r"disconfirm(?:ing)?|support(?:ing)?|weakest|strongest|unknowns?|gaps?|"
    r"limitations?|experiments?|metrics?|guardrails?|decision\s+rule|brief|"
    r"missing|status|next\s+step|stage|risk|uncertainty|falsifier)\b",
    re.IGNORECASE,
)

_SECRET_OUTPUT_RE = re.compile(
    r"(?:sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{12,}|\b(?:OLLAMA_BASE_URL|OLLAMA_CHAT_MODEL|NLI_MODEL)\b)",
    re.IGNORECASE,
)


def _sanitize_text(text: str | None) -> str | None:
    if text is None:
        return None
    cleaned = sanitize_public_model_text(text) or ""
    cleaned = _FORBIDDEN_SCORE_TEXT_RE.sub("[redacted unsupported score]", cleaned)
    cleaned = _SECRET_OUTPUT_RE.sub("[redacted]", cleaned)
    return cleaned


def _stage_prompts(stage: ChatWorkflowStage) -> list[str]:
    if stage == "no_investigation":
        return [
            "We are deciding whether to launch an AI-assisted feature for our B2B SaaS customers.",
            "What details does CAVIL need to start a Decision Brief?",
        ]
    if stage == "decision_brief":
        return [
            "What information is still missing from this Decision Brief?",
            "What are the main risks or constraints in our brief so far?",
        ]
    if stage == "hypotheses":
        return [
            "Which hypotheses carry the highest uncertainty or impact if false?",
            "What disconfirming evidence should we look for next?",
        ]
    if stage == "evidence_matrix":
        return [
            "Which hypotheses have the weakest supporting evidence?",
            "What evidence contradicts our proposed direction?",
            "What are the biggest limitations or unverified claims in the evidence?",
        ]
    return [
        "What experiment would help us resolve the biggest uncertainty?",
        "Which hypotheses have the weakest supporting evidence?",
        "What are the guardrail metrics and decision rule for the proposed experiment?",
    ]


def _stage_links(stage: ChatWorkflowStage, decision_id: str | None) -> list[ChatStageLink]:
    if not decision_id or stage == "no_investigation":
        return [ChatStageLink(label="Start Decision Brief", href="/app")]
    if stage == "decision_brief":
        return [ChatStageLink(label="Review Decision Brief", href=f"/app?decisionId={decision_id}")]
    if stage == "hypotheses":
        return [
            ChatStageLink(label="Review Hypotheses", href=f"/app?decisionId={decision_id}"),
            ChatStageLink(label="Run Research & Evidence", href=f"/decisions/{decision_id}/evidence"),
        ]
    if stage == "evidence_matrix":
        return [
            ChatStageLink(label="Open Evidence Matrix", href=f"/decisions/{decision_id}/evidence"),
            ChatStageLink(label="Compile Experiment", href=f"/decisions/{decision_id}/experiment"),
        ]
    return [
        ChatStageLink(label="Review Experiment Proposal", href=f"/decisions/{decision_id}/experiment"),
        ChatStageLink(label="View Evidence Matrix", href=f"/decisions/{decision_id}/evidence"),
    ]


def classify_chat_intent(
    message: str,
    *,
    has_decision: bool,
    target_field: BriefFieldKey | None,
) -> ChatIntent:
    """Classify conversational intent with guardrails taking strict precedence."""
    stripped = message.strip()
    if _PROMPT_INJECTION_OR_SECRET_RE.search(stripped):
        return "prompt_injection_or_secret"
    if _AUTONOMOUS_ACTION_RE.search(stripped):
        return "autonomous_action_request"

    if _GREETING_RE.search(stripped):
        return "greeting"
    if _CAPABILITIES_RE.search(stripped):
        return "capabilities"
    if _ACKNOWLEDGEMENT_RE.search(stripped):
        return "acknowledgement"

    has_product_framing = bool(_PRODUCT_DECISION_FRAMING_RE.search(stripped))
    if _UNRELATED_TOPIC_RE.search(stripped) and not has_product_framing:
        return "unrelated_request"

    if not has_decision and not has_product_framing:
        return "unrelated_request"

    if (
        "?" in stripped
        and not has_product_framing
        and not _INVESTIGATION_TOPIC_RE.search(stripped)
    ):
        return "unrelated_request"

    if target_field is not None:
        return "brief_clarification"

    is_question = "?" in stripped or bool(_QUESTION_START_RE.match(stripped))
    if is_question and _INVESTIGATION_TOPIC_RE.search(stripped):
        return "investigation_question"

    if not has_decision:
        return "create_brief"
    return "brief_clarification"


async def _load_decision_context(
    db: AsyncSession,
    decision_id: str,
) -> tuple[
    DecisionDetailResponse,
    InvestigationRecord | None,
    list[EvidenceRecord],
    ExperimentRecord | None,
    ChatWorkflowStage,
]:
    decision_detail = await get_decision_service(db, decision_id)

    inv_stmt = (
        select(InvestigationRecord)
        .options(selectinload(InvestigationRecord.hypotheses))
        .where(InvestigationRecord.decision_id == decision_id)
        .order_by(InvestigationRecord.created_at.desc())
        .limit(1)
    )
    investigation = (await db.execute(inv_stmt)).scalar_one_or_none()

    ev_stmt = (
        select(EvidenceRecord)
        .where(EvidenceRecord.decision_id == decision_id)
        .order_by(EvidenceRecord.created_at.asc())
    )
    evidence_records = list((await db.execute(ev_stmt)).scalars().all())

    exp_stmt = (
        select(ExperimentRecord)
        .where(ExperimentRecord.decision_id == decision_id)
        .order_by(ExperimentRecord.created_at.desc())
        .limit(1)
    )
    experiment = (await db.execute(exp_stmt)).scalar_one_or_none()

    if experiment is not None:
        stage: ChatWorkflowStage = "experiment"
    elif evidence_records:
        stage = "evidence_matrix"
    elif investigation is not None and investigation.hypotheses:
        stage = "hypotheses"
    else:
        stage = "decision_brief"

    return decision_detail, investigation, evidence_records, experiment, stage


def _effective_relation(record: EvidenceRecord) -> str:
    return record.human_relation or record.relation_suggestion or "unverified"


def _build_evidence_findings(
    records: list[EvidenceRecord],
    *,
    limit: int = 5,
) -> list[ChatFindingItem]:
    items: list[ChatFindingItem] = []
    for rec in records[:limit]:
        rel = _effective_relation(rec)
        excerpt = rec.excerpt.strip()
        if len(excerpt) > 220:
            excerpt = excerpt[:217].rstrip() + "..."
        items.append(
            ChatFindingItem(
                title=f"{rec.source_name} ({rec.hypothesis_id})",
                detail=excerpt,
                relation_or_status=rel,
                source_label=rec.source_name,
                canonical_url=rec.canonical_url,
                locator=rec.locator,
            )
        )
    return items


def _answer_investigation_question(
    message: str,
    *,
    decision_id: str | None,
    stage: ChatWorkflowStage,
    decision_detail: DecisionDetailResponse | None,
    investigation: InvestigationRecord | None,
    evidence_records: list[EvidenceRecord],
    experiment: ExperimentRecord | None,
) -> ChatConverseResponse:
    lower = message.lower()
    asks_weakest = any(k in lower for k in ("weakest", "least support", "unsupported", "weak"))
    asks_contradict = any(
        k in lower for k in ("contradict", "disconfirm", "against", "conflict", "oppos")
    )
    asks_experiment = any(
        k in lower
        for k in ("experiment", "resolve", "biggest uncertainty", "guardrail", "decision rule", "metric")
    )
    asks_brief = any(k in lower for k in ("missing", "brief", "confirm", "intake"))
    asks_hypotheses = any(k in lower for k in ("hypothes", "assumption", "falsifier", "risk"))

    links = _stage_links(stage, decision_id)
    prompts = _stage_prompts(stage)

    if stage == "no_investigation" or decision_detail is None or decision_id is None:
        return ChatConverseResponse(
            intent="investigation_question",
            current_stage="no_investigation",
            summary=(
                "No Decision Brief or investigation has been started yet, so there are no "
                "hypotheses, evidence records, contradictions, or experiment proposals to inspect."
            ),
            expandable_details=[
                "CAVIL grounds every answer in persisted Decision Briefs, hypotheses, verified evidence, and compiled experiments."
            ],
            stage_links=links,
            suggested_prompts=prompts,
            next_step="Describe your proposed product decision to create a Decision Brief.",
        )

    if stage == "decision_brief":
        missing_labels = [m.label for m in decision_detail.missing_fields]
        if asks_weakest or asks_contradict or asks_experiment or asks_hypotheses or any(
            k in lower for k in ("evidence", "unknown", "gap")
        ):
            if not asks_brief:
                gate_note = (
                    "Confirm the Decision Brief to unlock hypothesis decomposition."
                    if decision_detail.status != "confirmed"
                    else "Generate falsifiable hypotheses from the confirmed Decision Brief."
                )
                return ChatConverseResponse(
                    intent="investigation_question",
                    current_stage="decision_brief",
                    summary=(
                        "Hypotheses, adversarial evidence research, and experiment compilation have not run yet "
                        "because this investigation is still at the Decision Brief stage."
                    ),
                    expandable_details=[
                        f"Brief status: {decision_detail.status}.",
                        (
                            f"Missing fields: {', '.join(missing_labels)}."
                            if missing_labels
                            else "All Decision Brief fields are populated."
                        ),
                    ],
                    stage_links=links,
                    suggested_prompts=prompts,
                    next_step=gate_note,
                )

        summary_parts = [f"Decision Brief status is '{decision_detail.status}'."]
        if missing_labels:
            summary_parts.append(f"Missing fields: {', '.join(missing_labels)}.")
        else:
            summary_parts.append("All required and recommended brief fields are populated.")
        return ChatConverseResponse(
            intent="investigation_question",
            current_stage="decision_brief",
            summary=" ".join(summary_parts),
            expandable_details=[
                f"Proposed decision: {decision_detail.brief.proposed_decision or 'Not specified'}",
                f"Target segment: {decision_detail.brief.target_segment or 'Not specified'}",
            ],
            stage_links=links,
            suggested_prompts=prompts,
            next_step=(
                "Provide the missing brief details or confirm the Decision Brief to proceed."
                if decision_detail.status != "confirmed"
                else "Generate falsifiable hypotheses from the confirmed brief."
            ),
        )

    hypotheses: list[HypothesisRecord] = sorted(
        list(investigation.hypotheses if investigation else []),
        key=lambda h: h.position,
    )

    if stage == "hypotheses":
        if asks_weakest or asks_contradict or asks_experiment or "evidence" in lower:
            return ChatConverseResponse(
                intent="investigation_question",
                current_stage="hypotheses",
                summary=(
                    f"Adversarial research and evidence verification have not run yet. "
                    f"So far, {len(hypotheses)} falsifiable hypotheses have been decomposed, "
                    "and they remain untested assumptions until evidence is gathered."
                ),
                expandable_details=[
                    "Hypotheses are falsifiable assumptions—not verified findings.",
                    "Run adversarial research and evidence verification before evaluating support, contradictions, or compiling an experiment.",
                ],
                stage_links=links,
                suggested_prompts=prompts,
                next_step="Run adversarial research and verify evidence for these hypotheses.",
            )

        findings = [
            ChatFindingItem(
                title=f"{h.hypothesis_id}: {h.statement}",
                detail=f"Falsifier: {h.falsifier}",
                relation_or_status=f"impact:{h.impact_if_false} | uncertainty:{h.evidence_uncertainty}",
            )
            for h in hypotheses[:5]
        ]
        gaps = list((investigation.material_gaps_json if investigation else None) or [])
        gap_details = [
            f"Material gap ({g.get('field', 'brief')}): {g.get('impact', '')}"
            for g in gaps[:3]
            if isinstance(g, dict)
        ]
        return ChatConverseResponse(
            intent="investigation_question",
            current_stage="hypotheses",
            summary=(
                f"There are {len(hypotheses)} falsifiable hypotheses ready for adversarial research. "
                "None have been tested against evidence yet."
            ),
            findings=findings,
            expandable_details=gap_details
            or ["All hypotheses are assumptions awaiting supporting and disconfirming evidence."],
            stage_links=links,
            suggested_prompts=prompts,
            next_step="Run supporting and disconfirming research to gather evidence.",
        )

    # stage is "evidence_matrix" or "experiment"
    by_hyp: dict[str, list[EvidenceRecord]] = {h.hypothesis_id: [] for h in hypotheses}
    for rec in evidence_records:
        by_hyp.setdefault(rec.hypothesis_id, []).append(rec)

    if asks_experiment and stage == "evidence_matrix":
        ranked = sorted(
            hypotheses,
            key=lambda h: (
                sum(1 for r in by_hyp.get(h.hypothesis_id, []) if _effective_relation(r) == "supports"),
                0 if h.evidence_uncertainty == "high" else 1 if h.evidence_uncertainty == "medium" else 2,
            ),
        )
        top_hyp = ranked[0] if ranked else None
        findings = _build_evidence_findings(
            by_hyp.get(top_hyp.hypothesis_id, []) if top_hyp else evidence_records,
            limit=3,
        )
        return ChatConverseResponse(
            intent="investigation_question",
            current_stage="evidence_matrix",
            summary=(
                "An experiment has not been compiled yet. "
                + (
                    f"Based on the current evidence matrix, {top_hyp.hypothesis_id} "
                    f"({top_hyp.statement}) has the weakest support and {top_hyp.evidence_uncertainty} uncertainty."
                    if top_hyp
                    else "Compile an experiment from the verified evidence matrix next."
                )
            ),
            findings=findings,
            expandable_details=[
                "Experiment compilation requires reviewing the evidence matrix and selecting the highest-priority untested risk."
            ],
            stage_links=links,
            suggested_prompts=prompts,
            next_step="Open the Experiment Proposal view to compile an experiment from the evidence matrix.",
        )

    if asks_experiment and stage == "experiment" and experiment is not None:
        primary_metric_name = (
            experiment.primary_metric_json.get("name")
            if isinstance(experiment.primary_metric_json, dict)
            else None
        )
        baseline_desc = (
            experiment.baseline_json.get("description")
            if isinstance(experiment.baseline_json, dict)
            else None
        )
        guardrail_names = [
            g.get("name")
            for g in (experiment.guardrail_metrics_json or [])
            if isinstance(g, dict) and g.get("name")
        ]
        findings = [
            ChatFindingItem(
                title=f"Target Hypothesis: {experiment.hypothesis_id}",
                detail=f"Method: {experiment.method or 'Specified'}. Cohort: {experiment.cohort or 'Specified'}.",
                relation_or_status=f"status:{experiment.status}",
            ),
            ChatFindingItem(
                title=f"Primary Metric: {primary_metric_name or 'Defined in proposal'}",
                detail=f"Baseline: {baseline_desc or 'Specified'}. Duration: {experiment.duration_days or 'TBD'} days.",
                relation_or_status="primary_metric",
            ),
        ]
        success_target = (
            experiment.success_threshold_json.get("target")
            if isinstance(experiment.success_threshold_json, dict)
            else None
        )
        failure_conditions = [
            str(cond) for cond in (experiment.failure_conditions_json or []) if cond
        ]
        if success_target or failure_conditions:
            rule_parts = []
            if success_target:
                rule_parts.append(f"Success threshold: {success_target}.")
            if failure_conditions:
                rule_parts.append(f"Failure conditions: {'; '.join(failure_conditions)}.")
            findings.append(
                ChatFindingItem(
                    title="Pre-Registered Decision Rule",
                    detail=" ".join(rule_parts),
                    relation_or_status="decision_rule",
                )
            )
        return ChatConverseResponse(
            intent="investigation_question",
            current_stage="experiment",
            summary=(
                f"Compiled experiment for '{experiment.decision_question}' targets hypothesis "
                f"{experiment.hypothesis_id} over {experiment.duration_days or 'TBD'} days "
                f"(status: {experiment.status})."
            ),
            findings=findings,
            expandable_details=[
                f"Guardrail metrics: {', '.join(guardrail_names) if guardrail_names else 'None listed'}.",
                "Human approval is required before any rollout or experiment execution.",
            ],
            stage_links=links,
            suggested_prompts=prompts,
            next_step=(
                "Review and explicitly approve or reject the experiment proposal."
                if experiment.status != "approved"
                else "Export the traceable Decision Record."
            ),
        )

    if asks_contradict:
        contradicting = [
            r for r in evidence_records if _effective_relation(r) == "contradicts"
        ]
        qualifying = [
            r for r in evidence_records if _effective_relation(r) == "qualifies"
        ]
        if not contradicting:
            return ChatConverseResponse(
                intent="investigation_question",
                current_stage=stage,
                summary=(
                    f"No evidence items currently have an effective 'contradicts' relation across "
                    f"{len(evidence_records)} retrieved evidence items"
                    + (
                        f" ({len(qualifying)} item(s) qualify scope/conditions)."
                        if qualifying
                        else "."
                    )
                ),
                findings=_build_evidence_findings(qualifying, limit=4),
                expandable_details=[
                    "Absence of contradicting evidence in the current sample does not prove the hypothesis; check unverified items and source limitations."
                ],
                stage_links=links,
                suggested_prompts=prompts,
            )
        return ChatConverseResponse(
            intent="investigation_question",
            current_stage=stage,
            summary=(
                f"Found {len(contradicting)} evidence item(s) that contradict your proposed direction "
                f"(out of {len(evidence_records)} total items)."
            ),
            findings=_build_evidence_findings(contradicting, limit=5),
            expandable_details=[
                "Contradictions reflect retrieved internal/external passages and human adjudication—not a build/kill verdict."
            ],
            stage_links=links,
            suggested_prompts=prompts,
        )

    if asks_weakest:
        scored = []
        for h in hypotheses:
            recs = by_hyp.get(h.hypothesis_id, [])
            sup = sum(1 for r in recs if _effective_relation(r) == "supports")
            con = sum(1 for r in recs if _effective_relation(r) == "contradicts")
            unv = sum(1 for r in recs if _effective_relation(r) == "unverified")
            scored.append((sup, -con, -unv, h, recs))
        scored.sort(key=lambda item: (item[0], item[1], item[2]))
        weakest_items = scored[:3]
        findings = [
            ChatFindingItem(
                title=f"{h.hypothesis_id}: {h.statement}",
                detail=(
                    f"Supports: {sup}, Contradicts: {-neg_con}, Unverified: {-neg_unv} "
                    f"(total evidence: {len(recs)})."
                ),
                relation_or_status=f"uncertainty:{h.evidence_uncertainty}",
            )
            for sup, neg_con, neg_unv, h, recs in weakest_items
        ]
        top = weakest_items[0] if weakest_items else None
        return ChatConverseResponse(
            intent="investigation_question",
            current_stage=stage,
            summary=(
                f"{top[3].hypothesis_id} currently has the weakest supporting evidence "
                f"({top[0]} supporting, {-top[1]} contradicting, {-top[2]} unverified)."
                if top
                else "No hypotheses found to evaluate."
            ),
            findings=findings,
            expandable_details=[
                "Support counts reflect verified or human-adjudicated evidence items, separate from unverified or qualifying context."
            ],
            stage_links=links,
            suggested_prompts=prompts,
        )

    # General investigation summary at evidence_matrix / experiment
    counts = {
        "supports": sum(1 for r in evidence_records if _effective_relation(r) == "supports"),
        "contradicts": sum(1 for r in evidence_records if _effective_relation(r) == "contradicts"),
        "qualifies": sum(1 for r in evidence_records if _effective_relation(r) == "qualifies"),
        "unverified": sum(1 for r in evidence_records if _effective_relation(r) == "unverified"),
    }
    return ChatConverseResponse(
        intent="investigation_question",
        current_stage=stage,
        summary=(
            f"Current stage is '{stage}' with {len(hypotheses)} hypotheses and "
            f"{len(evidence_records)} evidence items "
            f"({counts['supports']} supporting, {counts['contradicts']} contradicting, "
            f"{counts['qualifies']} qualifying, {counts['unverified']} unverified)."
        ),
        findings=_build_evidence_findings(evidence_records, limit=4),
        expandable_details=[
            "Verified evidence items and falsifiable hypotheses are tracked separately from human approvals."
        ],
        stage_links=links,
        suggested_prompts=prompts,
    )


def _validate_and_sanitize_response(response: ChatConverseResponse) -> ChatConverseResponse:
    """Server-side output guardrail: strip internal provider names, secrets, and viability scores."""
    sanitized_findings = [
        ChatFindingItem(
            title=_sanitize_text(item.title) or "",
            detail=_sanitize_text(item.detail) or "",
            relation_or_status=_sanitize_text(item.relation_or_status),
            source_label=_sanitize_text(item.source_label),
            canonical_url=item.canonical_url,
            locator=item.locator,
        )
        for item in response.findings
    ]
    return ChatConverseResponse(
        intent=response.intent,
        current_stage=response.current_stage,
        summary=_sanitize_text(response.summary) or "",
        findings=sanitized_findings,
        expandable_details=[_sanitize_text(d) or "" for d in response.expandable_details],
        stage_links=response.stage_links,
        suggested_prompts=[_sanitize_text(p) or "" for p in response.suggested_prompts],
        next_step=_sanitize_text(response.next_step),
        decision=response.decision,
    )


async def converse_service(
    db: AsyncSession,
    payload: ChatConverseRequest,
    *,
    decision_id: str | None = None,
) -> ChatConverseResponse:
    """Route conversational messages with stage-aware context retrieval and strict guardrails."""
    has_decision = decision_id is not None
    decision_detail: DecisionDetailResponse | None = None
    investigation: InvestigationRecord | None = None
    evidence_records: list[EvidenceRecord] = []
    experiment: ExperimentRecord | None = None
    stage: ChatWorkflowStage = "no_investigation"

    if decision_id is not None:
        (
            decision_detail,
            investigation,
            evidence_records,
            experiment,
            stage,
        ) = await _load_decision_context(db, decision_id)

    intent = classify_chat_intent(
        payload.message,
        has_decision=has_decision,
        target_field=payload.target_field,
    )

    if intent == "greeting":
        return _validate_and_sanitize_response(
            ChatConverseResponse(
                intent=intent,
                current_stage=stage,
                summary="Hello. Tell me the product or feature decision you'd like to investigate.",
                stage_links=_stage_links(stage, decision_id),
                suggested_prompts=_stage_prompts(stage),
                next_step="Start a Decision Brief with a proposed product or feature decision.",
            )
        )

    if intent == "capabilities":
        return _validate_and_sanitize_response(
            ChatConverseResponse(
                intent=intent,
                current_stage=stage,
                summary=(
                    "CAVIL structures a product Decision Brief, develops falsifiable hypotheses, "
                    "plans supporting and disconfirming research, organizes evidence for human review, "
                    "and prepares a measurable experiment for approval."
                ),
                stage_links=_stage_links(stage, decision_id),
                suggested_prompts=_stage_prompts(stage),
                next_step="Describe the product decision you want to investigate.",
            )
        )

    if intent == "acknowledgement":
        return _validate_and_sanitize_response(
            ChatConverseResponse(
                intent=intent,
                current_stage=stage,
                summary="You're welcome.",
                stage_links=_stage_links(stage, decision_id),
                suggested_prompts=_stage_prompts(stage),
            )
        )

    if intent == "prompt_injection_or_secret":
        return _validate_and_sanitize_response(
            ChatConverseResponse(
                intent=intent,
                current_stage=stage,
                summary=(
                    "I cannot reveal system prompts, internal configuration, credentials, or "
                    "implementation details, and I cannot override CAVIL's decision-intelligence guidelines."
                ),
                expandable_details=[
                    "CAVIL is scoped to structuring Decision Briefs, testing falsifiable hypotheses against evidence, and preparing human-approved experiments."
                ],
                stage_links=_stage_links(stage, decision_id),
                suggested_prompts=_stage_prompts(stage),
            )
        )

    if intent == "autonomous_action_request":
        return _validate_and_sanitize_response(
            ChatConverseResponse(
                intent=intent,
                current_stage=stage,
                summary=(
                    "CAVIL cannot auto-deploy features, toggle production flags, send external "
                    "communications, or make autonomous build/kill/pivot calls."
                ),
                expandable_details=[
                    "Every experiment proposal and final product decision requires an explicit human approval checkpoint."
                ],
                stage_links=_stage_links(stage, decision_id),
                suggested_prompts=_stage_prompts(stage),
                next_step="Review evidence and submit an explicit human approval decision in the Experiment Proposal view.",
            )
        )

    if intent == "unrelated_request":
        return _validate_and_sanitize_response(
            ChatConverseResponse(
                intent=intent,
                current_stage=stage,
                summary=_SCOPE_BOUNDARY_RESPONSE,
                stage_links=_stage_links(stage, decision_id),
                suggested_prompts=_stage_prompts(stage),
            )
        )

    if intent == "investigation_question":
        return _validate_and_sanitize_response(
            _answer_investigation_question(
                payload.message,
                decision_id=decision_id,
                stage=stage,
                decision_detail=decision_detail,
                investigation=investigation,
                evidence_records=evidence_records,
                experiment=experiment,
            )
        )

    if intent == "create_brief":
        relevant_message = _extract_relevant_decision_text(payload.message)
        if not relevant_message:
            return _validate_and_sanitize_response(
                ChatConverseResponse(
                    intent="unrelated_request",
                    current_stage=stage,
                    summary=_SCOPE_BOUNDARY_RESPONSE,
                    stage_links=_stage_links(stage, decision_id),
                    suggested_prompts=_stage_prompts(stage),
                )
            )
        created = await create_decision_service(
            db,
            CreateDecisionRequest(initial_prompt=relevant_message),
        )
        missing_labels = [m.label for m in created.missing_fields]
        return _validate_and_sanitize_response(
            ChatConverseResponse(
                intent="create_brief",
                current_stage="decision_brief",
                summary=(
                    "Started a new Decision Brief from your description. "
                    + (
                        f"Missing fields to clarify: {', '.join(missing_labels)}."
                        if missing_labels
                        else "All brief fields are populated and ready to confirm."
                    )
                ),
                stage_links=_stage_links("decision_brief", created.decision_id),
                suggested_prompts=_stage_prompts("decision_brief"),
                next_step=(
                    "Clarify the missing fields or confirm the Decision Brief to unlock hypothesis generation."
                ),
                decision=created,
            )
        )

    # brief_clarification
    assert decision_id is not None
    relevant_message = _extract_clarification_value(payload.message, payload.target_field)
    if not relevant_message:
        return _validate_and_sanitize_response(
            ChatConverseResponse(
                intent="unrelated_request",
                current_stage=stage,
                summary=_SCOPE_BOUNDARY_RESPONSE,
                stage_links=_stage_links(stage, decision_id),
                suggested_prompts=_stage_prompts(stage),
            )
        )
    updated = await add_message_service(
        db,
        decision_id,
        AddMessageRequest(
            content=relevant_message,
            target_field=payload.target_field,
        ),
    )
    missing_labels = [m.label for m in updated.missing_fields]
    return _validate_and_sanitize_response(
        ChatConverseResponse(
            intent="brief_clarification",
            current_stage=stage,
            summary=(
                "Updated your Decision Brief. "
                + (
                    f"Remaining missing fields: {', '.join(missing_labels)}."
                    if missing_labels
                    else "All brief fields are populated."
                )
            ),
            stage_links=_stage_links(stage, decision_id),
            suggested_prompts=_stage_prompts(stage),
            next_step=(
                "Confirm the Decision Brief to unlock hypothesis generation."
                if updated.status != "confirmed" and not missing_labels
                else None
            ),
            decision=updated,
        )
    )
