"use client";

import React, { useState } from "react";
import {
  EVIDENCE_RELATIONS,
  QUALITY_DIMENSION_META,
  formatRelationLabel,
  formatReviewStatusLabel,
  formatSourceTypeLabel,
  type EvidenceItem,
  type EvidenceRelation,
  type EvidenceReviewPatchPayload,
  type QualityLevel,
  type ReviewStatus,
} from "@/types/evidence";

interface EvidenceCardProps {
  item: EvidenceItem;
  isSaving: boolean;
  error: string | null;
  onReview: (
    evidenceId: string,
    payload: EvidenceReviewPatchPayload,
  ) => Promise<boolean>;
  onDismissError?: (evidenceId: string) => void;
}

function isSafeExternalUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getMetadataText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

function getInternalCsvDetails(metadata: Record<string, unknown> | undefined) {
  if (!metadata) return [];

  const fields: ReadonlyArray<{ key: string; label: string }> = [
    { key: "dataset_name", label: "Dataset" },
    { key: "external_row_id", label: "Source row ID" },
    { key: "row_index", label: "Row index" },
    { key: "segment", label: "Segment" },
  ];

  return fields.flatMap(({ key, label }) => {
    const value = getMetadataText(metadata[key]);
    return value ? [{ label, value }] : [];
  });
}

function getColumnMapping(metadata: Record<string, unknown> | undefined) {
  const mapping = metadata?.column_mapping;
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
    return [];
  }

  return Object.entries(mapping).flatMap(([field, sourceColumn]) => {
    const value = getMetadataText(sourceColumn);
    return value ? [{ field, sourceColumn: value }] : [];
  });
}

function getBranchBadgeClasses(branch: string): string {
  if (branch === "disconfirming") {
    return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
  }
  return "border-[var(--cavil-ink)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]";
}

function getRelationBadgeClasses(relation: EvidenceRelation | string): string {
  switch (relation) {
    case "supports":
      return "border-[var(--cavil-ink)] bg-[var(--cavil-ink)] text-[var(--cavil-white)]";
    case "contradicts":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
    case "qualifies":
      return "border-[var(--cavil-ink)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]";
    case "neutral":
      return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-muted)]";
    case "unverified":
    default:
      return "border-dashed border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-muted)]";
  }
}

function getReviewStatusClasses(status: ReviewStatus | string): string {
  switch (status) {
    case "accepted":
      return "border-[var(--cavil-black)] bg-[var(--cavil-black)] text-[var(--cavil-white)]";
    case "edited":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]";
    case "rejected":
      return "border-[var(--cavil-ink)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] line-through";
    case "unresolved":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
    case "pending":
    default:
      return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-muted)]";
  }
}

function getQualityBadgeClasses(level: QualityLevel | string): string {
  switch (level) {
    case "high":
      return "border-[var(--cavil-ink)] bg-[var(--cavil-ink)] text-[var(--cavil-white)]";
    case "medium":
      return "border-[var(--cavil-ink)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]";
    case "low":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
    case "unknown":
    default:
      return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-muted)]";
  }
}

