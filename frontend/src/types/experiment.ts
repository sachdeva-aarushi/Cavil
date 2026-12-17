import type { DecisionBrief } from "@/types/decision";
import type {
  EvidenceRelation,
  ReviewEventItem,
  ReviewStatus,
} from "@/types/evidence";

export type ExperimentStatus =
  | "draft"
  | "ready_for_approval"
  | "approved"
  | "rejected";

export type EvidenceStatus =
  | "complete"
  | "incomplete"
  | "conflicting"
  | "insufficient";

export interface MetricDefinition {
  name: string;
  definition?: string | null;
  unit?: string | null;
}

export interface BaselineSpec {
  value?: string | number | null;
  unit?: string | null;
  collection_plan?: string | null;
}

export interface SuccessThreshold {
  operator: "gte" | "lte" | "gt" | "lt" | "eq";
  value: string | number;
  unit?: string | null;
  rationale?: string | null;
}

export interface LinkedEvidence {
  evidence_id: string;
  source_name: string;
  canonical_url: string | null;
  excerpt: string;
  review_status: "accepted" | "edited";
  effective_relation: string;
}

export interface MetricConflict {
  metric_name: string;
  normalized_name: string;
  evidence_ids: string[];
  definitions: string[];
  units: string[];
  reason: string;
}

export interface MissingExperimentField {
  field: string;
  label: string;
  reason: string;
}

export interface ApprovalBlocker {
  code: string;
  field: string | null;
  message: string;
}

export interface PrioritySelection {
  hypothesis_id: string;
  impact_if_false: "low" | "medium" | "high";
  evidence_uncertainty: "low" | "medium" | "high";
  reversibility: "low" | "medium" | "high";
  reason: string;
}

export interface ExperimentApprovalEvent {
  event_id: string;
  experiment_id: string;
  decision_id: string;
  action: "approve" | "reject";
  actor: string;
  snapshot: Record<string, unknown>;
  note: string | null;
  created_at: string;
}

export interface ExperimentResponse {
  experiment_id: string;
  decision_id: string;
  investigation_id: string;
  run_id: string | null;
  status: ExperimentStatus;
  evidence_status: EvidenceStatus;
  decision_question: string;
  target_segment: string;
  cohort: string | null;
  inclusion_criteria: string[];
  hypothesis_id: string;
  hypothesis: string;
  falsifier: string;
  rationale: string;
  method: string | null;
  duration_days: number | null;
  primary_metric: MetricDefinition | null;
  baseline: BaselineSpec | null;
  guardrail_metrics: MetricDefinition[];
  success_threshold: SuccessThreshold | null;
  failure_conditions: string[];
  minimum_observations: number | null;
  owner: string | null;
  linked_evidence: LinkedEvidence[];
  metric_conflicts: MetricConflict[];
  missing_fields: MissingExperimentField[];
  approval_blockers: ApprovalBlocker[];
  priority_selection: PrioritySelection;
  scope_note: string;
  approved_by: string | null;
  approved_at: string | null;
  approval_events: ExperimentApprovalEvent[];
  created_at: string;
  updated_at: string;
}

export interface ExperimentSummary {
  experiment_id: string;
  decision_id: string;
  decision_question: string;
  status: ExperimentStatus;
  evidence_status: EvidenceStatus;
  hypothesis_id: string;
  primary_metric: MetricDefinition | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExperimentListResponse {
  items: ExperimentSummary[];
}

export interface ExperimentCreateRequest {
  investigation_id?: string | null;
  run_id?: string | null;
  cohort?: string | null;
  inclusion_criteria?: string[];
  method?: string | null;
  duration_days?: number | null;
  primary_metric?: MetricDefinition | null;
  baseline?: BaselineSpec | null;
  guardrail_metrics?: MetricDefinition[];
  success_threshold?: SuccessThreshold | null;
  failure_conditions?: string[] | null;
  rationale?: string | null;
  minimum_observations?: number | null;
  owner?: string | null;
}

export interface ExperimentPatchRequest {
  cohort?: string | null;
  inclusion_criteria?: string[] | null;
  method?: string | null;
  duration_days?: number | null;
  primary_metric?: MetricDefinition | null;
  baseline?: BaselineSpec | null;
  guardrail_metrics?: MetricDefinition[] | null;
  success_threshold?: SuccessThreshold | null;
  failure_conditions?: string[] | null;
  rationale?: string | null;
  minimum_observations?: number | null;
  owner?: string | null;
}

export interface ExperimentApprovalRequest {
  action: "approve" | "reject";
  actor: string;
  note?: string | null;
}

export interface DecisionRecordHypothesis {
  hypothesis_id: string;
  position: number;
  statement: string;
  why_it_matters: string;
  supporting_evidence_needed: string[];
  disconfirming_evidence_needed: string[];
  falsifier: string;
  rationale: string;
  uncertainty: string;
  impact_if_false: string;
  evidence_uncertainty: string;
  reversibility: string;
  status: string;
}

export interface DecisionRecordEvidence {
  evidence_id: string;
  decision_id: string;
  investigation_id: string | null;
  run_id: string | null;
  candidate_id: string | null;
  hypothesis_id: string;
  source_id: string | null;
  source_type: string;
  source_name: string;
  canonical_url: string | null;
  captured_at: string;
  published_at: string | null;
  excerpt: string;
  locator: string;
  branch: string;
  independence_group: string;
  duplicate_count: number;
  is_synthetic: boolean;
  relation_suggestion: EvidenceRelation;
  relation_reason: string;
  epistemic_status: string;
  quality_dimensions: Record<string, string>;
  quality_explanations: Record<string, string>;
  limitations: string[];
  review_status: ReviewStatus;
  human_relation: EvidenceRelation | null;
  effective_relation: EvidenceRelation;
  human_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_events: ReviewEventItem[];
  metadata: Record<string, unknown>;
}

export interface DecisionRecordExportResponse {
  record_type: "cavil_decision_record";
  schema_version: "1.0";
  filename: string;
  exported_at: string;
  decision: {
    decision_id: string;
    title: string;
    status: "confirmed";
    brief: DecisionBrief;
    confirmed_at: string;
    created_at: string;
    updated_at: string;
  };
  confirmation_events: Array<{
    event_id: string;
    stage: string;
    status: string;
    detail: string;
    created_at: string;
  }>;
  investigation: {
    investigation_id: string;
    status: string;
    model_used: string;
    is_fallback: boolean;
    fallback_reason: string | null;
    created_at: string;
    completed_at: string | null;
  };
  research_run: {
    run_id: string;
    status: string;
    current_stage: string;
    adapter_statuses: Array<Record<string, unknown>>;
    error_code: string | null;
    error_message: string | null;
    created_at: string;
    completed_at: string | null;
  } | null;
  hypotheses: DecisionRecordHypothesis[];
  evidence: DecisionRecordEvidence[];
  experiment: ExperimentResponse;
  approval_event: ExperimentApprovalEvent;
  scope_note: string;
}
