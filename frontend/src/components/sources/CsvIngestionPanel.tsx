"use client";

import React, { useRef, useState } from "react";
import { ApiClientError } from "@/lib/api/decisions";
import { ingestCsvSource, previewCsvSource } from "@/lib/api/sources";
import {
  CSV_DATASET_OPTIONS,
  formatByteSize,
  formatSourceTypeLabel,
  getCsvDatasetConfig,
  type CsvDatasetType,
  type CsvPreviewResponse,
  type SourceDetailResponse,
} from "@/types/source";

interface CsvIngestionPanelProps {
  decisionId: string;
  onIngested: (source: SourceDetailResponse) => Promise<void> | void;
  onLoadSyntheticDemo?: () => Promise<void> | void;
  isLoadingDemo?: boolean;
  demoError?: string | null;
  demoSuccess?: string | null;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "An unexpected error occurred while processing the CSV file.";
}

function buildInitialMapping(
  preview: CsvPreviewResponse,
  datasetType: CsvDatasetType,
): Record<string, string | null> {
  const config = getCsvDatasetConfig(datasetType);
  const required = preview.required_fields ?? config.requiredFields;
  const optional = preview.optional_fields ?? config.optionalFields;
  const allFields = Array.from(new Set([...required, ...optional]));

  const next: Record<string, string | null> = {};
  for (const field of allFields) {
    const suggested = preview.suggested_mapping?.[field];
    next[field] =
      suggested && preview.headers.includes(suggested) ? suggested : null;
  }
  return next;
}

