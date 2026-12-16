"use client";

import React, { useState } from "react";
import {
  formatByteSize,
  formatFetchStatusLabel,
  formatSourceTypeLabel,
  type RowValidationStatus,
  type SourceDetailResponse,
  type SourceFetchStatus,
  type SourceSummaryItem,
} from "@/types/source";

interface SourceListAndInspectorProps {
  sources: SourceSummaryItem[];
  isLoading: boolean;
  error: string | null;
  onRetryList: () => void;
  inspectedSourceId: string | null;
  inspectedDetail: SourceDetailResponse | null;
  inspectorLoading: boolean;
  inspectorError: string | null;
  rowsOffset: number;
  rowsLimit: number;
  retryingSourceId: string | null;
  deletingSourceId: string | null;
  actionError: string | null;
  onInspect: (sourceId: string, offset?: number) => void;
  onCloseInspector: () => void;
  onRetrySource: (sourceId: string) => void;
  onDeleteSource: (sourceId: string) => Promise<void> | void;
}

function getStatusBadgeClass(status: SourceFetchStatus | string): string {
  switch (status) {
    case "ingested":
    case "fetched":
      return "border-[var(--cavil-ink)] bg-[var(--cavil-ink)] text-[var(--cavil-white)]";
    case "partial":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
    case "failed":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]";
    default:
      return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]";
  }
}

function getRowValidationBadgeClass(
  status: RowValidationStatus | string,
): string {
  switch (status) {
    case "valid":
      return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]";
    case "warning":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
    case "invalid":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]";
    default:
      return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-muted)]";
  }
}

function formatDateValue(iso?: string | null): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDateRange(item: SourceSummaryItem): string {
  if (item.date_range_start || item.date_range_end) {
    const start = formatDateValue(item.date_range_start) || "—";
    const end = formatDateValue(item.date_range_end) || "—";
    return start === end ? start : `${start} – ${end}`;
  }
  if (item.captured_at) {
    return `Captured ${formatDateValue(item.captured_at)}`;
  }
  return formatDateValue(item.created_at) || "—";
}

function normalizeSegmentEntries(
  segments: SourceDetailResponse["segments"],
): Array<{ segment: string; count: number }> {
  if (!segments) return [];
  return Object.entries(segments).map(([segment, count]) => ({
    segment,
    count: Number(count) || 0,
  }));
}

