export type DecisionStatus = "draft" | "needs_clarification" | "confirmed";

export type DecisionType =
  | "feature_rollout"
  | "pricing_packaging"
  | "segment_expansion"
  | "workflow_change"
  | "other";

export type BriefFieldKey =
  | "company_context"
  | "proposed_decision"
  | "target_segment"
  | "desired_outcome"
  | "constraints"
  | "known_evidence";

export type GapSeverity = "required" | "recommended";

export type MessageRole = "founder" | "cavil" | "system";

export interface DecisionBrief {
  company_context: string | null;
  proposed_decision: string | null;
  target_segment: string | null;
  desired_outcome: string | null;
  constraints: string | null;
  known_evidence: string | null;
  decision_type: DecisionType;
}

export interface DecisionBriefPatch {
  company_context?: string | null;
  proposed_decision?: string | null;
  target_segment?: string | null;
  desired_outcome?: string | null;
  constraints?: string | null;
  known_evidence?: string | null;
  decision_type?: DecisionType | null;
}

export interface MissingFieldItem {
  field: BriefFieldKey;
  label: string;
  severity: GapSeverity;
  question: string;
  reason: string;
}

export interface DecisionMessage {
  message_id: string;
  decision_id: string;
  role: MessageRole;
  content: string;
  extracted_fields: BriefFieldKey[];
  asked_fields: BriefFieldKey[];
  created_at: string;
}

export interface WorkflowStageGate {
  research_unlocked: boolean;
  blocked_reason: string | null;
  next_stage: "hypothesis_decomposition";
}

