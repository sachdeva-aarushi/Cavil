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