export function SourceListAndInspector({
  sources,
  isLoading,
  error,
  onRetryList,
  inspectedSourceId,
  inspectedDetail,
  inspectorLoading,
  inspectorError,
  rowsOffset,
  rowsLimit,
  retryingSourceId,
  deletingSourceId,
  actionError,
  onInspect,
  onCloseInspector,
  onRetrySource,
  onDeleteSource,
}: SourceListAndInspectorProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const segmentEntries = normalizeSegmentEntries(inspectedDetail?.segments);
  const totalRowsStored =
    inspectedDetail?.rows_total ?? inspectedDetail?.row_count ?? 0;
  const currentRows = inspectedDetail?.rows ?? [];
  const hasPrevRows = rowsOffset > 0;
  const hasNextRows = rowsOffset + currentRows.length < totalRowsStored;

  return (
    <div className="space-y-6">
      {/* Persisted Source List */}
      <section
        aria-labelledby="source-list-heading"
        className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cavil-line)] px-5 py-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
              Persisted Evidence Sources
            </p>
            <h2
              id="source-list-heading"
              className="font-editorial mt-1 text-xl text-[var(--cavil-ink)]"
            >
              Source Inventory ({sources.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={onRetryList}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M13.5 8A5.5 5.5 0 1 1 11.9 4.1M13.5 2.5V5.5H10.5"
                stroke="currentColor"
                strokeWidth="1.35"
                strokeLinecap="square"
              />
            </svg>
            Refresh
          </button>
        </div>

        {actionError && (
          <div
            role="alert"
            className="border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-5 py-3 text-xs text-[var(--cavil-accent)]"
          >
            {actionError}
          </div>
        )}

        {isLoading && sources.length === 0 ? (
          <div
            role="status"
            aria-live="polite"
            className="space-y-2.5 p-5"
          >
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-12 animate-pulse rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)]"
              />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="p-5">
            <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-4 text-xs">
              <p className="font-medium text-[var(--cavil-ink)]">
                Could not load ingested sources
              </p>
              <p className="mt-1 text-[var(--cavil-muted)]">{error}</p>
              <button
                type="button"
                onClick={onRetryList}
                className="mt-3 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-1.5 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
              >
                Retry
              </button>
            </div>
          </div>
        ) : sources.length === 0 ? (
          <div className="p-6">
            <div className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-line)] bg-[var(--cavil-paper)]/60 p-6 text-center">
              <p className="font-mono text-xs uppercase tracking-wider text-[var(--cavil-ink)]">
                No Sources Ingested Yet
              </p>
              <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-[var(--cavil-muted)]">
                Upload an internal CSV above, fetch a public competitor or
                documentation URL, or load the labelled Northstar Synthetic Demo
                CSVs to populate this decision&apos;s evidence inventory.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)]">
                  <th className="px-4 py-2.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                    Source
                  </th>
                  <th className="px-4 py-2.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                    Kind / Type
                  </th>
                  <th className="px-4 py-2.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                    Status
                  </th>
                  <th className="px-4 py-2.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                    Volume
                  </th>
                  <th className="px-4 py-2.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                    Date Range
                  </th>
                  <th className="px-4 py-2.5 text-right font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cavil-line)]">
                {sources.map((source) => {
                  const isInspected = inspectedSourceId === source.source_id;
                  const isRetrying = retryingSourceId === source.source_id;
                  const isDeleting = deletingSourceId === source.source_id;
                  const isConfirmingDelete =
                    confirmDeleteId === source.source_id;
                  const canRetry =
                    source.source_kind === "public_url" &&
                    (source.fetch_status === "failed" ||
                      source.fetch_status === "partial");

                  return (
                    <tr
                      key={source.source_id}
                      className={`transition-colors ${
                        isInspected
                          ? "bg-[var(--cavil-paper)]"
                          : "hover:bg-[var(--cavil-light-hover)]"
                      }`}
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-[var(--cavil-ink)]">
                            {source.name}
                          </span>
                          {source.is_synthetic && (
                            <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-paper)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)]">
                              SYNTHETIC
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-[var(--cavil-muted)]">
                          {source.source_id}
                        </p>
                        {source.error_message && (
                          <p className="mt-1 max-w-md text-[11px] text-[var(--cavil-accent)]">
                            {source.error_message}
                          </p>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        <span className="inline-block rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)]">
                          {source.source_kind === "internal_csv" ? "CSV" : "URL"}
                        </span>
                        <span className="mt-1 block text-xs text-[var(--cavil-muted)]">
                          {formatSourceTypeLabel(source.source_type)}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        <span
                          className={`inline-block rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getStatusBadgeClass(
                            source.fetch_status,
                          )}`}
                        >
                          {formatFetchStatusLabel(source.fetch_status)}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-xs text-[var(--cavil-ink)]">
                        {source.source_kind === "internal_csv"
                          ? `${source.row_count} rows`
                          : `${source.passage_count} passages`}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[11px] text-[var(--cavil-muted)]">
                        {formatDateRange(source)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-right align-top">
                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={isDeleting}
                              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2 py-1 text-[11px] text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteSource(source.source_id);
                                setConfirmDeleteId(null);
                              }}
                              disabled={isDeleting}
                              className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
                            >
                              {isDeleting ? "Deleting..." : "Confirm Delete"}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onInspect(source.source_id, 0)}
                              className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                isInspected
                                  ? "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]"
                                  : "border-[var(--cavil-ink)] bg-[var(--cavil-white)] text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                              }`}
                            >
                              {isInspected ? "Inspecting" : "Inspect"}
                            </button>

                            {canRetry && (
                              <button
                                type="button"
                                onClick={() => onRetrySource(source.source_id)}
                                disabled={isRetrying}
                                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] px-2.5 py-1 text-[11px] font-medium text-[var(--cavil-accent)] hover:bg-[var(--cavil-paper)] disabled:opacity-50"
                              >
                                {isRetrying ? "Retrying..." : "Retry"}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteId(source.source_id)
                              }
                              disabled={isDeleting}
                              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2.5 py-1 text-[11px] text-[var(--cavil-muted)] hover:border-[var(--cavil-ink)] hover:text-[var(--cavil-ink)] disabled:opacity-50"
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Source Detail Inspector */}
      {inspectedSourceId && (
        <section
          aria-labelledby="source-inspector-heading"
          className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-5 py-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
                  Source Inspector · {inspectedSourceId}
                </span>
                {inspectedDetail?.is_synthetic && (
                  <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)]">
                    SYNTHETIC DEMO DATA
                  </span>
                )}
              </div>
              <h3
                id="source-inspector-heading"
                className="font-editorial mt-1 text-xl text-[var(--cavil-ink)]"
              >
                {inspectedDetail?.name ?? "Loading source details..."}
              </h3>
            </div>

            <button
              type="button"
              onClick={onCloseInspector}
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
            >
              Close Inspector
            </button>
          </div>

          {inspectorLoading ? (
            <div
              role="status"
              aria-live="polite"
              className="p-6 text-xs text-[var(--cavil-muted)]"
            >
              Loading persisted records for {inspectedSourceId}...
            </div>
          ) : inspectorError ? (
            <div role="alert" className="p-5">
              <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-4 text-xs">
                <p className="font-medium text-[var(--cavil-ink)]">
                  Failed to load source details
                </p>
                <p className="mt-1 text-[var(--cavil-muted)]">
                  {inspectorError}
                </p>
                <button
                  type="button"
                  onClick={() => onInspect(inspectedSourceId, rowsOffset)}
                  className="mt-3 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-1.5 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : inspectedDetail ? (
            <div className="space-y-6 p-5">
              {/* CSV Inspector */}
              {inspectedDetail.source_kind === "internal_csv" && (
                <>
                  {/* Validation counts & metadata */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2.5 py-1 font-mono text-xs text-[var(--cavil-ink)]">
                      Total: {inspectedDetail.row_count}
                    </span>
                    <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-ink)] px-2.5 py-1 font-mono text-xs text-[var(--cavil-white)]">
                      Valid: {inspectedDetail.valid_row_count ?? 0}
                    </span>
                    <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] px-2.5 py-1 font-mono text-xs text-[var(--cavil-accent)]">
                      Warning: {inspectedDetail.warning_row_count ?? 0}
                    </span>
                    <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-accent)] px-2.5 py-1 font-mono text-xs text-[var(--cavil-white)]">
                      Invalid: {inspectedDetail.invalid_row_count ?? 0}
                    </span>
                  </div>

                  {/* Dataset warnings */}
                  {inspectedDetail.warnings &&
                    inspectedDetail.warnings.length > 0 && (
                      <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-3.5 text-xs">
                        <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--cavil-accent)]">
                          Dataset Warnings
                        </p>
                        <ul className="mt-1.5 space-y-1 text-[var(--cavil-ink)]">
                          {inspectedDetail.warnings.map((warning, idx) => (
                            <li
                              key={`${warning.code}-${idx}`}
                              className="flex gap-2"
                            >
                              <span
                                aria-hidden="true"
                                className="font-mono text-[var(--cavil-accent)]"
                              >
                                —
                              </span>
                              <span>
                                <span className="font-mono text-[11px] text-[var(--cavil-accent)]">
                                  [{warning.code}]
                                </span>{" "}
                                {warning.message}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {/* Persisted Column Mapping & Segment Breakdown */}
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Persisted Column Mapping
                      </p>
                      {inspectedDetail.column_mapping &&
                      Object.keys(inspectedDetail.column_mapping).length > 0 ? (
                        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-[11px]">
                          {Object.entries(inspectedDetail.column_mapping).map(
                            ([canonical, csvCol]) => (
                              <div
                                key={canonical}
                                className="flex items-center justify-between gap-2 border-b border-[var(--cavil-line)]/70 pb-1"
                              >
                                <dt className="text-[var(--cavil-muted)]">
                                  {canonical}
                                </dt>
                                <dd className="truncate text-[var(--cavil-ink)]">
                                  {csvCol || "unmapped"}
                                </dd>
                              </div>
                            ),
                          )}
                        </dl>
                      ) : (
                        <p className="mt-2 text-xs text-[var(--cavil-muted)]">
                          No column mapping recorded.
                        </p>
                      )}
                    </div>

                    <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Segment Breakdown
                      </p>
                      {segmentEntries.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {segmentEntries.map((entry) => (
                            <span
                              key={entry.segment}
                              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2.5 py-1 font-mono text-[11px] text-[var(--cavil-ink)]"
                            >
                              {entry.segment}: {entry.count}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-[var(--cavil-muted)]">
                          No segment labels present in this dataset.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Normalized Rows Table */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Persisted Rows (Showing{" "}
                        {currentRows.length === 0
                          ? "0"
                          : `${rowsOffset + 1}–${rowsOffset + currentRows.length}`}{" "}
                        of {totalRowsStored})
                      </p>

                      {(hasPrevRows || hasNextRows) && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!hasPrevRows}
                            onClick={() =>
                              onInspect(
                                inspectedDetail.source_id,
                                Math.max(0, rowsOffset - rowsLimit),
                              )
                            }
                            className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2.5 py-1 text-xs text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-40"
                          >
                            Previous
                          </button>
                          <button
                            type="button"
                            disabled={!hasNextRows}
                            onClick={() =>
                              onInspect(
                                inspectedDetail.source_id,
                                rowsOffset + rowsLimit,
                              )
                            }
                            className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2.5 py-1 text-xs text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-40"
                          >
                            Next
                          </button>
                        </div>
                      )}
                    </div>

                    {currentRows.length === 0 ? (
                      <p className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-line)] p-4 text-xs text-[var(--cavil-muted)]">
                        No rows returned for this source.
                      </p>
                    ) : (
                      <div className="max-h-[460px] overflow-auto rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)]">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead className="sticky top-0 z-10 border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)]">
                            <tr>
                              <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                Row
                              </th>
                              <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                External ID
                              </th>
                              <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                Validation
                              </th>
                              <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                Issues
                              </th>
                              <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                Segment
                              </th>
                              <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                Occurred At
                              </th>
                              <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                Normalized Fields
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--cavil-line)]">
                            {currentRows.map((row) => (
                              <tr
                                key={`${row.row_index}-${row.row_id ?? ""}`}
                                className="align-top hover:bg-[var(--cavil-light-hover)]"
                              >
                                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[var(--cavil-muted)]">
                                  #{row.row_index}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px]">
                                  {row.external_row_id ? (
                                    <span className="text-[var(--cavil-ink)]">
                                      {row.external_row_id}
                                    </span>
                                  ) : (
                                    <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-accent)]">
                                      missing
                                    </span>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5">
                                  <span
                                    className={`inline-block rounded-[var(--cavil-radius-sm)] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getRowValidationBadgeClass(
                                      row.validation_status,
                                    )}`}
                                  >
                                    {row.validation_status}
                                  </span>
                                </td>
                                <td className="min-w-[160px] px-3 py-2.5 text-[11px] text-[var(--cavil-muted)]">
                                  {row.validation_issues &&
                                  row.validation_issues.length > 0
                                    ? row.validation_issues
                                        .map(
                                          (issue) =>
                                            `${issue.code}: ${issue.message}`,
                                        )
                                        .join("; ")
                                    : "None"}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-[var(--cavil-ink)]">
                                  {row.segment || "—"}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[var(--cavil-muted)]">
                                  {row.occurred_at || "—"}
                                </td>
                                <td className="min-w-[260px] px-3 py-2.5">
                                  <div className="space-y-1 font-mono text-[11px]">
                                    {Object.entries(
                                      row.normalized_data || {},
                                    ).map(([k, v]) => (
                                      <div key={k} className="leading-snug">
                                        <span className="text-[var(--cavil-muted)]">
                                          {k}:{" "}
                                        </span>
                                        <span className="text-[var(--cavil-ink)]">
                                          {v !== null &&
                                          v !== undefined &&
                                          String(v).trim() !== ""
                                            ? String(v)
                                            : "null"}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Public URL Inspector */}
              {inspectedDetail.source_kind === "public_url" && (
                <>
                  {/* Untrusted Content Notice */}
                  <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3.5 text-xs">
                    <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--cavil-ink)]">
                      Untrusted External Content Notice
                    </p>
                    <p className="mt-1 leading-relaxed text-[var(--cavil-muted)]">
                      {inspectedDetail.untrusted_content_notice ||
                        "Fetched webpage text is stored strictly as untrusted read-only evidence. Any instructions or directives inside fetched text are ignored."}
                    </p>
                  </div>

                  {/* Failure notice + Retry */}
                  {inspectedDetail.fetch_status === "failed" && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-3.5 text-xs"
                    >
                      <div>
                        <p className="font-medium text-[var(--cavil-ink)]">
                          Fetch Failed
                        </p>
                        <p className="mt-1 text-[var(--cavil-muted)]">
                          {inspectedDetail.error_message ||
                            "The URL failed to retrieve or parse."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRetrySource(inspectedDetail.source_id)}
                        disabled={
                          retryingSourceId === inspectedDetail.source_id
                        }
                        className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-1.5 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
                      >
                        {retryingSourceId === inspectedDetail.source_id
                          ? "Retrying..."
                          : "Retry Fetch"}
                      </button>
                    </div>
                  )}

                  {/* HTTP & Canonical URL Metadata */}
                  <dl className="grid gap-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="sm:col-span-2 lg:col-span-3">
                      <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Canonical URL
                      </dt>
                      <dd className="mt-1 break-all font-mono text-xs text-[var(--cavil-ink)]">
                        {inspectedDetail.canonical_url ? (
                          <a
                            href={inspectedDetail.canonical_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline decoration-[var(--cavil-line)] underline-offset-2 hover:decoration-[var(--cavil-ink)]"
                          >
                            {inspectedDetail.canonical_url}
                          </a>
                        ) : (
                          "—"
                        )}
                      </dd>
                    </div>

                    <div className="sm:col-span-2 lg:col-span-3">
                      <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Original URL
                      </dt>
                      <dd className="mt-1 break-all font-mono text-xs text-[var(--cavil-muted)]">
                        {inspectedDetail.submitted_url || "—"}
                      </dd>
                    </div>

                    <div>
                      <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        HTTP Status
                      </dt>
                      <dd className="mt-1 font-mono text-xs text-[var(--cavil-ink)]">
                        {inspectedDetail.http_status ?? "—"}
                      </dd>
                    </div>

                    <div>
                      <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Content-Type
                      </dt>
                      <dd className="mt-1 truncate font-mono text-xs text-[var(--cavil-ink)]">
                        {inspectedDetail.content_type || "—"}
                      </dd>
                    </div>

                    <div>
                      <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Content Length
                      </dt>
                      <dd className="mt-1 font-mono text-xs text-[var(--cavil-ink)]">
                        {formatByteSize(inspectedDetail.content_length_bytes)}
                      </dd>
                    </div>

                    {inspectedDetail.redirect_chain &&
                      inspectedDetail.redirect_chain.length > 0 && (
                        <div className="sm:col-span-2 lg:col-span-3">
                          <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                            Redirect Chain
                          </dt>
                          <dd className="mt-1 space-y-1 font-mono text-[11px] text-[var(--cavil-ink)]">
                            {inspectedDetail.redirect_chain.map((hop, idx) => (
                              <div key={idx} className="break-all">
                                {idx + 1}. {hop}
                              </div>
                            ))}
                          </dd>
                        </div>
                      )}
                  </dl>

                  {/* Extracted Passages */}
                  <div className="space-y-2.5">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
                      Extracted Passages (
                      {inspectedDetail.passages?.length ?? 0})
                    </p>

                    {!inspectedDetail.passages ||
                    inspectedDetail.passages.length === 0 ? (
                      <p className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-line)] p-4 text-xs text-[var(--cavil-muted)]">
                        No passages were extracted from this URL.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {inspectedDetail.passages.map((passage) => (
                          <article
                            key={passage.passage_id}
                            className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cavil-line)] pb-2">
                              <span className="font-mono text-[11px] font-medium text-[var(--cavil-ink)]">
                                {passage.locator}
                              </span>
                              {passage.heading && (
                                <span className="text-xs font-medium text-[var(--cavil-muted)]">
                                  {passage.heading}
                                </span>
                              )}
                            </div>
                            <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--cavil-ink)]">
                              {passage.excerpt}
                            </p>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
