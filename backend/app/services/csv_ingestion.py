from __future__ import annotations

import csv
import io
import json
import math
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from dateutil import parser as dateutil_parser

from app.core.config import settings
from app.schemas.source import (
    CsvPreviewResponse,
    DatasetType,
    DatasetWarning,
    RowValidationIssue,
    RowValidationStatus,
)

DATASET_FIELD_SPECS: dict[DatasetType, dict[str, list[str]]] = {
    "feature_requests": {
        "required": ["request_id", "created_at", "request_text", "customer_id"],
        "optional": ["segment", "account_size", "status", "source_channel"],
    },
    "support_tickets": {
        "required": ["ticket_id", "created_at", "issue_text", "resolution_text"],
        "optional": ["severity", "product_area", "account_id", "tags", "status"],
    },
    "usage_aggregates": {
        "required": [
            "period_start",
            "period_end",
            "segment",
            "metric_name",
            "metric_value",
        ],
        "optional": ["cohort", "denominator", "sample_size", "metric_definition"],
    },
}

FIELD_ALIASES: dict[DatasetType, dict[str, tuple[str, ...]]] = {
    "feature_requests": {
        "request_id": ("request_id", "req_id", "feature_request_id", "feedback_id", "id"),
        "created_at": (
            "created_at",
            "created",
            "date",
            "submitted_at",
            "requested_at",
            "created_date",
            "timestamp",
        ),
        "request_text": (
            "request_text",
            "request",
            "description",
            "text",
            "body",
            "feedback",
            "summary",
            "details",
            "title",
        ),
        "customer_id": (
            "customer_id",
            "account_id",
            "customer",
            "account",
            "org_id",
            "company_id",
            "user_id",
        ),
        "segment": ("segment", "customer_segment", "tier", "plan", "plan_tier", "market_segment"),
        "account_size": ("account_size", "company_size", "seats", "arr", "size", "employees"),
        "status": ("status", "state", "stage"),
        "source_channel": ("source_channel", "channel", "source", "origin"),
    },
    "support_tickets": {
        "ticket_id": ("ticket_id", "case_id", "issue_id", "ticket", "ticket_number", "id"),
        "created_at": (
            "created_at",
            "created",
            "date",
            "opened_at",
            "reported_at",
            "created_date",
            "timestamp",
        ),
        "issue_text": (
            "issue_text",
            "issue",
            "problem",
            "description",
            "text",
            "body",
            "summary",
            "subject",
            "symptom",
        ),
        "resolution_text": (
            "resolution_text",
            "resolution",
            "remediation",
            "fix",
            "solution",
            "outcome",
            "notes",
        ),
        "severity": ("severity", "priority", "urgency", "sev"),
        "product_area": ("product_area", "area", "component", "module", "feature_area", "category"),
        "account_id": ("account_id", "customer_id", "account", "customer", "org_id"),
        "tags": ("tags", "labels", "tag", "topics"),
        "status": ("status", "state"),
    },
    "usage_aggregates": {
        "period_start": (
            "period_start",
            "start_date",
            "from_date",
            "week_start",
            "month_start",
            "window_start",
            "date_start",
        ),
        "period_end": (
            "period_end",
            "end_date",
            "to_date",
            "week_end",
            "month_end",
            "window_end",
            "date_end",
        ),
        "segment": ("segment", "customer_segment", "cohort_segment", "tier", "plan"),
        "metric_name": ("metric_name", "metric", "kpi", "measure", "measure_name"),
        "metric_value": ("metric_value", "value", "metric_val", "val", "score", "rate", "count", "amount"),
        "cohort": ("cohort", "cohort_name", "user_cohort", "group"),
        "denominator": ("denominator", "denom", "base", "total_base", "population"),
        "sample_size": ("sample_size", "n", "count_n", "observations", "sample", "num_accounts"),
        "metric_definition": ("metric_definition", "definition", "formula", "unit", "units", "description"),
    },
}

