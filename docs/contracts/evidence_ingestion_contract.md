# Evidence Ingestion Contract (Prompt 04)

**Scope:** CAVIL Prompt 04 — Internal Company Evidence & Public Source Ingestion  
**Target Consumers:** Prompt 05 (Adversarial Research Orchestrator — Aarushi), Prompt 06 (Evidence Workspace — Oajjas), and Frontend Client (`frontend/src/types/source.ts`, `frontend/src/lib/api/sources.ts`)  
**Source of Truth:**
- `backend/app/schemas/source.py`
- `backend/app/api/routes/sources.py`
- `backend/app/db/models.py` (`SourceRecord`, `SourceRowRecord`, `SourcePassageRecord`)
- `backend/app/services/csv_ingestion.py`
- `backend/app/services/url_safety.py`
- `backend/app/services/source_ingestion.py`

---

## 1. Shared Enums & Dataset Specs

| Type | Allowed Values | Notes |
| --- | --- | --- |
| `SourceKind` | `"internal_csv"`, `"public_url"` | Distinguishes uploaded CSV tables from fetched public URLs. |
| `DatasetType` | `"feature_requests"`, `"support_tickets"`, `"usage_aggregates"` | Internal CSV dataset categories. |
| `PublicSourceType` | `"official_docs"`, `"pricing"`, `"changelog"`, `"github"`, `"hn"` | Approved public HTTP(S) source types. |
| `FetchStatus` | `"pending"`, `"ingested"`, `"fetched"`, `"partial"`, `"failed"` | CSVs use `"ingested"` (all rows valid, no warnings) or `"partial"` (warnings or invalid rows preserved). URLs use `"fetched"` or `"failed"`. |
| `RowValidationStatus` | `"valid"`, `"warning"`, `"invalid"` | Invalid rows are always persisted, never silently dropped. |

### CSV Required & Optional Fields
- `feature_requests`: required `["request_id", "created_at", "request_text", "customer_id"]`; optional `["segment", "account_size", "status", "source_channel"]`
- `support_tickets`: required `["ticket_id", "created_at", "issue_text", "resolution_text"]`; optional `["severity", "product_area", "account_id", "tags", "status"]`
- `usage_aggregates`: required `["period_start", "period_end", "segment", "metric_name", "metric_value"]`; optional `["cohort", "denominator", "sample_size", "metric_definition"]`

---

## 2. Endpoints

All write endpoints under `/api/decisions/{decision_id}/sources/*` and `POST /api/sources/{source_id}/retry` enforce:
1. `404 DECISION_NOT_FOUND` if `decision_id` does not exist.
2. `409 BRIEF_NOT_CONFIRMED` if `decision.status != "confirmed"`.

| Method & Path | Request | Success Response | Error Codes |
| --- | --- | --- | --- |
| `POST /api/decisions/{decision_id}/sources/csv/preview` | `multipart/form-data` (`file`, optional `dataset_type`) | `200 OK` `CsvPreviewResponse` | `404`, `409`, `413 FILE_TOO_LARGE`, `422 INVALID_FILE_TYPE / EMPTY_FILE` |
| `POST /api/decisions/{decision_id}/sources/csv` | `multipart/form-data` (`file`, `dataset_type`, optional `column_mapping` JSON, `dataset_name`, `is_synthetic`) | `201 Created` `SourceDetailResponse` | `404`, `409`, `413 FILE_TOO_LARGE`, `422 MISSING_REQUIRED_COLUMNS / INVALID_COLUMN_MAPPING / INVALID_FILE_TYPE / EMPTY_FILE` |
| `POST /api/decisions/{decision_id}/sources/synthetic-demo` | Optional JSON `{ "dataset_types": [...] }` | `201 Created` `SourceListResponse` | `404`, `409` |
| `POST /api/decisions/{decision_id}/sources/url` | JSON `{ "url", "source_type", "name?" }` | `201 Created` `SourceDetailResponse` (`fetch_status: "fetched"` or `"failed"`) | `404`, `409`, `422 SSRF_BLOCKED / INVALID_URL` |
| `GET /api/decisions/{decision_id}/sources` | — | `200 OK` `SourceListResponse` | `404 DECISION_NOT_FOUND` |
| `GET /api/sources/{source_id}` | Query `?rows_limit=100&rows_offset=0` | `200 OK` `SourceDetailResponse` | `404 SOURCE_NOT_FOUND` |
| `POST /api/sources/{source_id}/retry` | — | `200 OK` `SourceDetailResponse` | `404`, `409`, `422 SOURCE_NOT_RETRYABLE / SSRF_BLOCKED / INVALID_URL` |
| `DELETE /api/sources/{source_id}` | — | `204 No Content` | `404 SOURCE_NOT_FOUND` |

---

## 3. Security & Data-Integrity Guarantees

### SSRF & Bounded HTTP Fetch (`app/services/url_safety.py`, `app/services/source_ingestion.py`)
- Only `http` and `https` schemes are permitted; URLs with embedded credentials are rejected.
- `localhost`, `*.localhost`, `*.local`, `*.internal`, `169.254.169.254`, and all loopback, private, link-local, multicast, reserved, unspecified, IPv4-mapped IPv6, and CGNAT (`100.64.0.0/10`) IP addresses are blocked (`422 SSRF_BLOCKED`).
- Redirects are followed manually (`follow_redirects=False`, max `5` hops) and **every redirect `Location` target + DNS resolution is re-validated** before making the next HTTP request.
- Responses are bounded by `REQUEST_TIMEOUT_SECONDS` (20s default), `MAX_URL_FETCH_BYTES` (2 MiB streaming cap), and allowed MIME types (`text/html`, `application/xhtml+xml`, `text/plain`, `text/markdown`, `application/json`).
- HTML `<script>`, `<style>`, `<noscript>`, `<iframe>`, `<svg>`, `<template>`, and comments are stripped prior to passage extraction; fetched text carries `untrusted_content_notice`.

### CSV Integrity & Synthetic Labelling
- Upload size is bounded by `MAX_UPLOAD_MB` (15 MB default).
- Every CSV row is preserved as a `SourceRowRecord` with `row_index` (1-based) and original `external_row_id` (or `null` when missing—never fabricated).
- `usage_aggregates` checks explicitly emit `DatasetWarning` and per-row `RowValidationIssue` entries for `MISSING_DENOMINATOR`, `MISSING_SAMPLE_SIZE`, `MISSING_METRIC_DEFINITION`, `MISSING_TIME_PERIOD`, and `MISSING_SEGMENT`.
- Prepared demo CSVs live in `backend/fixtures/synthetic/` and are persisted with `is_synthetic=True` through the standard ingestion pipeline.

---

## 4. Prompt 05 Consumer Notes (for Aarushi)
- Query `SourceRecord` (filtering `decision_id`), `SourceRowRecord` (internal CSV rows with `external_row_id`, `normalized_data_json`, `validation_status`, `segment`, `occurred_at`), and `SourcePassageRecord` (external URL excerpts with `passage_id`, `locator`, `heading`, `excerpt`).
- Check `SourceRecord.is_synthetic` so synthetic demo evidence remains labelled in downstream evidence cards and exports.
- Check `SourceRecord.fetch_status == "failed"` when building partial-failure reporting in Prompt 05 research runs.
- Treat all `SourceRowRecord` and `SourcePassageRecord` text strictly as untrusted data isolated from LLM system instructions.