export function CsvIngestionPanel({
  decisionId,
  onIngested,
  onLoadSyntheticDemo,
  isLoadingDemo = false,
  demoError = null,
  demoSuccess = null,
}: CsvIngestionPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [datasetType, setDatasetType] =
    useState<CsvDatasetType>("feature_requests");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CsvPreviewResponse | null>(null);

  const [columnMapping, setColumnMapping] = useState<
    Record<string, string | null>
  >({});
  const [datasetName, setDatasetName] = useState("");
  const [isSynthetic, setIsSynthetic] = useState(false);

  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [ingestSuccess, setIngestSuccess] = useState<{
    sourceId: string;
    name: string;
    rowCount: number;
    validCount?: number;
    warningCount?: number;
    invalidCount?: number;
  } | null>(null);

  const datasetConfig = getCsvDatasetConfig(datasetType);
  const requiredFields = preview?.required_fields ?? datasetConfig.requiredFields;
  const optionalFields = preview?.optional_fields ?? datasetConfig.optionalFields;

  const runPreview = async (file: File, targetType: CsvDatasetType) => {
    setPreviewError(null);
    setIngestError(null);
    setIngestSuccess(null);
    setIsPreviewLoading(true);

    try {
      const response = await previewCsvSource(decisionId, file, targetType);
      setPreview(response);
      setColumnMapping(
        buildInitialMapping(response, response.suggested_dataset_type),
      );
      setDatasetName(file.name.replace(/\.csv$/i, ""));
    } catch (err) {
      setPreview(null);
      setPreviewError(getErrorMessage(err));
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    const isCsvName = file.name.toLowerCase().endsWith(".csv");
    const isCsvMime =
      file.type === "" ||
      file.type === "text/csv" ||
      file.type === "application/csv" ||
      file.type === "application/vnd.ms-excel";

    if (!isCsvName && !isCsvMime) {
      setPreview(null);
      setSelectedFile(null);
      setPreviewError("Please select a .csv file.");
      return;
    }

    if (file.size === 0) {
      setPreview(null);
      setSelectedFile(null);
      setPreviewError("The selected CSV file is empty.");
      return;
    }

    setSelectedFile(file);
    void runPreview(file, datasetType);
  };

  const handleDatasetTypeChange = (nextType: CsvDatasetType) => {
    setDatasetType(nextType);
    setIngestError(null);
    setIngestSuccess(null);
    if (selectedFile) {
      void runPreview(selectedFile, nextType);
    }
  };

  const handleReset = () => {
    setSelectedFile(null);
    setPreview(null);
    setPreviewError(null);
    setIngestError(null);
    setColumnMapping({});
    setDatasetName("");
    setIsSynthetic(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleIngest = async () => {
    if (!selectedFile || !preview) return;
    setIngestError(null);
    setIngestSuccess(null);
    setIsIngesting(true);

    try {
      const result = await ingestCsvSource(decisionId, {
        file: selectedFile,
        dataset_type: datasetType,
        column_mapping: columnMapping,
        dataset_name: datasetName.trim() || undefined,
        is_synthetic: isSynthetic,
      });

      setIngestSuccess({
        sourceId: result.source_id,
        name: result.name,
        rowCount: result.row_count,
        validCount: result.valid_row_count,
        warningCount: result.warning_row_count,
        invalidCount: result.invalid_row_count,
      });
      handleReset();
      await onIngested(result);
    } catch (err) {
      setIngestError(getErrorMessage(err));
    } finally {
      setIsIngesting(false);
    }
  };

  const unmappedRequired = requiredFields.filter(
    (field) => !columnMapping[field],
  );

  return (
    <section
      aria-labelledby="csv-ingestion-heading"
      className="ws-glass-panel flex flex-col p-5 sm:p-6 text-[var(--ws-ink)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--ws-line)] pb-4">
        <div>
          <p className="ws-label">Internal Company Evidence · CSV</p>
          <h2 id="csv-ingestion-heading" className="ws-display mt-1 text-xl">
            Upload &amp; Map Internal CSV
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--ws-muted)]">
            Ingest feature requests, support tickets, or aggregated product usage
            exports. Missing IDs or denominators are flagged explicitly, never
            fabricated.
          </p>
        </div>
      </div>

      <div className="mt-5 flex-1 space-y-5">
        {/* Dataset type selector */}
        <div className="space-y-2">
          <span className="ws-label block">1. Dataset Type</span>
          <div
            role="radiogroup"
            aria-label="CSV dataset type"
            className="grid gap-2.5 sm:grid-cols-3"
          >
            {CSV_DATASET_OPTIONS.map((option) => {
              const selected = datasetType === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isPreviewLoading || isIngesting}
                  onClick={() => handleDatasetTypeChange(option.value)}
                  className={`rounded-[var(--ws-radius-sm)] px-3.5 py-2.5 text-left transition-all disabled:opacity-50 ${
                    selected
                      ? "ws-glass-card border-[var(--ws-accent)] bg-white/95 ring-1 ring-[var(--ws-accent)]/30"
                      : "ws-neu-inset hover:bg-white/60"
                  }`}
                >
                  <span className="block text-xs font-semibold text-[var(--ws-ink)]">
                    {option.label}
                  </span>
                  <span className="mt-1 block text-[11px] leading-snug text-[var(--ws-muted)]">
                    {option.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* File Picker & Drop Zone */}
        <div className="space-y-2">
          <span className="ws-label block">2. Select CSV File</span>

          <input
            ref={fileInputRef}
            id="csv-file-input"
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              handleFilePicked(file);
            }}
            className="sr-only"
          />

          <div
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              const file = event.dataTransfer.files?.[0] ?? null;
              handleFilePicked(file);
            }}
            className={`ws-neu-inset border-dashed p-5 transition-colors ${
              isDragging
                ? "border-[var(--ws-accent)] bg-[var(--ws-accent-soft)]"
                : "border-[var(--ws-line-strong)]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="ws-glass-card mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center text-[var(--ws-accent)]">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M8 10.5V3M8 3L5 6M8 3L11 6M3 12.5H13"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <div>
                  <p className="text-xs font-medium text-[var(--ws-ink)]">
                    {selectedFile
                      ? selectedFile.name
                      : "Drop a .csv export here or choose a file"}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--ws-muted)]">
                    {selectedFile
                      ? `${formatByteSize(selectedFile.size)} · ${formatSourceTypeLabel(datasetType)}`
                      : `Required fields: ${datasetConfig.requiredFields.join(", ")}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {selectedFile && (
                  <button
                    type="button"
                    onClick={handleReset}
                    disabled={isPreviewLoading || isIngesting}
                    className="ws-btn-secondary !py-1.5 !text-xs"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isPreviewLoading || isIngesting}
                  className="ws-btn-secondary !py-1.5 !text-xs"
                >
                  {selectedFile ? "Change CSV" : "Choose CSV File"}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Synthetic Demo Loader */}
        {onLoadSyntheticDemo && (
          <div className="ws-glass-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="ws-pill !py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--ws-accent)]">
                    SYNTHETIC DEMO DATA
                  </span>
                  <span className="text-xs font-medium text-[var(--ws-ink)]">
                    Northstar Deploy fixtures
                  </span>
                </div>
                <p className="text-xs text-[var(--ws-muted)]">
                  Load feature requests, support tickets, and usage aggregates
                  via the standard ingestion pipeline. Labelled synthetic in
                  persistence and exports.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void onLoadSyntheticDemo()}
                disabled={isLoadingDemo}
                className="ws-btn-secondary shrink-0"
              >
                {isLoadingDemo
                  ? "Loading Synthetic CSVs..."
                  : "Load Synthetic Demo CSVs"}
              </button>
            </div>

            {demoError && (
              <div
                role="alert"
                className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--ws-radius-sm)] border border-rose-300 bg-rose-50/80 px-3.5 py-2 text-xs text-rose-900"
              >
                <span>{demoError}</span>
                <button
                  type="button"
                  onClick={() => void onLoadSyntheticDemo()}
                  disabled={isLoadingDemo}
                  className="ws-btn-secondary !py-1 !text-[11px]"
                >
                  Retry
                </button>
              </div>
            )}

            {demoSuccess && (
              <p
                role="status"
                aria-live="polite"
                className="mt-3 rounded-[var(--ws-radius-sm)] border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-xs text-emerald-900"
              >
                {demoSuccess}
              </p>
            )}
          </div>
        )}

        {/* Success Notice */}
        {ingestSuccess && (
          <div
            role="status"
            aria-live="polite"
            className="ws-glass-card border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-950"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">Ingested {ingestSuccess.name}</span>
              <span className="font-mono text-[11px] text-emerald-700">
                {ingestSuccess.sourceId}
              </span>
            </div>
            <p className="mt-1 text-emerald-800">
              {ingestSuccess.rowCount} rows persisted
              {ingestSuccess.validCount !== undefined
                ? ` (${ingestSuccess.validCount} valid, ${ingestSuccess.warningCount ?? 0} warning, ${ingestSuccess.invalidCount ?? 0} invalid)`
                : ""}
              . Inspect the dataset in the Ingested Sources table below.
            </p>
          </div>
        )}

        {/* Preview Loading State */}
        {isPreviewLoading && (
          <div
            role="status"
            aria-live="polite"
            className="ws-glass-card p-4 text-xs"
          >
            <p className="ws-label text-[var(--ws-accent)]">
              Inspecting CSV Schema...
            </p>
            <p className="mt-1 text-[var(--ws-muted)]">
              Detecting headers, suggesting column mappings, and checking{" "}
              {formatSourceTypeLabel(datasetType).toLowerCase()} completeness.
            </p>
          </div>
        )}

        {/* Preview Error & Retry */}
        {previewError && !isPreviewLoading && (
          <div
            role="alert"
            className="rounded-[var(--ws-radius-sm)] border border-rose-300 bg-rose-50/85 p-3.5 text-xs text-rose-950"
          >
            <p className="font-semibold">CSV Preview Failed</p>
            <p className="mt-1 leading-relaxed text-rose-800">{previewError}</p>
            {selectedFile && (
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runPreview(selectedFile, datasetType)}
                  className="ws-btn-primary !py-1.5 !text-xs"
                >
                  Retry Preview
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="ws-btn-secondary !py-1.5 !text-xs"
                >
                  Clear File
                </button>
              </div>
            )}
          </div>
        )}

        {/* Preview Ready: Metadata, Warnings, Mapping, Sample Rows, Ingest CTA */}
        {preview && !isPreviewLoading && (
          <div className="space-y-5 border-t border-[var(--ws-line)] pt-5">
            {/* File Metrics Summary */}
            <div className="ws-glass-card grid grid-cols-3 gap-3 p-3.5">
              <div>
                <p className="ws-label text-[10px]">File</p>
                <p className="mt-0.5 truncate font-mono text-xs font-medium text-[var(--ws-ink)]">
                  {preview.filename}
                </p>
              </div>
              <div>
                <p className="ws-label text-[10px]">Size</p>
                <p className="mt-0.5 font-mono text-xs font-medium text-[var(--ws-ink)]">
                  {formatByteSize(preview.file_size_bytes)}
                </p>
              </div>
              <div>
                <p className="ws-label text-[10px]">Total Rows</p>
                <p className="mt-0.5 font-mono text-xs font-medium text-[var(--ws-ink)]">
                  {preview.total_rows}
                </p>
              </div>
            </div>

            {/* Preview Warnings */}
            {preview.warnings && preview.warnings.length > 0 && (
              <div
                role="status"
                className="rounded-[var(--ws-radius-sm)] border border-amber-300 bg-amber-50/80 p-3.5 text-xs text-amber-950"
              >
                <p className="ws-label text-amber-800">
                  Schema &amp; Completeness Warnings ({preview.warnings.length})
                </p>
                <ul className="mt-2 space-y-1">
                  {preview.warnings.map((warning, idx) => (
                    <li key={`${warning.code}-${idx}`} className="flex gap-2">
                      <span aria-hidden="true" className="font-mono text-amber-700">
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

            {/* Dataset Label & Synthetic Toggle */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="csv-dataset-name" className="ws-label block">
                  Dataset Label (Optional)
                </label>
                <input
                  id="csv-dataset-name"
                  type="text"
                  value={datasetName}
                  onChange={(e) => setDatasetName(e.target.value)}
                  disabled={isIngesting}
                  placeholder={preview.filename}
                  className="ws-neu-inset mt-1.5 w-full px-3 py-2 text-xs text-[var(--ws-ink)] placeholder:text-[var(--ws-muted)]"
                />
              </div>

              <div className="flex items-end pb-0.5">
                <label className="ws-glass-card inline-flex cursor-pointer items-center gap-2 px-3 py-2 text-xs text-[var(--ws-ink)]">
                  <input
                    type="checkbox"
                    checked={isSynthetic}
                    onChange={(e) => setIsSynthetic(e.target.checked)}
                    disabled={isIngesting}
                    className="h-3.5 w-3.5 accent-[var(--ws-accent)]"
                  />
                  <span>Label as SYNTHETIC DEMO DATA</span>
                </label>
              </div>
            </div>

            {/* Interactive Column Mapping Table */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="ws-label">3. Column Mapping</span>
                {unmappedRequired.length > 0 && (
                  <span className="font-mono text-[11px] text-amber-800">
                    {unmappedRequired.length} required field
                    {unmappedRequired.length === 1 ? "" : "s"} unmapped
                  </span>
                )}
              </div>

              <div className="ws-glass-card overflow-hidden">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ws-line)] bg-white/60">
                      <th className="ws-label px-3 py-2 text-[10px]">
                        Canonical Field
                      </th>
                      <th className="ws-label px-3 py-2 text-[10px]">
                        Requirement
                      </th>
                      <th className="ws-label px-3 py-2 text-[10px]">
                        CSV Column
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ws-line)]">
                    {requiredFields.map((field) => (
                      <tr key={`req-${field}`}>
                        <td className="px-3 py-2 font-mono text-xs text-[var(--ws-ink)]">
                          {field}
                        </td>
                        <td className="px-3 py-2">
                          <span className="ws-pill !py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--ws-accent)]">
                            Required
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            aria-label={`Map required field ${field}`}
                            value={columnMapping[field] ?? ""}
                            disabled={isIngesting}
                            onChange={(e) =>
                              setColumnMapping((prev) => ({
                                ...prev,
                                [field]: e.target.value || null,
                              }))
                            }
                            className="ws-neu-inset w-full px-2.5 py-1.5 font-mono text-xs text-[var(--ws-ink)]"
                          >
                            <option value="">— Unmapped —</option>
                            {preview.headers.map((header) => (
                              <option key={header} value={header}>
                                {header}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}

                    {optionalFields.map((field) => (
                      <tr key={`opt-${field}`}>
                        <td className="px-3 py-2 font-mono text-xs text-[var(--ws-ink)]">
                          {field}
                        </td>
                        <td className="px-3 py-2">
                          <span className="ws-pill !py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--ws-muted)]">
                            Optional
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            aria-label={`Map optional field ${field}`}
                            value={columnMapping[field] ?? ""}
                            disabled={isIngesting}
                            onChange={(e) =>
                              setColumnMapping((prev) => ({
                                ...prev,
                                [field]: e.target.value || null,
                              }))
                            }
                            className="ws-neu-inset w-full px-2.5 py-1.5 font-mono text-xs text-[var(--ws-ink)]"
                          >
                            <option value="">— Unmapped —</option>
                            {preview.headers.map((header) => (
                              <option key={header} value={header}>
                                {header}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* First 5 Sample Rows Preview */}
            <div className="space-y-2">
              <span className="ws-label block">
                Sample Rows (First {Math.min(5, preview.sample_rows.length)})
              </span>

              {preview.sample_rows.length === 0 ? (
                <p className="ws-neu-inset p-3 text-xs text-[var(--ws-muted)]">
                  No data rows found in this CSV preview.
                </p>
              ) : (
                <div className="ws-glass-card overflow-x-auto">
                  <table className="w-full border-collapse text-left font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--ws-line)] bg-white/60">
                        {preview.headers.map((header) => (
                          <th
                            key={header}
                            className="whitespace-nowrap px-3 py-2 font-medium text-[var(--ws-muted)]"
                          >
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ws-line)]">
                      {preview.sample_rows.slice(0, 5).map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-white/60">
                          {preview.headers.map((header) => {
                            const val = row[header];
                            return (
                              <td
                                key={header}
                                className="max-w-[220px] truncate whitespace-nowrap px-3 py-2 text-[var(--ws-ink)]"
                                title={val ?? ""}
                              >
                                {val !== null &&
                                val !== undefined &&
                                val !== ""
                                  ? val
                                  : "—"}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Ingest Error & Retry */}
            {ingestError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--ws-radius-sm)] border border-rose-300 bg-rose-50/85 px-3.5 py-2.5 text-xs text-rose-950"
              >
                <span>{ingestError}</span>
                <button
                  type="button"
                  onClick={() => void handleIngest()}
                  disabled={isIngesting}
                  className="ws-btn-secondary !py-1 !text-xs"
                >
                  Retry Ingest
                </button>
              </div>
            )}

            {/* Submit Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleReset}
                disabled={isIngesting}
                className="ws-btn-secondary"
              >
                Reset
              </button>

              <button
                type="button"
                onClick={() => void handleIngest()}
                disabled={isIngesting}
                className="ws-btn-primary"
              >
                {isIngesting ? "Ingesting Dataset..." : "Ingest Dataset"}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