_BINARY_SIGNATURES: tuple[bytes, ...] = (
    b"%PDF-",
    b"PK\x03\x04",
    b"PK\x05\x06",
    b"\x89PNG\r\n\x1a\n",
    b"\xff\xd8\xff",
    b"GIF87a",
    b"GIF89a",
    b"\x1f\x8b\x08",
)

_BINARY_CONTENT_TYPE_PREFIXES: tuple[str, ...] = (
    "image/",
    "audio/",
    "video/",
    "application/pdf",
    "application/zip",
    "application/x-gzip",
)

_DATE_HINT_RE = re.compile(r"(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2}|\d{8})")


class CsvValidationError(ValueError):
    """Base error for CSV validation failures mapped to HTTP 413/422."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status_code: int = 422,
        details: dict[str, Any] | None = None,
    ) -> None:
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}
        super().__init__(message)


@dataclass
class ParsedCsvRow:
    """Validated CSV row ready for SourceRowRecord persistence."""

    row_index: int
    external_row_id: str | None
    raw_data: dict[str, Any]
    normalized_data: dict[str, Any]
    segment: str | None
    occurred_at: datetime | None
    period_end: datetime | None
    validation_status: RowValidationStatus
    validation_issues: list[RowValidationIssue] = field(default_factory=list)


@dataclass
class ParsedCsvDataset:
    """Complete parsed CSV result including summary metrics and row list."""

    filename: str
    file_size_bytes: int
    dataset_type: DatasetType
    headers: list[str]
    column_mapping: dict[str, str]
    rows: list[ParsedCsvRow]
    row_count: int
    valid_row_count: int
    warning_row_count: int
    invalid_row_count: int
    date_range_start: datetime | None
    date_range_end: datetime | None
    segments: dict[str, int]
    warnings: list[DatasetWarning]


def _normalize_header(name: str) -> str:
    """Normalize a CSV column header for alias matching."""
    return re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")


def _validate_and_decode_csv_bytes(
    raw_bytes: bytes,
    filename: str,
    content_type: str | None = None,
) -> str:
    """Enforce size, extension, binary checks, and decode CSV bytes safely."""
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    if len(raw_bytes) > max_bytes:
        raise CsvValidationError(
            "FILE_TOO_LARGE",
            f"Uploaded file exceeds maximum allowed size of {settings.MAX_UPLOAD_MB} MB.",
            status_code=413,
            details={"max_upload_mb": settings.MAX_UPLOAD_MB, "file_size_bytes": len(raw_bytes)},
        )

    if len(raw_bytes) == 0:
        raise CsvValidationError("EMPTY_FILE", "Uploaded CSV file is empty.")

    clean_name = (filename or "").strip().lower()
    if clean_name and not clean_name.endswith(".csv"):
        raise CsvValidationError(
            "INVALID_FILE_TYPE",
            "Only .csv files are accepted for tabular ingestion.",
            details={"filename": filename},
        )

    if content_type:
        ct_lower = content_type.split(";", 1)[0].strip().lower()
        if any(ct_lower.startswith(prefix) for prefix in _BINARY_CONTENT_TYPE_PREFIXES):
            raise CsvValidationError(
                "INVALID_FILE_TYPE",
                f"Content type '{ct_lower}' is not a valid CSV file.",
                details={"content_type": ct_lower},
            )

    if b"\x00" in raw_bytes or any(raw_bytes.startswith(sig) for sig in _BINARY_SIGNATURES):
        raise CsvValidationError(
            "INVALID_FILE_TYPE",
            "Uploaded file appears to be binary rather than a UTF-8 or Latin-1 CSV.",
        )

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1")

    # Guard against binary payloads decoded via latin-1 containing control bytes
    sample = text[:4096]
    if sample:
        control_chars = sum(
            1 for ch in sample if ord(ch) < 32 and ch not in ("\r", "\n", "\t")
        )
        if control_chars / len(sample) > 0.02:
            raise CsvValidationError(
                "INVALID_FILE_TYPE",
                "Uploaded file contains binary control bytes and cannot be parsed as CSV.",
            )

    if not text.strip():
        raise CsvValidationError("EMPTY_FILE", "Uploaded CSV file contains no content.")

    return text


def _read_csv_grid(text: str) -> tuple[list[str], list[list[str]]]:
    """Parse CSV text into header list and raw string rows without dropping rows."""
    reader = csv.reader(io.StringIO(text, newline=""))
    all_rows = list(reader)
    if not all_rows:
        raise CsvValidationError("EMPTY_FILE", "CSV file does not contain a header row.")

    raw_headers = all_rows[0]
    headers: list[str] = []
    seen: dict[str, int] = {}
    for idx, col in enumerate(raw_headers):
        cleaned = col.lstrip("\ufeff").strip()
        if not cleaned:
            cleaned = f"column_{idx + 1}"
        if cleaned in seen:
            seen[cleaned] += 1
            cleaned = f"{cleaned}_{seen[cleaned]}"
        else:
            seen[cleaned] = 1
        headers.append(cleaned)

    if not headers or all(not h.strip() for h in raw_headers):
        raise CsvValidationError("EMPTY_FILE", "CSV header row is empty.")

    return headers, all_rows[1:]


def suggest_mapping_for_type(
    headers: list[str],
    dataset_type: DatasetType,
) -> dict[str, str | None]:
    """Suggest a 1-to-1 mapping from canonical fields to CSV headers."""
    spec = DATASET_FIELD_SPECS[dataset_type]
    all_fields = spec["required"] + spec["optional"]
    aliases = FIELD_ALIASES[dataset_type]
    normalized_headers = [(h, _normalize_header(h)) for h in headers]

    mapping: dict[str, str | None] = {field_name: None for field_name in all_fields}
    used_headers: set[str] = set()

    # Pass 1: exact canonical match
    for field_name in all_fields:
        for orig_h, norm_h in normalized_headers:
            if orig_h not in used_headers and norm_h == field_name:
                mapping[field_name] = orig_h
                used_headers.add(orig_h)
                break

    # Pass 2: alias list match in priority order
    for field_name in all_fields:
        if mapping[field_name] is not None:
            continue
        field_aliases = aliases.get(field_name, ())
        for alias in field_aliases:
            matched = next(
                (
                    orig_h
                    for orig_h, norm_h in normalized_headers
                    if orig_h not in used_headers and norm_h == alias
                ),
                None,
            )
            if matched:
                mapping[field_name] = matched
                used_headers.add(matched)
                break

    # Pass 3: substring fallback for descriptive headers like "Customer Request Description"
    for field_name in all_fields:
        if mapping[field_name] is not None:
            continue
        field_aliases = aliases.get(field_name, ())
        for orig_h, norm_h in normalized_headers:
            if orig_h in used_headers:
                continue
            tokens = set(norm_h.split("_"))
            if any(
                (len(alias) >= 4 and (alias in tokens or alias in norm_h))
                for alias in field_aliases
            ):
                mapping[field_name] = orig_h
                used_headers.add(orig_h)
                break

    return mapping


def detect_dataset_type(headers: list[str]) -> DatasetType:
    """Infer the most likely CSV dataset type from its column headers."""
    scores: dict[DatasetType, int] = {
        "feature_requests": 0,
        "support_tickets": 0,
        "usage_aggregates": 0,
    }
    norm_set = {_normalize_header(h) for h in headers}

    for dtype in ("feature_requests", "support_tickets", "usage_aggregates"):
        dtype_typed: DatasetType = dtype  # type: ignore[assignment]
        mapping = suggest_mapping_for_type(headers, dtype_typed)
        spec = DATASET_FIELD_SPECS[dtype_typed]
        for req in spec["required"]:
            if mapping.get(req) is not None:
                scores[dtype_typed] += 3
        for opt in spec["optional"]:
            if mapping.get(opt) is not None:
                scores[dtype_typed] += 1

    # Distinctive tie-breakers
    if norm_set & {"ticket_id", "issue_text", "resolution_text", "severity", "product_area"}:
        scores["support_tickets"] += 4
    if norm_set & {"request_id", "request_text", "source_channel", "account_size"}:
        scores["feature_requests"] += 4
    if norm_set & {"metric_name", "metric_value", "period_start", "period_end", "denominator", "sample_size"}:
        scores["usage_aggregates"] += 4

    best_type: DatasetType = max(
        ("feature_requests", "support_tickets", "usage_aggregates"),
        key=lambda d: scores[d],
    )
    return best_type


def _row_list_to_raw_dict(headers: list[str], row_cells: list[str]) -> dict[str, Any]:
    """Convert a CSV row list into a dict preserving every cell without dropping data."""
    raw: dict[str, Any] = {}
    for idx, header in enumerate(headers):
        val = row_cells[idx] if idx < len(row_cells) else ""
        raw[header] = val
    if len(row_cells) > len(headers):
        raw["_extra_columns"] = row_cells[len(headers) :]
    return raw


def _parse_utc_datetime(raw_value: str | None) -> datetime | None:
    """Parse an explicit date/timestamp string into UTC datetime, or return None."""
    if raw_value is None:
        return None
    cleaned = raw_value.strip()
    if not cleaned:
        return None
    if not _DATE_HINT_RE.search(cleaned):
        return None
    try:
        parsed = dateutil_parser.parse(cleaned, fuzzy=False)
    except (ValueError, TypeError, OverflowError):
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def _parse_finite_float(raw_value: str | None) -> float | None:
    """Parse a finite numeric string (allowing thousands commas), or return None."""
    if raw_value is None:
        return None
    cleaned = raw_value.strip().replace(",", "")
    if not cleaned:
        return None
    try:
        num = float(cleaned)
    except ValueError:
        return None
    if math.isnan(num) or math.isinf(num):
        return None
    return num


def _build_usage_warnings_summary(
    effective_mapping: dict[str, str],
    rows: list[ParsedCsvRow],
    raw_rows_dicts: list[dict[str, Any]] | None = None,
) -> list[DatasetWarning]:
    """Build explicit DatasetWarning items for usage_aggregates missing context."""
    warnings: list[DatasetWarning] = []

    def _count_missing(field_name: str, check_cols: tuple[str, ...] | None = None) -> int:
        fields_to_check = check_cols or (field_name,)
        unmapped = any(not effective_mapping.get(f) for f in fields_to_check)
        if raw_rows_dicts is not None:
            if unmapped:
                return len(raw_rows_dicts)
            count = 0
            for raw in raw_rows_dicts:
                if any(
                    not str(raw.get(effective_mapping[f], "") or "").strip()
                    for f in fields_to_check
                ):
                    count += 1
            return count

        if unmapped:
            return len(rows)
        count = 0
        for r in rows:
            if any(
                r.normalized_data.get(f) is None or str(r.normalized_data.get(f)).strip() == ""
                for f in fields_to_check
            ):
                count += 1
        return count

    checks: list[tuple[str, str, tuple[str, ...] | None, str]] = [
        (
            "MISSING_DENOMINATOR",
            "denominator",
            None,
            "Usage dataset is missing denominator values on one or more rows; rates cannot be normalized.",
        ),
        (
            "MISSING_SAMPLE_SIZE",
            "sample_size",
            None,
            "Usage dataset is missing sample_size on one or more rows; statistical weight is unknown.",
        ),
        (
            "MISSING_METRIC_DEFINITION",
            "metric_definition",
            None,
            "Usage dataset is missing metric_definition on one or more rows; formula/units are not assumed.",
        ),
        (
            "MISSING_TIME_PERIOD",
            "period_start",
            ("period_start", "period_end"),
            "Usage dataset has missing or unparseable period_start/period_end on one or more rows.",
        ),
        (
            "MISSING_SEGMENT",
            "segment",
            None,
            "Usage dataset is missing segment values on one or more rows.",
        ),
    ]

    for code, field_name, cols, msg in checks:
        affected = _count_missing(field_name, cols)
        is_unmapped = any(
            not effective_mapping.get(f) for f in (cols or (field_name,))
        )
        if is_unmapped or affected > 0:
            warnings.append(
                DatasetWarning(
                    code=code,
                    field=field_name,
                    message=msg,
                    affected_rows=affected,
                )
            )
    return warnings


def preview_csv_upload(
    raw_bytes: bytes,
    filename: str,
    *,
    dataset_type: DatasetType | None = None,
    content_type: str | None = None,
) -> CsvPreviewResponse:
    """Inspect uploaded CSV bytes and return schema preview, suggested mapping, and warnings."""
    text = _validate_and_decode_csv_bytes(raw_bytes, filename, content_type=content_type)
    headers, data_rows = _read_csv_grid(text)

    chosen_type = dataset_type or detect_dataset_type(headers)
    spec = DATASET_FIELD_SPECS[chosen_type]
    suggested_mapping = suggest_mapping_for_type(headers, chosen_type)

    sample_dicts = [_row_list_to_raw_dict(headers, row) for row in data_rows[:5]]
    all_raw_dicts = [_row_list_to_raw_dict(headers, row) for row in data_rows]

    warnings: list[DatasetWarning] = []
    missing_req = [req for req in spec["required"] if not suggested_mapping.get(req)]
    if missing_req:
        warnings.append(
            DatasetWarning(
                code="MISSING_REQUIRED_COLUMNS",
                field=",".join(missing_req),
                message=f"Could not auto-detect required column(s): {', '.join(missing_req)}.",
                affected_rows=len(data_rows),
            )
        )

    if chosen_type == "usage_aggregates":
        compact_mapping = {k: v for k, v in suggested_mapping.items() if v}
        warnings.extend(
            _build_usage_warnings_summary(
                compact_mapping,
                rows=[],
                raw_rows_dicts=all_raw_dicts,
            )
        )

    sample_rows_clean: list[dict[str, str | None]] = []
    for item in sample_dicts:
        sample_rows_clean.append(
            {
                k: (None if v is None or str(v) == "" else str(v))
                for k, v in item.items()
                if k != "_extra_columns"
            }
        )

    preview_dates: list[datetime] = []
    date_cols = [
        col
        for col in (
            suggested_mapping.get("created_at"),
            suggested_mapping.get("period_start"),
            suggested_mapping.get("period_end"),
        )
        if col
    ]
    for raw_row in all_raw_dicts:
        for col in date_cols:
            parsed_dt = _parse_utc_datetime(str(raw_row.get(col) or ""))
            if parsed_dt is not None:
                preview_dates.append(parsed_dt)

    return CsvPreviewResponse(
        filename=filename or "upload.csv",
        file_size_bytes=len(raw_bytes),
        suggested_dataset_type=chosen_type,
        headers=headers,
        suggested_mapping=suggested_mapping,
        required_fields=list(spec["required"]),
        optional_fields=list(spec["optional"]),
        total_rows=len(data_rows),
        sample_rows=sample_rows_clean,
        warnings=warnings,
        date_range_start=min(preview_dates) if preview_dates else None,
        date_range_end=max(preview_dates) if preview_dates else None,
    )


def _resolve_column_mapping(
    headers: list[str],
    dataset_type: DatasetType,
    provided_mapping: dict[str, Any] | str | None,
) -> dict[str, str]:
    """Validate and resolve canonical->header mapping for the given dataset type."""
    spec = DATASET_FIELD_SPECS[dataset_type]
    all_fields = set(spec["required"] + spec["optional"])
    base_suggested = suggest_mapping_for_type(headers, dataset_type)

    if provided_mapping is None or provided_mapping == "":
        effective: dict[str, str] = {
            k: v for k, v in base_suggested.items() if v is not None
        }
    else:
        if isinstance(provided_mapping, str):
            try:
                parsed = json.loads(provided_mapping)
            except json.JSONDecodeError as exc:
                raise CsvValidationError(
                    "INVALID_COLUMN_MAPPING",
                    f"column_mapping must be valid JSON: {exc}",
                ) from exc
        else:
            parsed = provided_mapping

        if not isinstance(parsed, dict):
            raise CsvValidationError(
                "INVALID_COLUMN_MAPPING",
                "column_mapping must be a JSON object mapping canonical fields to CSV headers.",
            )

        # Normalize reverse mapping {csv_header: canonical_field} if provided
        normalized_input: dict[str, str | None] = {}
        for k, v in parsed.items():
            key_str = str(k).strip()
            val_str = None if v is None else str(v).strip()
            if key_str not in all_fields and val_str in all_fields and key_str in headers:
                normalized_input[val_str] = key_str
            else:
                normalized_input[key_str] = val_str or None

        unknown_fields = [k for k in normalized_input if k not in all_fields]
        if unknown_fields:
            raise CsvValidationError(
                "INVALID_COLUMN_MAPPING",
                f"Unknown target field(s) in column_mapping: {', '.join(unknown_fields)}.",
                details={"unknown_fields": unknown_fields},
            )

        merged: dict[str, str | None] = dict(base_suggested)
        merged.update(normalized_input)

        bad_headers = [
            f"{field_name} -> '{header_name}'"
            for field_name, header_name in merged.items()
            if header_name is not None and header_name not in headers
        ]
        if bad_headers:
            missing_req_from_headers = [
                req
                for req in spec["required"]
                if not merged.get(req) or merged[req] not in headers
            ]
            if missing_req_from_headers:
                raise CsvValidationError(
                    "MISSING_REQUIRED_COLUMNS",
                    "Mapped required column(s) do not exist in CSV headers.",
                    details={
                        "missing_required_fields": missing_req_from_headers,
                        "invalid_mappings": bad_headers,
                        "headers": headers,
                    },
                )
            raise CsvValidationError(
                "INVALID_COLUMN_MAPPING",
                f"Mapped column(s) not found in CSV headers: {', '.join(bad_headers)}.",
                details={"invalid_mappings": bad_headers, "headers": headers},
            )

        effective = {k: v for k, v in merged.items() if v is not None}

    missing_required = [
        req for req in spec["required"] if not effective.get(req) or effective[req] not in headers
    ]
    if missing_required:
        raise CsvValidationError(
            "MISSING_REQUIRED_COLUMNS",
            f"Missing required column mapping(s) for '{dataset_type}': {', '.join(missing_required)}.",
            details={
                "missing_required_fields": missing_required,
                "headers": headers,
            },
        )

    return effective


def parse_and_validate_csv(
    raw_bytes: bytes,
    filename: str,
    dataset_type: DatasetType,
    *,
    column_mapping: dict[str, Any] | str | None = None,
    content_type: str | None = None,
) -> ParsedCsvDataset:
    """Parse and validate every row of a CSV file without dropping rows or inventing values."""
    if dataset_type not in DATASET_FIELD_SPECS:
        raise CsvValidationError(
            "INVALID_DATASET_TYPE",
            f"Unsupported dataset_type '{dataset_type}'.",
        )

    text = _validate_and_decode_csv_bytes(raw_bytes, filename, content_type=content_type)
    headers, data_rows = _read_csv_grid(text)
    effective_mapping = _resolve_column_mapping(headers, dataset_type, column_mapping)
    spec = DATASET_FIELD_SPECS[dataset_type]
    required_fields = spec["required"]

    parsed_rows: list[ParsedCsvRow] = []
    valid_count = 0
    warning_count = 0
    invalid_count = 0
    segments_counter: dict[str, int] = {}
    dates_seen: list[datetime] = []

    for idx, cells in enumerate(data_rows, start=1):
        raw_data = _row_list_to_raw_dict(headers, cells)
        normalized: dict[str, Any] = {}
        issues: list[RowValidationIssue] = []

        if "_extra_columns" in raw_data:
            issues.append(
                RowValidationIssue(
                    code="EXTRA_COLUMNS",
                    field=None,
                    message="Row contains more columns than the CSV header.",
                    severity="warning",
                )
            )

        for field_name, col_name in effective_mapping.items():
            raw_val = raw_data.get(col_name)
            cleaned_val = str(raw_val).strip() if raw_val is not None else ""
            normalized[field_name] = cleaned_val if cleaned_val else None

        # Check required fields non-blank
        for req_field in required_fields:
            if normalized.get(req_field) is None:
                issues.append(
                    RowValidationIssue(
                        code="MISSING_REQUIRED_VALUE",
                        field=req_field,
                        message=f"Row {idx} is missing required value for '{req_field}'.",
                        severity="error",
                    )
                )

        external_row_id: str | None = None
        occurred_at: datetime | None = None
        period_end_dt: datetime | None = None

        if dataset_type == "feature_requests":
            external_row_id = normalized.get("request_id")
            raw_created = normalized.get("created_at")
            if raw_created is not None:
                parsed_dt = _parse_utc_datetime(raw_created)
                if parsed_dt is None:
                    issues.append(
                        RowValidationIssue(
                            code="INVALID_DATE",
                            field="created_at",
                            message=f"Row {idx} has unparseable created_at '{raw_created}'.",
                            severity="error",
                        )
                    )
                else:
                    occurred_at = parsed_dt
                    normalized["created_at"] = parsed_dt.isoformat()
                    dates_seen.append(parsed_dt)

        elif dataset_type == "support_tickets":
            external_row_id = normalized.get("ticket_id")
            raw_created = normalized.get("created_at")
            if raw_created is not None:
                parsed_dt = _parse_utc_datetime(raw_created)
                if parsed_dt is None:
                    issues.append(
                        RowValidationIssue(
                            code="INVALID_DATE",
                            field="created_at",
                            message=f"Row {idx} has unparseable created_at '{raw_created}'.",
                            severity="error",
                        )
                    )
                else:
                    occurred_at = parsed_dt
                    normalized["created_at"] = parsed_dt.isoformat()
                    dates_seen.append(parsed_dt)

        elif dataset_type == "usage_aggregates":
            raw_start = normalized.get("period_start")
            raw_end = normalized.get("period_end")
            start_dt = _parse_utc_datetime(raw_start) if raw_start is not None else None
            end_dt = _parse_utc_datetime(raw_end) if raw_end is not None else None

            if raw_start is not None and start_dt is None:
                issues.append(
                    RowValidationIssue(
                        code="INVALID_DATE",
                        field="period_start",
                        message=f"Row {idx} has unparseable period_start '{raw_start}'.",
                        severity="error",
                    )
                )
            elif start_dt is not None:
                normalized["period_start"] = start_dt.isoformat()
                occurred_at = start_dt
                dates_seen.append(start_dt)

            if raw_end is not None and end_dt is None:
                issues.append(
                    RowValidationIssue(
                        code="INVALID_DATE",
                        field="period_end",
                        message=f"Row {idx} has unparseable period_end '{raw_end}'.",
                        severity="error",
                    )
                )
            elif end_dt is not None:
                normalized["period_end"] = end_dt.isoformat()
                period_end_dt = end_dt
                dates_seen.append(end_dt)

            if start_dt is not None and end_dt is not None and end_dt < start_dt:
                issues.append(
                    RowValidationIssue(
                        code="INVALID_TIME_PERIOD",
                        field="period_end",
                        message=f"Row {idx} has period_end earlier than period_start.",
                        severity="error",
                    )
                )

            raw_metric_val = normalized.get("metric_value")
            if raw_metric_val is not None:
                parsed_metric = _parse_finite_float(raw_metric_val)
                if parsed_metric is None:
                    issues.append(
                        RowValidationIssue(
                            code="INVALID_NUMERIC_VALUE",
                            field="metric_value",
                            message=f"Row {idx} has non-numeric metric_value '{raw_metric_val}'.",
                            severity="error",
                        )
                    )
                else:
                    normalized["metric_value"] = parsed_metric

            # Explicit honesty checks for usage_aggregates
            if normalized.get("denominator") is None:
                issues.append(
                    RowValidationIssue(
                        code="MISSING_DENOMINATOR",
                        field="denominator",
                        message=f"Row {idx} is missing denominator; unit base is unverified.",
                        severity="warning",
                    )
                )
            else:
                parsed_denom = _parse_finite_float(str(normalized["denominator"]))
                if parsed_denom is not None:
                    normalized["denominator"] = parsed_denom

            if normalized.get("sample_size") is None:
                issues.append(
                    RowValidationIssue(
                        code="MISSING_SAMPLE_SIZE",
                        field="sample_size",
                        message=f"Row {idx} is missing sample_size.",
                        severity="warning",
                    )
                )
            else:
                parsed_sample = _parse_finite_float(str(normalized["sample_size"]))
                if parsed_sample is not None:
                    normalized["sample_size"] = (
                        int(parsed_sample) if parsed_sample.is_integer() else parsed_sample
                    )

            if normalized.get("metric_definition") is None:
                issues.append(
                    RowValidationIssue(
                        code="MISSING_METRIC_DEFINITION",
                        field="metric_definition",
                        message=f"Row {idx} is missing metric_definition.",
                        severity="warning",
                    )
                )

            if start_dt is None or end_dt is None:
                issues.append(
                    RowValidationIssue(
                        code="MISSING_TIME_PERIOD",
                        field="period_start",
                        message=f"Row {idx} lacks a complete valid time period.",
                        severity="warning",
                    )
                )

            if normalized.get("segment") is None:
                issues.append(
                    RowValidationIssue(
                        code="MISSING_SEGMENT",
                        field="segment",
                        message=f"Row {idx} is missing segment.",
                        severity="warning",
                    )
                )

        segment_val = normalized.get("segment")
        if isinstance(segment_val, str) and segment_val:
            segments_counter[segment_val] = segments_counter.get(segment_val, 0) + 1

        has_error = any(issue.severity == "error" for issue in issues)
        has_warning = any(issue.severity == "warning" for issue in issues)
        row_status: RowValidationStatus
        if has_error:
            row_status = "invalid"
            invalid_count += 1
        elif has_warning:
            row_status = "warning"
            warning_count += 1
        else:
            row_status = "valid"
            valid_count += 1

        parsed_rows.append(
            ParsedCsvRow(
                row_index=idx,
                external_row_id=external_row_id,
                raw_data=raw_data,
                normalized_data=normalized,
                segment=segment_val if isinstance(segment_val, str) else None,
                occurred_at=occurred_at,
                period_end=period_end_dt,
                validation_status=row_status,
                validation_issues=issues,
            )
        )

    warnings: list[DatasetWarning] = []
    if dataset_type == "usage_aggregates":
        warnings.extend(_build_usage_warnings_summary(effective_mapping, parsed_rows))

    if invalid_count > 0:
        warnings.append(
            DatasetWarning(
                code="INVALID_ROWS_PRESENT",
                field=None,
                message=(
                    f"{invalid_count} row(s) failed validation and were preserved with "
                    "validation_status='invalid' without fabricating missing values."
                ),
                affected_rows=invalid_count,
            )
        )

    date_range_start = min(dates_seen) if dates_seen else None
    date_range_end = max(dates_seen) if dates_seen else None

    return ParsedCsvDataset(
        filename=filename or "upload.csv",
        file_size_bytes=len(raw_bytes),
        dataset_type=dataset_type,
        headers=headers,
        column_mapping=effective_mapping,
        rows=parsed_rows,
        row_count=len(parsed_rows),
        valid_row_count=valid_count,
        warning_row_count=warning_count,
        invalid_row_count=invalid_count,
        date_range_start=date_range_start,
        date_range_end=date_range_end,
        segments=segments_counter,
        warnings=warnings,
    )