export function EvidenceCard({
  item,
  isSaving,
  error,
  onReview,
  onDismissError,
}: EvidenceCardProps) {
  const [inlineMode, setInlineMode] = useState<
    "none" | "edit_relation" | "mark_unresolved"
  >("none");
  const [selectedRelation, setSelectedRelation] = useState<EvidenceRelation>(
    item.human_relation ?? item.relation_suggestion,
  );
  const [noteInput, setNoteInput] = useState<string>(item.human_note ?? "");
  const [localValidationError, setLocalValidationError] = useState<
    string | null
  >(null);
  const [showQualityExplanations, setShowQualityExplanations] = useState(true);
  const [showReviewHistory, setShowReviewHistory] = useState(false);

  const reviewEvents = item.review_events ?? [];
  const limitations = item.limitations ?? [];
  const explanations = item.quality_explanations ?? {};
  const internalCsvDetails = getInternalCsvDetails(item.metadata);
  const columnMapping = getColumnMapping(item.metadata);
  const effectiveRelation = item.effective_relation ?? item.human_relation ?? item.relation_suggestion;
  const segmentCaveat = item.segment_caveat ?? null;
  const verification = item.verification ?? null;
  const verificationStatus = verification?.status ?? null;
  const dedup = item.dedup ?? null;
  const isSyndicatedDuplicate =
    dedup?.syndicated ?? (item.duplicate_count > 1);
  const occurrenceCount =
    dedup?.occurrence_count ?? item.duplicate_count;
  const genuineContradiction =
    item.contradiction_group?.is_genuine === true &&
    !isSyndicatedDuplicate;
  const verificationStatusLabel =
    verificationStatus === "ambiguous"
      ? "Needs review · ambiguous"
      : verificationStatus === "unavailable"
        ? "Unavailable · model could not load"
        : verificationStatus === "failed"
          ? "Failed · inference or mapping error"
          : verificationStatus;
  const runtimeMapping = verification?.runtime_label_mapping ?? null;
  const modelRelation =
    verification?.suggested_relation ?? item.relation_suggestion;
  const modelReason =
    verification?.relation_reason ?? item.relation_reason;

  const handleQuickAction = async (action: "accept" | "reject") => {
    setLocalValidationError(null);
    const ok = await onReview(item.evidence_id, { action });
    if (ok) {
      setInlineMode("none");
    }
  };

  const openEditRelation = () => {
    setSelectedRelation(item.human_relation ?? item.relation_suggestion);
    setNoteInput(item.human_note ?? "");
    setLocalValidationError(null);
    setInlineMode((prev) =>
      prev === "edit_relation" ? "none" : "edit_relation",
    );
  };

  const openMarkUnresolved = () => {
    setNoteInput(item.human_note ?? "");
    setLocalValidationError(null);
    setInlineMode((prev) =>
      prev === "mark_unresolved" ? "none" : "mark_unresolved",
    );
  };

  const handleSaveOverride = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedRelation) {
      setLocalValidationError("Select a relationship label before saving.");
      return;
    }
    setLocalValidationError(null);
    const trimmedNote = noteInput.trim();
    const ok = await onReview(item.evidence_id, {
      action: "edit_relation",
      human_relation: selectedRelation,
      note: trimmedNote || null,
    });
    if (ok) {
      setInlineMode("none");
    }
  };

  const handleSaveUnresolved = async (event: React.FormEvent) => {
    event.preventDefault();
    setLocalValidationError(null);
    const trimmedNote = noteInput.trim();
    const ok = await onReview(item.evidence_id, {
      action: "mark_unresolved",
      note: trimmedNote || null,
    });
    if (ok) {
      setInlineMode("none");
    }
  };

  const branchLabel =
    item.branch === "disconfirming"
      ? "disconfirming query"
      : "supporting query";

  return (
    <article
      aria-label={`Evidence ${item.evidence_id}`}
      className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4 text-[var(--cavil-ink)] sm:p-5"
    >
      {/* Header Badges */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cavil-line)] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-black)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--cavil-white)]">
            {item.evidence_id}
          </span>
          <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--cavil-ink)]">
            {item.hypothesis_id}
          </span>
          <span
            className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getBranchBadgeClasses(item.branch)}`}
          >
            {branchLabel}
          </span>
          <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)]">
            {formatSourceTypeLabel(item.source_type)}
          </span>
          {item.is_synthetic && (
            <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--cavil-ink)]">
              SYNTHETIC
            </span>
          )}
          {occurrenceCount > 1 && (
            <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
              Collapsed x{occurrenceCount}
            </span>
          )}
          {isSyndicatedDuplicate && (
            <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
              Syndication — not independent
            </span>
          )}
          {genuineContradiction && !isSyndicatedDuplicate && (
            <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-accent)]">
              Genuine contradiction
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isSaving && (
            <span
              role="status"
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-accent)]"
            >
              Saving...
            </span>
          )}
          <span
            className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${getReviewStatusClasses(item.review_status)}`}
          >
            {formatReviewStatusLabel(item.review_status)}
          </span>
        </div>
      </div>

      {/* Source Provenance */}
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-sm font-semibold text-[var(--cavil-ink)]">
            {item.source_name}
          </h4>
          {isSafeExternalUrl(item.canonical_url) ? (
            <a
              href={item.canonical_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] text-[var(--cavil-accent)] underline hover:text-[var(--cavil-accent-hover)]"
            >
              <span className="truncate">{item.canonical_url}</span>
              <svg
                width="11"
                height="11"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className="shrink-0"
              >
                <path
                  d="M6.5 3.5H12.5V9.5M12.5 3.5L5.5 10.5"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="square"
                />
              </svg>
            </a>
          ) : (
            <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
              Internal / non-URL source
            </span>
          )}
        </div>

        <dl className="grid gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-3 py-2 font-mono text-[11px] sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
              Locator
            </dt>
            <dd className="mt-0.5 break-all text-[var(--cavil-ink)]">
              {item.locator || "Unspecified locator"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
              Published
            </dt>
            <dd className="mt-0.5 text-[var(--cavil-ink)]">
              {item.published_at
                ? formatTimestamp(item.published_at)
                : "Published date unknown"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
              Captured
            </dt>
            <dd className="mt-0.5 text-[var(--cavil-ink)]">
              {formatTimestamp(item.captured_at) || "Unknown"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
              Independence Group
            </dt>
            <dd className="mt-0.5 break-all text-[var(--cavil-ink)]">
              {dedup?.independence_group ?? item.independence_group}
            </dd>
          </div>
        </dl>

        {(dedup?.duplicate_of_id || dedup?.syndicated) && (
          <p className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-2 text-[11px] text-[var(--cavil-muted)]">
            {dedup.duplicate_of_id
              ? `Canonical duplicate of ${dedup.duplicate_of_id}. `
              : ""}
            {dedup.syndicated
              ? "Occurrences are syndicated/repeated material, not independent corroboration."
              : "Occurrences are associated within the same independence group."}
          </p>
        )}

        {item.source_type === "internal_csv" && (
          <section
            aria-label="Internal CSV row provenance"
            className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-3"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h5 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--cavil-muted)]">
                Internal CSV Row Provenance
              </h5>
              <span className="font-mono text-[10px] text-[var(--cavil-muted)]">
                Persisted source record
              </span>
            </div>
            <dl className="mt-2 grid gap-2 text-[11px] sm:grid-cols-2 lg:grid-cols-3">
              {internalCsvDetails.map(({ label, value }) => (
                <div key={label}>
                  <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                    {label}
                  </dt>
                  <dd className="mt-0.5 break-words text-[var(--cavil-ink)]">
                    {value}
                  </dd>
                </div>
              ))}
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                  Occurred
                </dt>
                <dd className="mt-0.5 text-[var(--cavil-ink)]">
                  {formatTimestamp(getMetadataText(item.metadata?.occurred_at)) ||
                    "Not recorded"}
                </dd>
              </div>
            </dl>

            {columnMapping.length > 0 ? (
              <details className="mt-2 border-t border-[var(--cavil-line)] pt-2">
                <summary className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)] underline decoration-[var(--cavil-line)] underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cavil-accent)]">
                  CSV column mapping ({columnMapping.length})
                </summary>
                <dl className="mt-2 grid gap-1.5 text-[11px] sm:grid-cols-2">
                  {columnMapping.map(
                    ({ field, sourceColumn }) => (
                      <div key={field} className="flex flex-wrap gap-x-1.5">
                        <dt className="font-medium text-[var(--cavil-ink)]">
                          {field}
                        </dt>
                        <dd className="text-[var(--cavil-muted)]">
                          ← {sourceColumn}
                        </dd>
                      </div>
                    ),
                  )}
                </dl>
              </details>
            ) : (
              <p className="mt-2 border-t border-[var(--cavil-line)] pt-2 text-[11px] text-[var(--cavil-muted)]">
                Column mapping was not recorded for this row.
              </p>
            )}
          </section>
        )}
      </div>

      {/* Exact Excerpt */}
      <blockquote className="mt-3 rounded-[var(--cavil-radius-sm)] border-l-2 border-[var(--cavil-ink)] bg-[var(--cavil-paper)] px-4 py-3 text-sm leading-relaxed text-[var(--cavil-ink)]">
        {item.excerpt}
      </blockquote>

      {(segmentCaveat?.mismatched || item.contradiction_group) && (
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {segmentCaveat?.mismatched && (
            <section
              aria-label="Segment caveat"
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] px-3 py-2.5"
            >
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-accent)]">
                Segment Caveat
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--cavil-ink)]">
                {segmentCaveat.explanation ||
                  "Evidence is not clearly matched to the target segment."}
              </p>
            </section>
          )}
          {item.contradiction_group && (
            <section
              aria-label="Contradiction classification"
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-3 py-2.5"
            >
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
                Contradiction Group
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--cavil-ink)]">
                {genuineContradiction
                  ? "Genuine contradiction"
                  : isSyndicatedDuplicate
                    ? "Same-source syndication; not independent contradiction"
                    : "Not classified as a genuine independent contradiction"}
                : {item.contradiction_group.explanation}
              </p>
            </section>
          )}
        </div>
      )}

      {/* Model Suggestion vs Founder Adjudication (Visibly Separate!) */}
      {verificationStatus && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-3 py-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
            Verification status
          </span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)]">
            {verificationStatusLabel}
          </span>
          {runtimeMapping && Object.keys(runtimeMapping).length > 0 && (
            <span className="text-[11px] text-[var(--cavil-muted)]">
              Runtime label mapping:{" "}
              {Object.entries(runtimeMapping)
                .map(([runtimeLabel, meaning]) => `${runtimeLabel} → ${meaning}`)
                .join("; ")}
            </span>
          )}
          {verification?.model_id && (
            <span className="font-mono text-[10px] text-[var(--cavil-muted)]">
              Model: {verification.model_id}
              {verification.revision ? ` @ ${verification.revision}` : ""}
            </span>
          )}
          {verification?.raw_label && (
            <span className="font-mono text-[10px] uppercase text-[var(--cavil-muted)]">
              Raw label: {verification.raw_label}
            </span>
          )}
        </div>
      )}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {/* Model Suggestion */}
        <section
          aria-label="Model suggestion"
          className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
              {verification ? "CAVIL AI Suggestion · Not Fact" : "Model Suggestion"}
            </span>
            <span
              className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${getRelationBadgeClasses(item.relation_suggestion)}`}
            >
              {formatRelationLabel(modelRelation)}
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--cavil-ink)]">
            {modelReason ||
              "No relation rationale provided; treat as unverified until reviewed."}
          </p>
        </section>

        {/* Founder Adjudication */}
        <section
          aria-label="Founder adjudication"
          className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-ink)]">
              Founder Adjudication
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${getReviewStatusClasses(item.review_status)}`}
              >
                {formatReviewStatusLabel(item.review_status)}
              </span>
              {item.human_relation && (
                <span
                  className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${getRelationBadgeClasses(item.human_relation)}`}
                >
                  Human: {formatRelationLabel(item.human_relation)}
                </span>
              )}
              <span
                className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${getRelationBadgeClasses(effectiveRelation)}`}
              >
                Effective: {formatRelationLabel(effectiveRelation)}
              </span>
            </div>
          </div>

          <div className="mt-2 space-y-1.5 text-xs">
            {item.review_status === "pending" && !item.reviewed_at ? (
              <p className="text-[var(--cavil-muted)]">
                Awaiting founder review. Confirm, reject, override relation, or
                mark unresolved below.
              </p>
            ) : (
              <>
                {item.reviewed_at && (
                  <p className="font-mono text-[11px] text-[var(--cavil-muted)]">
                    Reviewed {formatTimestamp(item.reviewed_at)}
                    {item.reviewed_by ? ` · by ${item.reviewed_by}` : ""}
                  </p>
                )}
                {item.human_note ? (
                  <p className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2.5 py-1.5 text-[var(--cavil-ink)]">
                    {item.human_note}
                  </p>
                ) : (
                  <p className="text-[var(--cavil-muted)]">
                    No adjudication note added.
                  </p>
                )}
              </>
            )}
          </div>

          {/* Expandable Review History */}
          <div className="mt-2.5 border-t border-[var(--cavil-line)] pt-2">
            <button
              type="button"
              onClick={() => setShowReviewHistory((prev) => !prev)}
              aria-expanded={showReviewHistory}
              className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)] hover:text-[var(--cavil-ink)]"
            >
              <svg
                width="10"
                height="10"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className={`transition-transform ${showReviewHistory ? "rotate-90" : ""}`}
              >
                <path
                  d="M6 3.5L10.5 8L6 12.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="square"
                />
              </svg>
              Review History ({reviewEvents.length})
            </button>

            {showReviewHistory && (
              <div className="mt-2">
                {reviewEvents.length === 0 ? (
                  <p className="font-mono text-[11px] text-[var(--cavil-muted)]">
                    No review events recorded yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {reviewEvents.map((ev) => (
                      <li
                        key={ev.review_event_id}
                        className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2.5 py-1.5 font-mono text-[11px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-[var(--cavil-ink)]">
                            {ev.action}
                            {ev.new_review_status
                              ? ` → ${ev.new_review_status}`
                              : ""}
                            {ev.reviewed_relation
                              ? ` (${ev.reviewed_relation})`
                              : ""}
                          </span>
                          <span className="text-[10px] text-[var(--cavil-muted)]">
                            {formatTimestamp(ev.created_at)}
                            {ev.actor ? ` · ${ev.actor}` : ""}
                          </span>
                        </div>
                        {ev.note && (
                          <p className="mt-1 font-sans text-[11px] text-[var(--cavil-ink)]">
                            {ev.note}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Source Quality Dimensions (Independent, Never Collapsed!) */}
      <section
        aria-label="Source quality dimensions"
        className="mt-4 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
            Source-Quality Dimensions (Independent, Non-Aggregated)
          </span>
          <button
            type="button"
            onClick={() => setShowQualityExplanations((prev) => !prev)}
            aria-expanded={showQualityExplanations}
            className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)] underline hover:text-[var(--cavil-accent)]"
          >
            {showQualityExplanations
              ? "Hide explanations"
              : "Show explanations"}
          </button>
        </div>

        <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {QUALITY_DIMENSION_META.map((dim) => {
            const level =
              item.quality_dimensions?.[dim.key] ??
              "unknown";
            const explanation =
              explanations[dim.key] ??
              (dim.key === "recency" ? explanations.freshness : null);
            return (
              <div
                key={dim.key}
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-2.5"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] font-medium text-[var(--cavil-ink)]">
                    {dim.label}
                  </span>
                  <span
                    className={`rounded-[var(--cavil-radius-sm)] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getQualityBadgeClasses(level)}`}
                  >
                    {level}
                  </span>
                </div>
                {showQualityExplanations && (
                  <p className="mt-1.5 text-[11px] leading-snug text-[var(--cavil-muted)]">
                    {explanation || "No dimension note provided."}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Limitations */}
      <div className="mt-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3.5 py-2.5">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
          Source &amp; Methodological Limitations
        </p>
        {limitations.length > 0 ? (
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--cavil-ink)]">
            {limitations.map((lim, idx) => (
              <li key={`${item.evidence_id}-lim-${idx}`}>{lim}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-[var(--cavil-muted)]">
            No explicit limitations recorded for this passage.
          </p>
        )}
      </div>

      {/* Card Inline Error Banner */}
      {(error || localValidationError) && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] px-3 py-2 text-xs text-[var(--cavil-ink)]"
        >
          <span>{localValidationError || error}</span>
          {error && onDismissError && (
            <button
              type="button"
              onClick={() => onDismissError(item.evidence_id)}
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-accent)] underline"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Persistent Adjudication Actions */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cavil-line)] pt-3">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
          Human Checkpoint
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleQuickAction("accept")}
            aria-pressed={item.review_status === "accepted"}
            className={`rounded-[var(--cavil-radius-sm)] border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              item.review_status === "accepted"
                ? "border-[var(--cavil-black)] bg-[var(--cavil-black)] text-[var(--cavil-white)]"
                : "border-[var(--cavil-ink)] bg-[var(--cavil-white)] text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
            }`}
          >
            {isSaving ? "Saving..." : "Accept"}
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleQuickAction("reject")}
            aria-pressed={item.review_status === "rejected"}
            className={`rounded-[var(--cavil-radius-sm)] border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              item.review_status === "rejected"
                ? "border-[var(--cavil-ink)] bg-[var(--cavil-ink)] text-[var(--cavil-white)]"
                : "border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
            }`}
          >
            Reject
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={openEditRelation}
            aria-expanded={inlineMode === "edit_relation"}
            className={`rounded-[var(--cavil-radius-sm)] border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              inlineMode === "edit_relation" || item.review_status === "edited"
                ? "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]"
                : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
            }`}
          >
            Edit Relation
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={openMarkUnresolved}
            aria-expanded={inlineMode === "mark_unresolved"}
            className={`rounded-[var(--cavil-radius-sm)] border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              inlineMode === "mark_unresolved" ||
              item.review_status === "unresolved"
                ? "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]"
                : "border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-muted)] hover:border-[var(--cavil-ink)] hover:text-[var(--cavil-ink)]"
            }`}
          >
            Mark Unresolved
          </button>
        </div>
      </div>

      {/* Inline Editor: Edit Relation */}
      {inlineMode === "edit_relation" && (
        <form
          onSubmit={handleSaveOverride}
          aria-label={`Override relation for ${item.evidence_id}`}
          className="mt-3 space-y-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-3.5"
        >
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-ink)]">
              Select Founder Relation Override (Preserves Model Suggestion)
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {EVIDENCE_RELATIONS.map((rel) => {
                const active = selectedRelation === rel.value;
                return (
                  <button
                    key={rel.value}
                    type="button"
                    disabled={isSaving}
                    onClick={() => setSelectedRelation(rel.value)}
                    aria-pressed={active}
                    className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                      active
                        ? "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]"
                        : "border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
                    }`}
                  >
                    {rel.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor={`override-note-${item.evidence_id}`}
              className="block font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]"
            >
              Optional Adjudication Note
            </label>
            <input
              id={`override-note-${item.evidence_id}`}
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              disabled={isSaving}
              placeholder="Explain why you adjusted the relation or segment scope..."
              className="mt-1 w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs text-[var(--cavil-ink)] placeholder:text-[var(--cavil-muted)]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setInlineMode("none")}
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
            >
              {isSaving ? "Saving Override..." : "Save Override"}
            </button>
          </div>
        </form>
      )}

      {/* Inline Editor: Mark Unresolved */}
      {inlineMode === "mark_unresolved" && (
        <form
          onSubmit={handleSaveUnresolved}
          aria-label={`Mark ${item.evidence_id} unresolved`}
          className="mt-3 space-y-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-paper)] p-3.5"
        >
          <div>
            <label
              htmlFor={`unresolved-note-${item.evidence_id}`}
              className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-ink)]"
            >
              Mark Evidence Unresolved (Optional Note)
            </label>
            <input
              id={`unresolved-note-${item.evidence_id}`}
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              disabled={isSaving}
              placeholder="Note what follow-up verification or experiment is needed..."
              className="mt-1.5 w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs text-[var(--cavil-ink)] placeholder:text-[var(--cavil-muted)]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setInlineMode("none")}
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-black)] px-3.5 py-1.5 text-xs font-medium text-[var(--cavil-white)] hover:opacity-90 disabled:opacity-50"
            >
              {isSaving ? "Saving..." : "Confirm Unresolved"}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