export interface DecisionDetailResponse {
  decision_id: string;
  title: string;
  status: DecisionStatus;
  brief: DecisionBrief;
  missing_fields: MissingFieldItem[];
  can_confirm: boolean;
  research_gate: WorkflowStageGate;
  messages: DecisionMessage[];
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DecisionSummaryItem {
  decision_id: string;
  title: string;
  status: DecisionStatus;
  can_confirm: boolean;
  research_unlocked: boolean;
  missing_required_count: number;
  created_at: string;
  updated_at: string;
}

export interface DecisionListResponse {
  items: DecisionSummaryItem[];
}

export interface ApiErrorDetail {
  code?: string;
  message: string;
  missing_fields?: MissingFieldItem[] | BriefFieldKey[];
  detail?: unknown;
}

export interface CreateDecisionPayload {
  initial_prompt?: string | null;
  title?: string | null;
  brief?: DecisionBriefPatch | null;
}

export interface SendMessagePayload {
  content: string;
  target_field?: BriefFieldKey | null;
}

export interface UpdateDecisionPayload {
  title?: string | null;
  brief?: DecisionBriefPatch | null;
}

export interface ConfirmDecisionPayload {
  confirmed_by?: string | null;
}

export interface RestartDecisionPayload {
  mode?: "reset_current";
}

export interface InvestigationGateResponse {
  decision_id?: string;
  investigation_id?: string;
  status: string;
  research_unlocked?: boolean;
  message?: string;
  next_stage?: string;
  missing_fields?: MissingFieldItem[] | BriefFieldKey[];
}

export type InvestigationStatus =
  | "pending"
  | "running"
  | "completed"
  | "partial"
  | "failed"
  | string;

export type OrdinalRiskLevel = "high" | "medium" | "low" | string;

export interface NormalizedBrief {
  decision_id?: string;
  title?: string | null;
  decision_type?: DecisionType | string | null;
  company_context?: string | null;
  proposed_decision?: string | null;
  target_segment?: string | null;
  desired_outcome?: string | null;
  constraints?: string | null;
  known_evidence?: string | null;
  summary?: string | null;
  key_assumptions?: string[];
}

export interface MaterialGapItem {
  gap_id: string;
  field: BriefFieldKey | string;
  severity: "high" | "medium" | "low" | GapSeverity | string;
  description: string;
  why_it_matters: string;
}

export interface RiskAssessment {
  impact_if_false: OrdinalRiskLevel;
  evidence_uncertainty: OrdinalRiskLevel;
  reversibility: OrdinalRiskLevel;
  rationale?: string | null;
}

export interface HypothesisItem {
  hypothesis_id: string;
  statement: string;
  why_it_matters: string;
  supporting_evidence_needed: string[];
  disconfirming_evidence_needed: string[];
  falsifier: string;
  rationale: string;
  uncertainty: string;
  risk?: RiskAssessment;
  risk_assessment?: RiskAssessment;
}

export interface WorkflowProgressEvent {
  event_id?: string;
  stage: string;
  status: "started" | "completed" | "failed" | "fallback" | "skipped" | string;
  message: string;
  timestamp?: string;
  created_at?: string;
}

export interface InvestigationError {
  code: string;
  message: string;
  stage?: string | null;
  retryable?: boolean;
}

export interface InvestigationResponse {
  investigation_id: string;
  decision_id: string;
  status: InvestigationStatus;
  current_stage?: string | null;
  model_used: string | null;
  is_fallback: boolean;
  fallback_reason?: string | null;
  scope_note: string;
  normalized_brief: NormalizedBrief | null;
  material_gaps: MaterialGapItem[];
  hypotheses: HypothesisItem[];
  events: WorkflowProgressEvent[];
  error?: InvestigationError | null;
  created_at: string;
  updated_at?: string;
  completed_at?: string | null;
  research_unlocked?: boolean;
  message?: string;
  next_stage?: string;
}

export interface InvestigationListResponse {
  items: InvestigationResponse[];
  total?: number;
}

export interface DeleteDecisionResponse {
  deleted?: boolean;
  decision_id?: string;
}

export type ChatConverseStage =
  | "no_investigation"
  | "decision_brief"
  | "hypotheses"
  | "evidence_matrix"
  | "experiment";

export interface ChatConverseFinding {
  title?: string | null;
  text: string;
  source_name?: string | null;
  source_type?: string | null;
  relation?: string | null;
  status?: string | null;
  canonical_url?: string | null;
  locator?: string | null;
}

export interface ChatConverseExpandableDetails {
  assumptions?: string[];
  verified_findings?: string[];
  missing_info?: string[];
  limitations?: string[];
}

export interface ChatConverseStageLink {
  label: string;
  href: string;
  stage?: string;
}

export interface ChatConverseResponse {
  decision_id?: string | null;
  decision?: DecisionDetailResponse | null;
  brief_updated?: boolean;
  intent?: string;
  stage?: ChatConverseStage | string;
  summary: string;
  findings?: ChatConverseFinding[];
  expandable_details?: ChatConverseExpandableDetails | null;
  stage_links?: ChatConverseStageLink[];
  extracted_fields?: BriefFieldKey[];
  suggested_prompts?: string[];
  created_at?: string;
}

export interface ConverseWithoutDecisionPayload {
  content: string;
  decision_type?: DecisionType;
}

export interface ConverseWithDecisionPayload {
  content: string;
  target_field?: BriefFieldKey | null;
}

export const BRIEF_FIELD_DEFINITIONS: ReadonlyArray<{
  key: BriefFieldKey;
  label: string;
  shortLabel: string;
  placeholder: string;
  requiredByDefault: boolean;
}> = [
  {
    key: "company_context",
    label: "Company & Product Context",
    shortLabel: "Company context",
    placeholder:
      "Describe your product, stage, current workflow, and existing customer base...",
    requiredByDefault: true,
  },
  {
    key: "proposed_decision",
    label: "Proposed Decision",
    shortLabel: "Proposed decision",
    placeholder:
      "What specific feature, pricing change, or product bet are you considering?",
    requiredByDefault: true,
  },
  {
    key: "target_segment",
    label: "Target Segment",
    shortLabel: "Target segment",
    placeholder:
      "Which customer segment, company size, or buyer persona is this bet aimed at?",
    requiredByDefault: true,
  },
  {
    key: "desired_outcome",
    label: "Desired Outcome",
    shortLabel: "Desired outcome",
    placeholder:
      "What measurable product or business outcome would justify building this?",
    requiredByDefault: true,
  },
  {
    key: "constraints",
    label: "Constraints",
    shortLabel: "Constraints",
    placeholder:
      "List engineering bandwidth, timeline, compliance, or budget boundaries...",
    requiredByDefault: false,
  },
  {
    key: "known_evidence",
    label: "Known Evidence",
    shortLabel: "Known evidence",
    placeholder:
      "Summarize existing support tickets, feature requests, usage metrics, or competitor observations...",
    requiredByDefault: false,
  },
] as const;

export const DECISION_TYPE_OPTIONS: ReadonlyArray<{
  value: DecisionType;
  label: string;
}> = [
  { value: "feature_rollout", label: "Feature Rollout" },
  { value: "workflow_change", label: "Workflow Change" },
  { value: "pricing_packaging", label: "Pricing & Packaging" },
  { value: "segment_expansion", label: "Segment Expansion" },
  { value: "other", label: "Other Decision" },
] as const;

export function formatDecisionTypeLabel(type: string): string {
  const match = DECISION_TYPE_OPTIONS.find((opt) => opt.value === type);
  if (match) return match.label;
  return type
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatFieldLabel(field: BriefFieldKey | string): string {
  const match = BRIEF_FIELD_DEFINITIONS.find((item) => item.key === field);
  return match ? match.label : field;
}
