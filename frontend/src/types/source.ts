export type SourceKind = "internal_csv" | "public_url";

export type CsvDatasetType =
  | "feature_requests"
  | "support_tickets"
  | "usage_aggregates";

export type PublicSourceType =
  | "official_docs"
  | "pricing"
  | "changelog"
  | "github"
  | "hn";

export type SourceType = CsvDatasetType | PublicSourceType;

export type SourceFetchStatus =
  | "pending"
  | "ingested"
  | "fetched"
  | "partial"
  | "failed";

export type RowValidationStatus = "valid" | "warning" | "invalid";

export interface DatasetWarning {
  code: string;
  message: string;
  field: string | null;
  affected_rows: number;
}

export interface RowValidationIssue {
  code: string;
  field: string | null;
  message: string;
  severity: "warning" | "error";
}

export interface CsvDatasetOption {
  value: CsvDatasetType;
  label: string;
  description: string;
  requiredFields: readonly string[];
  optionalFields: readonly string[];
}

export const CSV_DATASET_OPTIONS: ReadonlyArray<CsvDatasetOption> = [
  {
    value: "feature_requests",
    label: "Feature Requests",
    description:
      "Customer requests with identifiers, timestamps, and request narratives.",
    requiredFields: [
      "request_id",
      "created_at",
      "request_text",
      "customer_id",
    ],
    optionalFields: ["segment", "account_size", "status", "source_channel"],
  },
  {
    value: "support_tickets",
    label: "Support Tickets",
    description:
      "Support issues, resolutions, severity, and product-area metadata.",
    requiredFields: [
      "ticket_id",
      "created_at",
      "issue_text",
      "resolution_text",
    ],
    optionalFields: [
      "severity",
      "product_area",
      "account_id",
      "tags",
      "status",
    ],
  },
  {
    value: "usage_aggregates",
    label: "Usage Aggregates",
    description:
      "Period-bounded product usage metrics by segment, cohort, and sample size.",
    requiredFields: [
      "period_start",
      "period_end",
      "segment",
      "metric_name",
      "metric_value",
    ],
    optionalFields: [
      "cohort",
      "denominator",
      "sample_size",
      "metric_definition",
    ],
  },
] as const;

export interface PublicSourceOption {
  value: PublicSourceType;
  label: string;
  hint: string;
}

export const PUBLIC_SOURCE_OPTIONS: ReadonlyArray<PublicSourceOption> = [
  {
    value: "official_docs",
    label: "Official Docs",
    hint: "Vendor documentation establishing claimed capabilities.",
  },
  {
    value: "pricing",
    label: "Pricing Page",
    hint: "Packaging tiers, limits, or seat/usage pricing structure.",
  },
  {
    value: "changelog",
    label: "Changelog",
    hint: "Release notes and feature launch history.",
  },
  {
    value: "github",
    label: "GitHub",
    hint: "Public issues, discussions, or release notes.",
  },
  {
    value: "hn",
    label: "Hacker News",
    hint: "Anecdotal developer discussions (qualitative context only).",
  },
] as const;

export interface CsvPreviewResponse {
  filename: string;
  file_size_bytes: number;
  suggested_dataset_type: CsvDatasetType;
  headers: string[];
  suggested_mapping: Record<string, string | null>;
  required_fields?: string[];
  optional_fields?: string[];
  sample_rows: Array<Record<string, string | null>>;
  total_rows: number;
  warnings: DatasetWarning[];
  date_range_start?: string | null;
  date_range_end?: string | null;
}

export interface SourceRowItem {
  row_id?: string;
  row_index: number;
  external_row_id: string | null;
  validation_status: RowValidationStatus;
  validation_issues: RowValidationIssue[];
  segment: string | null;
  occurred_at: string | null;
  normalized_data: Record<string, unknown>;
  raw_data?: Record<string, unknown>;
}

export interface SourcePassageItem {
  passage_id: string;
  locator: string;
  heading: string | null;
  excerpt: string;
  position?: number;
  char_count?: number;
}

export interface SourceSummaryItem {
  source_id: string;
  decision_id: string;
  source_kind: SourceKind;
  source_type: SourceType;
  name: string;
  is_synthetic: boolean;
  fetch_status: SourceFetchStatus;
  error_code?: string | null;
  error_message?: string | null;
  original_filename?: string | null;
  file_size_bytes?: number | null;
  row_count: number;
  passage_count: number;
  valid_row_count?: number;
  warning_row_count?: number;
  invalid_row_count?: number;
  date_range_start?: string | null;
  date_range_end?: string | null;
  segments?: Record<string, number>;
  warnings?: DatasetWarning[];
  submitted_url?: string | null;
  canonical_url?: string | null;
  http_status?: number | null;
  content_type?: string | null;
  content_length_bytes?: number | null;
  page_title?: string | null;
  redirect_chain?: string[];
  published_at?: string | null;
  captured_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface SourceDetailResponse extends SourceSummaryItem {
  headers?: string[];
  column_mapping?: Record<string, string | null> | null;
  metadata?: Record<string, unknown>;
  rows?: SourceRowItem[];
  rows_total?: number;
  rows_limit?: number;
  rows_offset?: number;
  passages?: SourcePassageItem[];
  untrusted_content_notice?: string | null;
}

export interface SourceListResponse {
  decision_id?: string;
  items: SourceSummaryItem[];
  csv_count: number;
  url_count?: number;
  fetched_url_count: number;
  failed_url_count: number;
  total_rows: number;
  total_passages?: number;
}

export interface IngestCsvParams {
  file: File;
  dataset_type: CsvDatasetType;
  column_mapping?: Record<string, string | null>;
  dataset_name?: string;
  is_synthetic?: boolean;
}

export interface IngestUrlPayload {
  url: string;
  source_type: PublicSourceType;
  name?: string;
}

export interface SyntheticDemoPayload {
  dataset_types?: CsvDatasetType[];
}

export function getCsvDatasetConfig(
  datasetType: CsvDatasetType,
): CsvDatasetOption {
  return (
    CSV_DATASET_OPTIONS.find((item) => item.value === datasetType) ??
    CSV_DATASET_OPTIONS[0]
  );
}

export function formatSourceTypeLabel(type: string): string {
  const csvMatch = CSV_DATASET_OPTIONS.find((item) => item.value === type);
  if (csvMatch) return csvMatch.label;

  const urlMatch = PUBLIC_SOURCE_OPTIONS.find((item) => item.value === type);
  if (urlMatch) return urlMatch.label;

  return type
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatFetchStatusLabel(
  status: SourceFetchStatus | string,
): string {
  switch (status) {
    case "ingested":
      return "Ingested";
    case "fetched":
      return "Fetched";
    case "partial":
      return "Partial";
    case "failed":
      return "Failed";
    default:
      return status.charAt(0).toUpperCase() + status.slice(1);
  }
}

export function formatByteSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) {
    return "Unknown size";
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
