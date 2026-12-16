from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

DatasetType = Literal["feature_requests", "support_tickets", "usage_aggregates"]
PublicSourceType = Literal["official_docs", "pricing", "changelog", "github", "hn"]
SourceKind = Literal["internal_csv", "public_url"]
FetchStatus = Literal["pending", "ingested", "fetched", "partial", "failed"]
RowValidationStatus = Literal["valid", "warning", "invalid"]
IssueSeverity = Literal["warning", "error"]


class DatasetWarning(BaseModel):
    """Explicit warning surfaced when a CSV dataset is missing context or has issues."""

    code: str
    message: str
    field: str | None = None
    affected_rows: int = 0


class RowValidationIssue(BaseModel):
    """Per-row validation warning or error without dropping or fabricating values."""

    code: str
    field: str | None = None
    message: str
    severity: IssueSeverity


class CsvPreviewResponse(BaseModel):
    """Schema preview, suggested mapping, sample rows, and warnings for a CSV upload."""

    filename: str
    file_size_bytes: int
    suggested_dataset_type: DatasetType
    headers: list[str]
    suggested_mapping: dict[str, str | None]
    required_fields: list[str]
    optional_fields: list[str]
    total_rows: int
    sample_rows: list[dict[str, str | None]] = Field(default_factory=list)
    warnings: list[DatasetWarning] = Field(default_factory=list)
    date_range_start: datetime | None = None
    date_range_end: datetime | None = None


class SourceRowItem(BaseModel):
    """Persisted CSV row with raw values, normalized fields, and validation issues."""

    model_config = ConfigDict(from_attributes=True)

    row_id: str
    row_index: int
    external_row_id: str | None = None
    raw_data: dict[str, Any] = Field(default_factory=dict)
    normalized_data: dict[str, Any] = Field(default_factory=dict)
    segment: str | None = None
    occurred_at: datetime | None = None
    validation_status: RowValidationStatus
    validation_issues: list[RowValidationIssue] = Field(default_factory=list)


class SourcePassageItem(BaseModel):
    """Heading-anchored excerpt extracted from a fetched public URL source."""

    model_config = ConfigDict(from_attributes=True)

    passage_id: str
    position: int
    locator: str
    heading: str | None = None
    excerpt: str
    char_count: int


class SourceSummaryItem(BaseModel):
    """Summary metadata for an internal CSV or public URL source."""

    source_id: str
    decision_id: str
    source_kind: SourceKind
    source_type: str
    name: str
    is_synthetic: bool = False
    fetch_status: FetchStatus
    error_code: str | None = None
    error_message: str | None = None

    original_filename: str | None = None
    file_size_bytes: int | None = None
    row_count: int = 0
    valid_row_count: int = 0
    warning_row_count: int = 0
    invalid_row_count: int = 0
    date_range_start: datetime | None = None
    date_range_end: datetime | None = None
    segments: dict[str, int] = Field(default_factory=dict)
    warnings: list[DatasetWarning] = Field(default_factory=list)

    submitted_url: str | None = None
    canonical_url: str | None = None
    content_type: str | None = None
    content_length_bytes: int | None = None
    http_status: int | None = None
    page_title: str | None = None
    redirect_chain: list[str] = Field(default_factory=list)
    passage_count: int = 0
    published_at: datetime | None = None
    captured_at: datetime | None = None

    created_at: datetime
    updated_at: datetime


class SourceDetailResponse(SourceSummaryItem):
    """Detailed source view including mapped rows or extracted passages."""

    headers: list[str] = Field(default_factory=list)
    column_mapping: dict[str, str] = Field(default_factory=dict)
    metadata: dict[str, Any] = Field(default_factory=dict)
    rows: list[SourceRowItem] = Field(default_factory=list)
    rows_total: int = 0
    rows_limit: int = 100
    rows_offset: int = 0
    passages: list[SourcePassageItem] = Field(default_factory=list)
    untrusted_content_notice: str | None = None


class SourceListResponse(BaseModel):
    """Collection of sources attached to a decision."""

    decision_id: str
    csv_count: int = 0
    url_count: int = 0
    fetched_url_count: int = 0
    failed_url_count: int = 0
    total_rows: int = 0
    total_passages: int = 0
    items: list[SourceSummaryItem] = Field(default_factory=list)


class AddUrlSourceRequest(BaseModel):
    """Payload for ingesting a public source URL."""

    url: str = Field(..., min_length=1)
    source_type: PublicSourceType = "official_docs"
    name: str | None = None

    @field_validator("url")
    @classmethod
    def validate_url_not_blank(cls, value: str) -> str:
        """Strip whitespace and ensure URL is non-empty."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("URL cannot be blank.")
        return cleaned

    @field_validator("name")
    @classmethod
    def clean_optional_name(cls, value: str | None) -> str | None:
        """Normalize optional display name."""
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class SyntheticDemoRequest(BaseModel):
    """Optional filter selecting which Northstar synthetic CSV fixtures to load."""

    dataset_types: list[DatasetType] | None = None
