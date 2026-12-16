import type {
  DecisionStatus,
  OrdinalRiskLevel,
  RiskAssessment,
} from "@/types/decision";
import type {
  AdapterStatusItem,
  ResearchRunError,
  ResearchRunStatus,
} from "@/types/research";

export type EvidenceRelation =
  | "supports"
  | "contradicts"
  | "qualifies"
  | "neutral"
  | "unverified";

export type QualityLevel = "high" | "medium" | "low" | "unknown";

export type ReviewStatus =
  | "pending"
  | "accepted"
  | "rejected"
  | "edited"
  | "unresolved";

export type ReviewAction =
  | "accept"
  | "reject"
  | "edit_relation"
  | "mark_unresolved";

export type EvidenceBranch = "supporting" | "disconfirming";

export type EvidenceSourceType =
  | "internal_csv"
  | "official_docs"
  | "github"
  | "hn"
  | "research";

export interface QualityDimensions {
  authority: QualityLevel;
  recency: QualityLevel;
  specificity: QualityLevel;
  segment_fit: QualityLevel;
  independence: QualityLevel;
}

export interface QualityExplanations {
  authority?: string | null;
  recency?: string | null;
  specificity?: string | null;
  segment_fit?: string | null;
  independence?: string | null;
  [key: string]: string | null | undefined;
}

export interface ReviewEventItem {
  review_event_id: string;
  evidence_id: string;
  decision_id: string;
  original_relation_suggestion: EvidenceRelation;
  previous_review_status: ReviewStatus;
  new_review_status: ReviewStatus;
  action: ReviewAction | string;
  reviewed_relation: EvidenceRelation | null;
  note: string | null;
  actor: string;
  created_at: string;
}

export interface EvidenceItem {
  evidence_id: string;
  decision_id: string;
  investigation_id?: string | null;
  run_id?: string | null;
  candidate_id?: string | null;
  hypothesis_id: string;
  branch: EvidenceBranch | string;
  source_id: string | null;
  source_type: EvidenceSourceType | string;
  source_name: string;
  canonical_url: string | null;
  captured_at: string;
  published_at: string | null;
  excerpt: string;
  locator: string;
  independence_group: string;
  duplicate_count: number;
  is_synthetic: boolean;
  relation_suggestion: EvidenceRelation;
  relation_reason: string;
  epistemic_status?: string;
  quality_dimensions: QualityDimensions;
  quality_explanations?: QualityExplanations | null;
  limitations: string[];
  review_status: ReviewStatus;
  human_relation: EvidenceRelation | null;
  effective_relation?: EvidenceRelation;
  human_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_events?: ReviewEventItem[];
  metadata?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}

export interface HypothesisEvidenceGroup {
  hypothesis_id: string;
  statement: string;
  why_it_matters?: string | null;
  falsifier: string;
  risk_assessment?: RiskAssessment | null;
  risk?: RiskAssessment | null;
  impact_if_false?: OrdinalRiskLevel | null;
  evidence_uncertainty?: OrdinalRiskLevel | null;
  reversibility?: OrdinalRiskLevel | null;
  items?: EvidenceItem[];
  supporting_count?: number;
  disconfirming_count?: number;
  pending_count?: number;
  unresolved_count?: number;
}

export interface EvidenceSummary {
  total_items: number;
  supporting_branch_count: number;
  disconfirming_branch_count: number;
  pending_count: number;
  accepted_count?: number;
  rejected_count?: number;
  edited_count?: number;
  unresolved_count: number;
  source_type_counts?: Record<string, number>;
  by_source_type?: Record<string, number>;
  relation_counts?: Record<string, number>;
}

export interface EvidenceMatrixResponse {
  decision_id: string;
  decision_title?: string | null;
  decision_status: DecisionStatus | string;
  investigation_id?: string | null;
  run_id: string | null;
  run_status?: ResearchRunStatus | string | null;
  run_error?: ResearchRunError | null;
  scope_note: string;
  adapter_statuses: AdapterStatusItem[];
  summary: EvidenceSummary;
  hypothesis_groups: HypothesisEvidenceGroup[];
  items?: EvidenceItem[];
}

export interface EvidenceMatrixQueryParams {
  hypothesis_id?: string;
  source_type?: string;
  review_status?: ReviewStatus | string;
  branch?: EvidenceBranch | string;
  run_id?: string;
}

export interface EvidenceReviewPatchPayload {
  action: ReviewAction;
  human_relation?: EvidenceRelation | null;
  note?: string | null;
  actor?: string | null;
}

export const EVIDENCE_RELATIONS: ReadonlyArray<{
  value: EvidenceRelation;
  label: string;
  description: string;
}> = [
  {
    value: "supports",
    label: "Supports",
    description: "Relevant passage consistent with the hypothesis.",
  },
  {
    value: "contradicts",
    label: "Contradicts",
    description: "Directly challenges a material part of the hypothesis.",
  },
  {
    value: "qualifies",
    label: "Qualifies",
    description: "Narrows, conditions, or limits the hypothesis scope.",
  },
  {
    value: "neutral",
    label: "Neutral",
    description: "Related context that does not establish either direction.",
  },
  {
    value: "unverified",
    label: "Unverified",
    description: "Passage or claim could not be reliably verified yet.",
  },
] as const;

export const REVIEW_STATUS_OPTIONS: ReadonlyArray<{
  value: ReviewStatus;
  label: string;
}> = [
  { value: "pending", label: "Pending" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
  { value: "edited", label: "Edited" },
  { value: "unresolved", label: "Unresolved" },
] as const;

export const SOURCE_TYPE_OPTIONS: ReadonlyArray<{
  value: EvidenceSourceType;
  label: string;
}> = [
  { value: "internal_csv", label: "Internal CSV" },
  { value: "official_docs", label: "Official Docs" },
  { value: "github", label: "GitHub" },
  { value: "hn", label: "Hacker News" },
  { value: "research", label: "Research" },
] as const;

export const QUALITY_DIMENSION_META: ReadonlyArray<{
  key: keyof QualityDimensions;
  label: string;
}> = [
  { key: "authority", label: "Authority" },
  { key: "recency", label: "Recency" },
  { key: "specificity", label: "Specificity" },
  { key: "segment_fit", label: "Segment Fit" },
  { key: "independence", label: "Independence" },
] as const;

export function formatSourceTypeLabel(sourceType: string): string {
  const match = SOURCE_TYPE_OPTIONS.find((opt) => opt.value === sourceType);
  if (match) return match.label;
  return sourceType
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatRelationLabel(relation: EvidenceRelation | string): string {
  const match = EVIDENCE_RELATIONS.find((opt) => opt.value === relation);
  if (match) return match.label;
  return String(relation)
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatReviewStatusLabel(status: ReviewStatus | string): string {
  const match = REVIEW_STATUS_OPTIONS.find((opt) => opt.value === status);
  if (match) return match.label;
  return String(status)
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
