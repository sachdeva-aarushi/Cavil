export type ResearchBranch = "supporting" | "disconfirming";

export type AdapterName = "internal_csv" | "ingested_url" | "github" | "hn";

export type ResearchRunStatus =
  | "pending"
  | "running"
  | "completed"
  | "partial"
  | "failed";

export type AdapterRunStatus = "succeeded" | "failed" | "skipped" | "partial";

export type CandidateSourceType =
  | "internal_csv"
  | "official_docs"
  | "github"
  | "hn"
  | "research";

export interface ResearchBudget {
  max_hypotheses: number;
  max_sources_per_hypothesis: number;
  max_total_fetched_pages: number;
  request_timeout_seconds: number;
}

export interface ResearchUsage {
  hypotheses_planned: number;
  queries_planned: number;
  pages_fetched: number;
  candidates_retrieved: number;
  candidates_kept: number;
  duplicates_collapsed: number;
}

export interface AdapterStatusItem {
  adapter: AdapterName;
  status: AdapterRunStatus;
  candidates_found: number;
  error_code: string | null;
  error_message: string | null;
}

export interface ResearchQueryPlanItem {
  plan_id: string | null;
  hypothesis_id: string;
  branch: ResearchBranch;
  query_text: string;
  target_adapters: AdapterName[];
  rationale: string;
}

export interface EvidenceCandidateItem {
  candidate_id: string;
  hypothesis_id: string;
  plan_id: string;
  branch: ResearchBranch;
  source_id: string | null;
  source_type: CandidateSourceType;
  source_name: string;
  canonical_url: string | null;
  locator: string;
  excerpt: string;
  content_hash: string;
  independence_group: string;
  duplicate_count: number;
  bm25_score: number;
  is_synthetic: boolean;
  published_at: string | null;
  captured_at: string;
  metadata: Record<string, unknown>;
  epistemic_status: string;
}

export interface ResearchWorkflowEvent {
  event_id: string;
  stage: string;
  status: string;
  detail: string;
  created_at: string;
}

export interface ResearchRunRequest {
  include_github?: boolean;
  include_hn?: boolean;
  max_sources_per_hypothesis?: number | null;
}

export interface ResearchRunError {
  code: string;
  message: string;
}

export interface ResearchRunResponse {
  run_id: string;
  investigation_id: string;
  decision_id: string;
  status: ResearchRunStatus;
  current_stage: string;
  planner_model_used: string;
  planner_is_fallback: boolean;
  planner_fallback_reason: string | null;
  scope_note: string;
  budget: ResearchBudget;
  usage: ResearchUsage;
  adapter_statuses: AdapterStatusItem[];
  query_plans: ResearchQueryPlanItem[];
  evidence_candidates: EvidenceCandidateItem[];
  events: ResearchWorkflowEvent[];
  error: ResearchRunError | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface ResearchRunListResponse {
  items: ResearchRunResponse[];
}
