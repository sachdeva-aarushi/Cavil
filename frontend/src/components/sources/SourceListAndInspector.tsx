"use client";

import React, { useEffect, useState } from "react";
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
      return "border-emerald-200 bg-emerald-50/90 text-emerald-800";
    case "partial":
      return "border-amber-200 bg-amber-50/90 text-amber-800";
    case "failed":
      return "border-rose-200 bg-rose-50/90 text-rose-800";
    default:
      return "border-[var(--ws-line)] bg-white/80 text-[var(--ws-muted)]";
  }
}

function getRowValidationBadgeClass(
  status: RowValidationStatus | string,
): string {
  switch (status) {
    case "valid":
      return "border-emerald-200 bg-emerald-50/90 text-emerald-800";
    case "warning":
      return "border-amber-200 bg-amber-50/90 text-amber-800";
    case "invalid":
      return "border-rose-200 bg-rose-50/90 text-rose-800";
    default:
      return "border-[var(--ws-line)] bg-white/80 text-[var(--ws-muted)]";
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

  useEffect(() => {
    if (!inspectedSourceId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseInspector();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [inspectedSourceId, onCloseInspector]);

  const segmentEntries = normalizeSegmentEntries(inspectedDetail?.segments);
  const totalRowsStored =
    inspectedDetail?.rows_total ?? inspectedDetail?.row_count ?? 0;
  const currentRows = inspectedDetail?.rows ?? [];
  const hasPrevRows = rowsOffset > 0;
  const hasNextRows = rowsOffset + currentRows.length < totalRowsStored;

  return (
    <>
      {/* Compact Persisted Source List */}
      <section
        aria-labelledby="source-list-heading"
        className="ws-glass-panel overflow-hidden text-[var(--ws-ink)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ws-line)] px-5 py-4">
          <div>
            <p className="ws-label">Persisted Evidence Sources</p>
            <h2
              id="source-list-heading"
              className="ws-display mt-0.5 text-xl text-[var(--ws-ink)]"
            >
              Ingested Sources ({sources.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={onRetryList}
            disabled={isLoading}
            className="ws-btn-secondary !py-1.5 !text-xs"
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
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Refresh
          </button>
        </div>

        {actionError && (
          <div
            role="alert"
            className="border-b border-rose-200 bg-rose-50/80 px-5 py-3 text-xs text-rose-900"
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
                className="ws-neu-inset h-11 motion-safe:animate-pulse"
              />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="p-5">
            <div className="rounded-[var(--ws-radius-sm)] border border-rose-300 bg-rose-50/85 p-4 text-xs text-rose-950">
              <p className="font-semibold">Could not load ingested sources</p>
              <p className="mt-1 text-rose-800">{error}</p>
              <button
                type="button"
                onClick={onRetryList}
                className="ws-btn-primary mt-3 !py-1.5 !text-xs"
              >
                Retry
              </button>
            </div>
          </div>
        ) : sources.length === 0 ? (
          <div className="p-6">
            <div className="ws-neu-inset border-dashed p-6 text-center">
              <p className="ws-label text-[var(--ws-ink)]">
                No Sources Ingested Yet
              </p>
              <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-[var(--ws-muted)]">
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
                <tr className="border-b border-[var(--ws-line)] bg-white/50">
                  <th className="ws-label px-4 py-2.5 text-[10px]">Source</th>
                  <th className="ws-label px-4 py-2.5 text-[10px]">Type</th>
                  <th className="ws-label px-4 py-2.5 text-[10px]">Status</th>
                  <th className="ws-label px-4 py-2.5 text-[10px]">Volume</th>
                  <th className="ws-label px-4 py-2.5 text-[10px]">Date</th>
                  <th className="ws-label px-4 py-2.5 text-right text-[10px]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ws-line)]">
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
                          ? "bg-[var(--ws-accent-soft)]"
                          : "hover:bg-white/60"
                      }`}
                    >
                      <td className="px-4 py-2.5 align-middle">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-[var(--ws-ink)]">
                            {source.name}
                          </span>
                          {source.is_synthetic && (
                            <span className="ws-pill !py-0 !px-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--ws-accent)]">
                              SYNTHETIC
                            </span>
                          )}
                        </div>
                        {source.error_message && (
                          <p className="mt-0.5 max-w-md truncate text-[11px] text-rose-700">
                            {source.error_message}
                          </p>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-2.5 align-middle">
                        <span className="font-mono text-[11px] text-[var(--ws-muted)]">
                          {source.source_kind === "internal_csv" ? "CSV" : "URL"} ·{" "}
                          {formatSourceTypeLabel(source.source_type)}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-4 py-2.5 align-middle">
                        <span
                          className={`ws-pill !py-0.5 font-mono text-[10px] uppercase tracking-wider ${getStatusBadgeClass(
                            source.fetch_status,
                          )}`}
                        >
                          {formatFetchStatusLabel(source.fetch_status)}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-4 py-2.5 align-middle font-mono text-xs text-[var(--ws-ink)]">
                        {source.source_kind === "internal_csv"
                          ? `${source.row_count} rows`
                          : `${source.passage_count} passages`}
                      </td>

                      <td className="whitespace-nowrap px-4 py-2.5 align-middle font-mono text-[11px] text-[var(--ws-muted)]">
                        {formatDateRange(source)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-2.5 text-right align-middle">
                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={isDeleting}
                              className="ws-btn-secondary !py-1 !px-2 !text-[11px]"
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
                              className="rounded-[var(--ws-radius-sm)] bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              {isDeleting ? "Deleting..." : "Confirm"}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                isInspected
                                  ? onCloseInspector()
                                  : onInspect(source.source_id, 0)
                              }
                              className={
                                isInspected
                                  ? "ws-btn-primary !py-1 !px-2.5 !text-[11px]"
                                  : "ws-btn-secondary !py-1 !px-2.5 !text-[11px]"
                              }
                            >
                              {isInspected ? "Close" : "Inspect"}
                            </button>

                            {canRetry && (
                              <button
                                type="button"
                                onClick={() => onRetrySource(source.source_id)}
                                disabled={isRetrying}
                                className="ws-btn-secondary !py-1 !px-2.5 !text-[11px] text-[var(--ws-accent)]"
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
                              className="ws-btn-secondary !py-1 !px-2 !text-[11px] text-[var(--ws-muted)]"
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

      {/* Slide-out Source Inspector Drawer */}
      {inspectedSourceId && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="source-inspector-heading"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onCloseInspector();
            }
          }}
        >
          <div className="ws-glass-panel flex h-full w-full max-w-2xl flex-col !rounded-none sm:!rounded-l-[var(--ws-radius-lg)] border-l border-[var(--ws-border-glass)] bg-white/95 text-[var(--ws-ink)] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ws-line)] px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="ws-label">
                    Source Inspector · {inspectedSourceId}
                  </span>
                  {inspectedDetail?.is_synthetic && (
                    <span className="ws-pill !py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--ws-accent)]">
                      SYNTHETIC DEMO DATA
                    </span>
                  )}
                </div>
                <h3
                  id="source-inspector-heading"
                  className="ws-display mt-1 text-xl text-[var(--ws-ink)]"
                >
                  {inspectedDetail?.name ?? "Loading source details..."}
                </h3>
              </div>

              <button
                type="button"
                onClick={onCloseInspector}
                className="ws-btn-secondary !py-1.5 !text-xs"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {inspectorLoading ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="py-8 text-center text-xs text-[var(--ws-muted)]"
                >
                  Loading persisted records for {inspectedSourceId}...
                </div>
              ) : inspectorError ? (
                <div
                  role="alert"
                  className="rounded-[var(--ws-radius-sm)] border border-rose-300 bg-rose-50/85 p-4 text-xs text-rose-950"
                >
                  <p className="font-semibold">Failed to load source details</p>
                  <p className="mt-1 text-rose-800">{inspectorError}</p>
                  <button
                    type="button"
                    onClick={() => onInspect(inspectedSourceId, rowsOffset)}
                    className="ws-btn-primary mt-3 !py-1.5 !text-xs"
                  >
                    Retry
                  </button>
                </div>
              ) : inspectedDetail ? (
                <div className="space-y-5">
                  {/* CSV Inspector */}
                  {inspectedDetail.source_kind === "internal_csv" && (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="ws-pill font-mono text-xs">
                          Total: {inspectedDetail.row_count}
                        </span>
                        <span className="ws-pill border-emerald-200 bg-emerald-50/90 font-mono text-xs text-emerald-800">
                          Valid: {inspectedDetail.valid_row_count ?? 0}
                        </span>
                        <span className="ws-pill border-amber-200 bg-amber-50/90 font-mono text-xs text-amber-800">
                          Warning: {inspectedDetail.warning_row_count ?? 0}
                        </span>
                        <span className="ws-pill border-rose-200 bg-rose-50/90 font-mono text-xs text-rose-800">
                          Invalid: {inspectedDetail.invalid_row_count ?? 0}
                        </span>
                      </div>

                      {inspectedDetail.warnings &&
                        inspectedDetail.warnings.length > 0 && (
                          <div className="rounded-[var(--ws-radius-sm)] border border-amber-300 bg-amber-50/80 p-3.5 text-xs text-amber-950">
                            <p className="ws-label text-amber-800">
                              Dataset Warnings
                            </p>
                            <ul className="mt-1.5 space-y-1">
                              {inspectedDetail.warnings.map((warning, idx) => (
                                <li
                                  key={`${warning.code}-${idx}`}
                                  className="flex gap-2"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="font-mono text-amber-700"
                                  >
                                    —
                                  </span>
                                  <span>
                                    <span className="font-mono text-[11px] text-amber-800">
                                      [{warning.code}]
                                    </span>{" "}
                                    {warning.message}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="ws-glass-card p-3.5">
                          <p className="ws-label text-[10px]">
                            Persisted Column Mapping
                          </p>
                          {inspectedDetail.column_mapping &&
                          Object.keys(inspectedDetail.column_mapping).length >
                            0 ? (
                            <dl className="mt-2 space-y-1 font-mono text-[11px]">
                              {Object.entries(
                                inspectedDetail.column_mapping,
                              ).map(([canonical, csvCol]) => (
                                <div
                                  key={canonical}
                                  className="flex items-center justify-between gap-2 border-b border-[var(--ws-line)] pb-1"
                                >
                                  <dt className="text-[var(--ws-muted)]">
                                    {canonical}
                                  </dt>
                                  <dd className="truncate text-[var(--ws-ink)]">
                                    {csvCol || "unmapped"}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          ) : (
                            <p className="mt-2 text-xs text-[var(--ws-muted)]">
                              No column mapping recorded.
                            </p>
                          )}
                        </div>

                        <div className="ws-glass-card p-3.5">
                          <p className="ws-label text-[10px]">
                            Segment Breakdown
                          </p>
                          {segmentEntries.length > 0 ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {segmentEntries.map((entry) => (
                                <span
                                  key={entry.segment}
                                  className="ws-pill font-mono text-[11px]"
                                >
                                  {entry.segment}: {entry.count}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="mt-2 text-xs text-[var(--ws-muted)]">
                              No segment labels present in this dataset.
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="ws-label">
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
                                className="ws-btn-secondary !py-1 !px-2.5 !text-xs"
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
                                className="ws-btn-secondary !py-1 !px-2.5 !text-xs"
                              >
                                Next
                              </button>
                            </div>
                          )}
                        </div>

                        {currentRows.length === 0 ? (
                          <p className="ws-neu-inset p-4 text-xs text-[var(--ws-muted)]">
                            No rows returned for this source.
                          </p>
                        ) : (
                          <div className="ws-glass-card max-h-[380px] overflow-auto">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead className="sticky top-0 z-10 border-b border-[var(--ws-line)] bg-white/90 backdrop-blur">
                                <tr>
                                  <th className="ws-label px-3 py-2 text-[10px]">
                                    Row
                                  </th>
                                  <th className="ws-label px-3 py-2 text-[10px]">
                                    External ID
                                  </th>
                                  <th className="ws-label px-3 py-2 text-[10px]">
                                    Status
                                  </th>
                                  <th className="ws-label px-3 py-2 text-[10px]">
                                    Segment
                                  </th>
                                  <th className="ws-label px-3 py-2 text-[10px]">
                                    Normalized Fields
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--ws-line)]">
                                {currentRows.map((row) => (
                                  <tr
                                    key={`${row.row_index}-${row.row_id ?? ""}`}
                                    className="align-top hover:bg-white/60"
                                  >
                                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-[var(--ws-muted)]">
                                      #{row.row_index}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px]">
                                      {row.external_row_id ? (
                                        <span>{row.external_row_id}</span>
                                      ) : (
                                        <span className="ws-pill border-amber-200 bg-amber-50/90 !py-0 !px-1.5 font-mono text-[10px] text-amber-800">
                                          missing
                                        </span>
                                      )}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2">
                                      <span
                                        className={`ws-pill !py-0 !px-1.5 font-mono text-[10px] uppercase ${getRowValidationBadgeClass(
                                          row.validation_status,
                                        )}`}
                                      >
                                        {row.validation_status}
                                      </span>
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2 text-[11px]">
                                      {row.segment || "—"}
                                    </td>
                                    <td className="min-w-[220px] px-3 py-2">
                                      <div className="space-y-0.5 font-mono text-[11px]">
                                        {Object.entries(
                                          row.normalized_data || {},
                                        ).map(([k, v]) => (
                                          <div key={k} className="leading-snug">
                                            <span className="text-[var(--ws-muted)]">
                                              {k}:{" "}
                                            </span>
                                            <span>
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
                      <div className="ws-glass-card p-3.5 text-xs">
                        <p className="ws-label text-[var(--ws-ink)]">
                          Untrusted External Content Notice
                        </p>
                        <p className="mt-1 leading-relaxed text-[var(--ws-muted)]">
                          {inspectedDetail.untrusted_content_notice ||
                            "Fetched webpage text is stored strictly as untrusted read-only evidence. Any instructions or directives inside fetched text are ignored."}
                        </p>
                      </div>

                      {inspectedDetail.fetch_status === "failed" && (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--ws-radius-sm)] border border-rose-300 bg-rose-50/85 p-3.5 text-xs text-rose-950"
                        >
                          <div>
                            <p className="font-semibold">Fetch Failed</p>
                            <p className="mt-1 text-rose-800">
                              {inspectedDetail.error_message ||
                                "The URL failed to retrieve or parse."}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onRetrySource(inspectedDetail.source_id)
                            }
                            disabled={
                              retryingSourceId === inspectedDetail.source_id
                            }
                            className="ws-btn-primary !py-1.5 !text-xs"
                          >
                            {retryingSourceId === inspectedDetail.source_id
                              ? "Retrying..."
                              : "Retry Fetch"}
                          </button>
                        </div>
                      )}

                      <dl className="ws-glass-card grid gap-3 p-4 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <dt className="ws-label text-[10px]">
                            Canonical URL
                          </dt>
                          <dd className="mt-1 break-all font-mono text-xs text-[var(--ws-ink)]">
                            {inspectedDetail.canonical_url ? (
                              <a
                                href={inspectedDetail.canonical_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[var(--ws-accent)] underline hover:text-[var(--ws-accent-hover)]"
                              >
                                {inspectedDetail.canonical_url}
                              </a>
                            ) : (
                              "—"
                            )}
                          </dd>
                        </div>

                        <div>
                          <dt className="ws-label text-[10px]">HTTP Status</dt>
                          <dd className="mt-1 font-mono text-xs">
                            {inspectedDetail.http_status ?? "—"}
                          </dd>
                        </div>

                        <div>
                          <dt className="ws-label text-[10px]">
                            Content Length
                          </dt>
                          <dd className="mt-1 font-mono text-xs">
                            {formatByteSize(
                              inspectedDetail.content_length_bytes,
                            )}
                          </dd>
                        </div>
                      </dl>

                      <div className="space-y-2.5">
                        <p className="ws-label">
                          Extracted Passages (
                          {inspectedDetail.passages?.length ?? 0})
                        </p>

                        {!inspectedDetail.passages ||
                        inspectedDetail.passages.length === 0 ? (
                          <p className="ws-neu-inset p-4 text-xs text-[var(--ws-muted)]">
                            No passages were extracted from this URL.
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {inspectedDetail.passages.map((passage) => (
                              <article
                                key={passage.passage_id}
                                className="ws-glass-card p-4"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ws-line)] pb-2">
                                  <span className="font-mono text-[11px] font-medium text-[var(--ws-accent)]">
                                    {passage.locator}
                                  </span>
                                  {passage.heading && (
                                    <span className="text-xs font-medium text-[var(--ws-muted)]">
                                      {passage.heading}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--ws-ink)]">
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
            </div>
          </div>
        </div>
      )}
    </>
  );
}
