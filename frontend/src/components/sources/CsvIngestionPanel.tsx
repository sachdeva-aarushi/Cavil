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
      className="flex flex-col rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]"
    >
      <div className="border-b border-[var(--cavil-line)] px-5 py-4">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
          Internal Company Evidence · CSV
        </p>
        <h2
          id="csv-ingestion-heading"
          className="font-editorial mt-1 text-xl text-[var(--cavil-ink)]"
        >
          Upload &amp; Map Internal CSV
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--cavil-muted)]">
          Ingest feature requests, support tickets, or aggregated product usage
          exports. Missing IDs or denominators are flagged explicitly, never
          fabricated.
        </p>
      </div>

      <div className="flex-1 space-y-5 p-5">
        {/* Dataset type selector */}
        <div className="space-y-2">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
            1. Dataset Type
          </span>
          <div
            role="radiogroup"
            aria-label="CSV dataset type"
            className="grid gap-2 sm:grid-cols-3"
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
                  className={`rounded-[var(--cavil-radius-sm)] border px-3 py-2.5 text-left transition-colors disabled:opacity-50 ${
                    selected
                      ? "border-[var(--cavil-accent)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]"
                      : "border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                  }`}
                >
                  <span className="block text-xs font-medium">
                    {option.label}
                  </span>
                  <span className="mt-1 block text-[11px] leading-snug text-[var(--cavil-muted)]">
                    {option.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* File Picker & Drop Zone */}
        <div className="space-y-2">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
            2. Select CSV File
          </span>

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
            className={`rounded-[var(--cavil-radius-sm)] border border-dashed p-4 transition-colors ${
              isDragging
                ? "border-[var(--cavil-accent)] bg-[var(--cavil-paper)]"
                : "border-[var(--cavil-line)] bg-[var(--cavil-paper)]/60"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M8 10.5V3M8 3L5 6M8 3L11 6M3 12.5H13"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinecap="square"
                    />
                  </svg>
                </span>
                <div>
                  <p className="text-xs font-medium text-[var(--cavil-ink)]">
                    {selectedFile
                      ? selectedFile.name
                      : "Drop a .csv export here or choose a file"}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--cavil-muted)]">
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
                    className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isPreviewLoading || isIngesting}
                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
                >
                  {selectedFile ? "Change CSV" : "Choose CSV File"}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Success Notice */}
        {ingestSuccess && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-paper)] p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[var(--cavil-ink)]">
                Ingested {ingestSuccess.name}
              </span>
              <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
                {ingestSuccess.sourceId}
              </span>
            </div>
            <p className="mt-1 text-[var(--cavil-muted)]">
              {ingestSuccess.rowCount} rows persisted
              {ingestSuccess.validCount !== undefined
                ? ` (${ingestSuccess.validCount} valid, ${ingestSuccess.warningCount ?? 0} warning, ${ingestSuccess.invalidCount ?? 0} invalid)`
                : ""}
              . Inspect the dataset in the Source List below.
            </p>
          </div>
        )}

        {/* Preview Loading State */}
        {isPreviewLoading && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-4 text-xs"
          >
            <p className="font-mono uppercase tracking-wider text-[var(--cavil-ink)]">
              Inspecting CSV Schema...
            </p>
            <p className="mt-1 text-[var(--cavil-muted)]">
              Detecting headers, suggesting column mappings, and checking{" "}
              {formatSourceTypeLabel(datasetType).toLowerCase()} completeness.
            </p>
          </div>
        )}

        {/* Preview Error & Retry */}
        {previewError && !isPreviewLoading && (
          <div
            role="alert"
            className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-3.5 text-xs"
          >
            <p className="font-medium text-[var(--cavil-ink)]">
              CSV Preview Failed
            </p>
            <p className="mt-1 leading-relaxed text-[var(--cavil-muted)]">
              {previewError}
            </p>
            {selectedFile && (
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runPreview(selectedFile, datasetType)}
                  className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-1.5 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
                >
                  Retry Preview
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                >
                  Clear File
                </button>
              </div>
            )}
          </div>
        )}

        {/* Preview Ready: Metadata, Warnings, Mapping, Sample Rows, Ingest CTA */}
        {preview && !isPreviewLoading && (
          <div className="space-y-5 border-t border-[var(--cavil-line)] pt-5">
            {/* File Metrics Summary */}
            <div className="grid grid-cols-3 gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                  File
                </p>
                <p className="mt-0.5 truncate font-mono text-xs font-medium text-[var(--cavil-ink)]">
                  {preview.filename}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                  Size
                </p>
                <p className="mt-0.5 font-mono text-xs font-medium text-[var(--cavil-ink)]">
                  {formatByteSize(preview.file_size_bytes)}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                  Total Rows
                </p>
                <p className="mt-0.5 font-mono text-xs font-medium text-[var(--cavil-ink)]">
                  {preview.total_rows}
                </p>
              </div>
            </div>

            {/* Preview Warnings */}
            {preview.warnings && preview.warnings.length > 0 && (
              <div
                role="status"
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-3.5 text-xs"
              >
                <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--cavil-accent)]">
                  Schema &amp; Completeness Warnings ({preview.warnings.length})
                </p>
                <ul className="mt-2 space-y-1 text-[var(--cavil-ink)]">
                  {preview.warnings.map((warning, idx) => (
                    <li key={`${warning.code}-${idx}`} className="flex gap-2">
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

            {/* Dataset Label & Synthetic Toggle */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="csv-dataset-name"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]"
                >
                  Dataset Label (Optional)
                </label>
                <input
                  id="csv-dataset-name"
                  type="text"
                  value={datasetName}
                  onChange={(e) => setDatasetName(e.target.value)}
                  disabled={isIngesting}
                  placeholder={preview.filename}
                  className="mt-1.5 w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-2 text-xs text-[var(--cavil-ink)] placeholder:text-[var(--cavil-muted)]"
                />
              </div>

              <div className="flex items-end pb-1">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-3 py-2 text-xs text-[var(--cavil-ink)]">
                  <input
                    type="checkbox"
                    checked={isSynthetic}
                    onChange={(e) => setIsSynthetic(e.target.checked)}
                    disabled={isIngesting}
                    className="h-3.5 w-3.5 accent-[var(--cavil-accent)]"
                  />
                  <span>Label this upload as SYNTHETIC DEMO DATA</span>
                </label>
              </div>
            </div>

            {/* Interactive Column Mapping Table */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
                  3. Column Mapping
                </span>
                {unmappedRequired.length > 0 && (
                  <span className="font-mono text-[11px] text-[var(--cavil-accent)]">
                    {unmappedRequired.length} required field
                    {unmappedRequired.length === 1 ? "" : "s"} unmapped
                  </span>
                )}
              </div>

              <div className="overflow-hidden rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)]">
                      <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Canonical Field
                      </th>
                      <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Requirement
                      </th>
                      <th className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        CSV Column
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cavil-line)]">
                    {requiredFields.map((field) => (
                      <tr key={`req-${field}`}>
                        <td className="px-3 py-2 font-mono text-xs text-[var(--cavil-ink)]">
                          {field}
                        </td>
                        <td className="px-3 py-2">
                          <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-accent)]">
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
                            className="w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2.5 py-1.5 font-mono text-xs text-[var(--cavil-ink)]"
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
                        <td className="px-3 py-2 font-mono text-xs text-[var(--cavil-ink)]">
                          {field}
                        </td>
                        <td className="px-3 py-2">
                          <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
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
                            className="w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2.5 py-1.5 font-mono text-xs text-[var(--cavil-ink)]"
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
              <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
                Sample Rows (First {Math.min(5, preview.sample_rows.length)})
              </span>

              {preview.sample_rows.length === 0 ? (
                <p className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-line)] p-3 text-xs text-[var(--cavil-muted)]">
                  No data rows found in this CSV preview.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)]">
                  <table className="w-full border-collapse text-left font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)]">
                        {preview.headers.map((header) => (
                          <th
                            key={header}
                            className="whitespace-nowrap px-3 py-2 font-medium text-[var(--cavil-muted)]"
                          >
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--cavil-line)]">
                      {preview.sample_rows.slice(0, 5).map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className="hover:bg-[var(--cavil-light-hover)]"
                        >
                          {preview.headers.map((header) => {
                            const val = row[header];
                            return (
                              <td
                                key={header}
                                className="max-w-[220px] truncate whitespace-nowrap px-3 py-2 text-[var(--cavil-ink)]"
                                title={val ?? ""}
                              >
                                {val !== null && val !== undefined && val !== ""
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
                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] px-3.5 py-2.5 text-xs"
              >
                <span className="text-[var(--cavil-ink)]">{ingestError}</span>
                <button
                  type="button"
                  onClick={() => void handleIngest()}
                  disabled={isIngesting}
                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] px-2.5 py-1 font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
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
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
              >
                Reset
              </button>

              <button
                type="button"
                onClick={() => void handleIngest()}
                disabled={isIngesting}
                className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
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
