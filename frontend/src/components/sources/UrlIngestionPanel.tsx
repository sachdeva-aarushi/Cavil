"use client";

import React, { useState } from "react";
import { ApiClientError } from "@/lib/api/decisions";
import { ingestUrlSource } from "@/lib/api/sources";
import {
  PUBLIC_SOURCE_OPTIONS,
  formatByteSize,
  type PublicSourceType,
  type SourceDetailResponse,
} from "@/types/source";

interface UrlIngestionPanelProps {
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
  return "An unexpected error occurred while fetching the public URL.";
}

export function UrlIngestionPanel({
  decisionId,
  onIngested,
}: UrlIngestionPanelProps) {
  const [urlInput, setUrlInput] = useState("");
  const [sourceType, setSourceType] =
    useState<PublicSourceType>("official_docs");
  const [customName, setCustomName] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastOutcome, setLastOutcome] = useState<SourceDetailResponse | null>(
    null,
  );

  const selectedTypeMeta =
    PUBLIC_SOURCE_OPTIONS.find((opt) => opt.value === sourceType) ??
    PUBLIC_SOURCE_OPTIONS[0];

  const submitUrl = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setValidationError("Enter a public HTTP(S) URL to fetch and verify.");
      return;
    }

    setValidationError(null);
    setSubmitError(null);
    setLastOutcome(null);
    setIsSubmitting(true);

    try {
      const result = await ingestUrlSource(decisionId, {
        url: trimmed,
        source_type: sourceType,
        name: customName.trim() || undefined,
      });

      setLastOutcome(result);
      if (result.fetch_status !== "failed") {
        setUrlInput("");
        setCustomName("");
      }
      await onIngested(result);
    } catch (err) {
      setSubmitError(getErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitUrl();
  };

  return (
    <section
      aria-labelledby="url-ingestion-heading"
      className="flex flex-col rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]"
    >
      <div className="border-b border-[var(--cavil-line)] px-5 py-4">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
          External Public Evidence · Read-Only
        </p>
        <h2
          id="url-ingestion-heading"
          className="font-editorial mt-1 text-xl text-[var(--cavil-ink)]"
        >
          Fetch &amp; Verify Public URL
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--cavil-muted)]">
          Retrieve bounded passages from official vendor documentation,
          pricing pages, changelogs, GitHub, or Hacker News discussions.
        </p>
      </div>

      <div className="flex-1 space-y-5 p-5">
        {/* SSRF & Read-Only Guardrails Notice */}
        <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3.5 text-xs">
          <div className="flex items-center gap-2">
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className="shrink-0 text-[var(--cavil-ink)]"
            >
              <path
                d="M8 1.75L13 3.75V7.75C13 10.95 10.85 13.65 8 14.5C5.15 13.65 3 10.95 3 7.75V3.75L8 1.75Z"
                stroke="currentColor"
                strokeWidth="1.25"
              />
            </svg>
            <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--cavil-ink)]">
              SSRF &amp; Untrusted Content Guardrails
            </span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-[var(--cavil-muted)]">
            HTTP(S) only · localhost/private IPs blocked · 2 MB &amp; timeout
            bounds
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--cavil-muted)]">
            All external fetches are read-only. Fetched text is stored as
            untrusted data and cannot alter investigation policy.
          </p>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-4">
          {/* Source Type Selector */}
          <div className="space-y-1.5">
            <label
              htmlFor="public-source-type"
              className="block font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]"
            >
              1. Source Type
            </label>
            <select
              id="public-source-type"
              value={sourceType}
              disabled={isSubmitting}
              onChange={(e) =>
                setSourceType(e.target.value as PublicSourceType)
              }
              className="w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-2 text-xs text-[var(--cavil-ink)] disabled:opacity-60"
            >
              {PUBLIC_SOURCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[var(--cavil-muted)]">
              {selectedTypeMeta.hint}
            </p>
          </div>

          {/* URL Input */}
          <div className="space-y-1.5">
            <label
              htmlFor="public-source-url"
              className="block font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]"
            >
              2. Public URL
            </label>
            <input
              id="public-source-url"
              type="text"
              inputMode="url"
              value={urlInput}
              disabled={isSubmitting}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (validationError) setValidationError(null);
                if (submitError) setSubmitError(null);
              }}
              placeholder="https://docs.vendor.com/incident-remediation"
              className="w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-2 font-mono text-xs text-[var(--cavil-ink)] placeholder:text-[var(--cavil-muted)] disabled:opacity-60"
            />
          </div>

          {/* Optional Custom Label */}
          <div className="space-y-1.5">
            <label
              htmlFor="public-source-label"
              className="block font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]"
            >
              3. Custom Label (Optional)
            </label>
            <input
              id="public-source-label"
              type="text"
              value={customName}
              disabled={isSubmitting}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g., PagerDuty AIOps Official Documentation"
              className="w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-2 text-xs text-[var(--cavil-ink)] placeholder:text-[var(--cavil-muted)] disabled:opacity-60"
            />
          </div>

          {/* Client Validation Error */}
          {validationError && (
            <p
              role="alert"
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] px-3 py-2 text-xs text-[var(--cavil-ink)]"
            >
              {validationError}
            </p>
          )}

          {/* 422 / SSRF / Network Error */}
          {submitError && (
            <div
              role="alert"
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-3.5 text-xs"
            >
              <p className="font-medium text-[var(--cavil-ink)]">
                URL Blocked or Invalid
              </p>
              <p className="mt-1 leading-relaxed text-[var(--cavil-muted)]">
                {submitError}
              </p>
            </div>
          )}

          {/* Persisted Remote Outcome (Fetched, Partial, or Failed) */}
          {lastOutcome && lastOutcome.fetch_status === "failed" && (
            <div
              role="alert"
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-3.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[var(--cavil-ink)]">
                  Remote Fetch Failed (Recorded as Failed)
                </span>
                <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
                  {lastOutcome.source_id}
                </span>
              </div>
              <p className="mt-1 leading-relaxed text-[var(--cavil-muted)]">
                {lastOutcome.error_message ||
                  "The remote URL could not be retrieved within bounds."}
              </p>
              <p className="mt-1.5 text-[11px] text-[var(--cavil-muted)]">
                This failed attempt is logged in the Source List below with a
                Retry action.
              </p>
            </div>
          )}

          {lastOutcome && lastOutcome.fetch_status !== "failed" && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-paper)] p-3.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[var(--cavil-ink)]">
                  {lastOutcome.fetch_status === "partial"
                    ? "Partially Fetched"
                    : "Fetched & Verified"}{" "}
                  · {lastOutcome.name}
                </span>
                <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
                  {lastOutcome.source_id}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-[var(--cavil-muted)]">
                HTTP {lastOutcome.http_status ?? "—"} ·{" "}
                {lastOutcome.passage_count} passages ·{" "}
                {formatByteSize(lastOutcome.content_length_bytes)}
              </p>
            </div>
          )}

          <div className="flex items-center justify-end pt-1">
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
            >
              {isSubmitting ? "Fetching & Verifying..." : "Fetch & Verify URL"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
