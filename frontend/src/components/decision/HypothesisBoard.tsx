"use client";

import React from "react";
import {
  formatDecisionTypeLabel,
  formatFieldLabel,
  type HypothesisItem,
  type InvestigationResponse,
  type MaterialGapItem,
  type NormalizedBrief,
  type OrdinalRiskLevel,
  type RiskAssessment,
} from "@/types/decision";

interface HypothesisBoardProps {
  investigation: InvestigationResponse | null;
  isLoading: boolean;
  error: string | null;
  isConfirmed: boolean;
  onRunInterpretation?: () => void;
  onRetry?: () => void;
  researchRunStatus?: string | null;
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatOrdinalLabel(value: OrdinalRiskLevel | undefined | null): string {
  if (!value) return "Unknown";
  return String(value)
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getRiskTagClasses(level: OrdinalRiskLevel | undefined | null): string {
  const normalized = String(level ?? "").toLowerCase();
  if (normalized === "high" || normalized === "irreversible") {
    return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]";
  }
  if (normalized === "medium") {
    return "border-[var(--cavil-ink)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]";
  }
  return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-muted)]";
}

function getGapSeverityClasses(severity: string): string {
  const normalized = severity.toLowerCase();
  if (normalized === "high" || normalized === "required") {
    return "border-[var(--cavil-accent)] text-[var(--cavil-accent)] bg-[var(--cavil-white)]";
  }
  if (normalized === "medium" || normalized === "recommended") {
    return "border-[var(--cavil-ink)] text-[var(--cavil-ink)] bg-[var(--cavil-paper)]";
  }
  return "border-[var(--cavil-line)] text-[var(--cavil-muted)] bg-[var(--cavil-paper)]";
}

function getEventStatusClasses(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "completed") {
    return "border-[var(--cavil-ink)] bg-[var(--cavil-ink)] text-[var(--cavil-white)]";
  }
  if (normalized === "failed") {
    return "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]";
  }
  if (normalized === "fallback") {
    return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
  }
  return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-muted)]";
}

function normalizeStringList(items: string[] | string | undefined | null): string[] {
  if (!items) return [];
  if (Array.isArray(items)) {
    return items.map((item) => item.trim()).filter(Boolean);
  }
  return items.trim() ? [items.trim()] : [];
}

function resolveRisk(hypothesis: HypothesisItem): RiskAssessment | null {
  return hypothesis.risk ?? hypothesis.risk_assessment ?? null;
}

function renderNormalizedBriefFields(brief: NormalizedBrief) {
  const entries: Array<{ label: string; value: string | null | undefined }> = [
    { label: "Proposed Decision", value: brief.proposed_decision },
    { label: "Company Context", value: brief.company_context },
    { label: "Target Segment", value: brief.target_segment },
    { label: "Desired Outcome", value: brief.desired_outcome },
    { label: "Constraints", value: brief.constraints },
    { label: "Known Evidence", value: brief.known_evidence },
  ];

  const populated = entries.filter(
    (entry) => typeof entry.value === "string" && entry.value.trim().length > 0,
  );

  if (populated.length === 0 && !brief.summary) {
    return (
      <p className="text-xs text-[var(--cavil-muted)]">
        No normalized brief fields were returned.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {brief.summary && (
        <p className="text-sm leading-relaxed text-[var(--cavil-ink)]">
          {brief.summary}
        </p>
      )}

      {populated.length > 0 && (
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {populated.map((entry) => (
            <div
              key={entry.label}
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3"
            >
              <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
                {entry.label}
              </dt>
              <dd className="mt-1.5 text-xs leading-relaxed text-[var(--cavil-ink)]">
                {entry.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {brief.key_assumptions && brief.key_assumptions.length > 0 && (
        <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
            Key Assumptions Extracted
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--cavil-ink)]">
            {brief.key_assumptions.map((assumption, index) => (
              <li key={`${index}-${assumption.slice(0, 24)}`}>{assumption}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function HypothesisBoard({
  investigation,
  isLoading,
  error,
  isConfirmed,
  onRunInterpretation,
  onRetry,
  researchRunStatus,
}: HypothesisBoardProps) {
  if (isLoading) {
    return (
      <section
        aria-label="Hypothesis decomposition loading"
        aria-busy="true"
        className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cavil-line)] pb-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
              Stage S0–S1 · Decision Interpreter
            </p>
            <h2 className="mt-1 font-serif text-xl font-normal tracking-tight text-[var(--cavil-ink)]">
              Interpreting Decision &amp; Decomposing Hypotheses
            </h2>
          </div>
          <span className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-black)] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-white)]">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[var(--cavil-accent)] motion-safe:animate-pulse"
            />
            Running Local Model
          </span>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-[var(--cavil-muted)]">
          Normalizing the confirmed Decision Brief, identifying material
          unknowns, and drafting 3–7 atomic, falsifiable hypotheses. CAVIL does
          not invent evidence or certainty scores while the interpreter is
          running.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4"
            >
              <div className="h-3 w-16 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-line)] motion-safe:animate-pulse" />
              <div className="mt-3 h-4 w-full rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-paper)] motion-safe:animate-pulse" />
              <div className="mt-2 h-4 w-4/5 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-paper)] motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section
        aria-label="Hypothesis decomposition error"
        role="alert"
        className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-accent)]">
              Decision Interpreter Failed
            </p>
            <h2 className="mt-1 font-serif text-xl font-normal tracking-tight text-[var(--cavil-ink)]">
              Unable to generate hypotheses
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--cavil-ink)]">
              {error}
            </p>
          </div>

          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
            >
              Retry Interpretation
            </button>
          )}
        </div>
      </section>
    );
  }

  if (!investigation) {
    return (
      <section
        aria-label="Hypothesis decomposition empty state"
        className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
              Stage S0–S1 · Hypothesis Board
            </p>
            <h2 className="mt-1 font-serif text-xl font-normal tracking-tight text-[var(--cavil-ink)]">
              {isConfirmed
                ? "Ready to decompose this decision into falsifiable hypotheses"
                : "Confirm the Decision Brief to unlock hypothesis decomposition"}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--cavil-muted)]">
              {isConfirmed
                ? "CAVIL will normalize your confirmed brief, surface material gaps, and generate 3–7 atomic hypotheses with explicit falsifiers and ordinal risk tags."
                : "Complete the required brief fields above and confirm the Decision Brief before running the AI Decision Interpreter."}
            </p>
          </div>

          {isConfirmed && onRunInterpretation && (
            <button
              type="button"
              onClick={onRunInterpretation}
              className="inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
            >
              Decompose Hypotheses
            </button>
          )}
        </div>
      </section>
    );
  }

  const scopeNote =
    investigation.scope_note?.trim() ||
    "Hypotheses are falsifiable business assumptions to investigate—not established facts or experiment success thresholds.";

  return (
    <section
      aria-label="Hypothesis Board"
      className="overflow-hidden rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]"
    >
      {/* Editorial Dark Header */}
      <header className="border-b border-[var(--cavil-line)] bg-[var(--cavil-black)] px-5 py-5 text-[var(--cavil-white)] sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-dark-muted)]">
                Stage S0–S1 · Hypothesis Board
              </span>
              <span className="font-mono text-[11px] text-[var(--cavil-dark-muted)]">
                · {investigation.investigation_id}
              </span>
            </div>
            <h2 className="mt-1.5 font-serif text-2xl font-normal tracking-tight text-[var(--cavil-white)]">
              Falsifiable Hypotheses &amp; Material Unknowns
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-white)]">
              Status: {investigation.status}
            </span>
            {investigation.hypotheses.length > 0 && (
              <a
                href="#research-run"
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-dark-hover)]"
              >
                {researchRunStatus
                  ? `Research: ${researchRunStatus}`
                  : "Adversarial Research ↓"}
              </a>
            )}
            {onRunInterpretation && (
              <button
                type="button"
                onClick={onRunInterpretation}
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-dark-hover)]"
              >
                Re-run Interpreter
              </button>
            )}
          </div>
        </div>

        {/* Scope Note Banner */}
        <div className="mt-4 flex items-center gap-2.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-surface)] px-3.5 py-2.5 text-xs text-[var(--cavil-white)]">
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="h-4 w-4 shrink-0 text-[var(--cavil-dark-muted)]"
            fill="none"
          >
            <circle
              cx="8"
              cy="8"
              r="6.25"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <path
              d="M8 7.25V11.25M8 4.75V5.5"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="square"
            />
          </svg>
          <span>{scopeNote}</span>
        </div>

        {/* Fallback Disclosure Banner */}
        {investigation.is_fallback && (
          <div
            role="status"
            className="mt-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-surface)] px-3.5 py-3 text-xs text-[var(--cavil-white)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-accent)]">
                Fallback Disclosure
              </span>
              <span className="font-mono text-[11px] text-[var(--cavil-dark-muted)]">
                Model: {investigation.model_used || "deterministic-fallback"}
              </span>
            </div>
            <p className="mt-1 leading-relaxed text-[var(--cavil-white)]">
              {investigation.fallback_reason ||
                "The primary local reasoning model was unavailable or returned invalid structured output. CAVIL used a deterministic fallback to preserve workflow continuity; review these hypotheses carefully before proceeding."}
            </p>
          </div>
        )}

        {/* Investigation-level Error Banner */}
        {investigation.error && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-surface)] px-3.5 py-3 text-xs text-[var(--cavil-white)]"
          >
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-accent)]">
                {investigation.error.code}
                {investigation.error.stage
                  ? ` · ${investigation.error.stage}`
                  : ""}
              </p>
              <p className="mt-1 leading-relaxed">
                {investigation.error.message}
              </p>
            </div>
            {onRetry && investigation.error.retryable !== false && (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {/* Solid Black KPI / Summary Cards */}
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface)] p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
              Hypotheses
            </p>
            <p className="mt-1 font-serif text-xl text-[var(--cavil-white)]">
              {investigation.hypotheses.length}{" "}
              <span className="font-mono text-xs text-[var(--cavil-dark-muted)]">
                / 7 max
              </span>
            </p>
          </div>

          <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface)] p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
              Material Gaps
            </p>
            <p className="mt-1 font-serif text-xl text-[var(--cavil-white)]">
              {investigation.material_gaps.length}
            </p>
          </div>

          <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface)] p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
              Model Used
            </p>
            <p className="mt-1 truncate font-mono text-xs text-[var(--cavil-white)]">
              {investigation.model_used || "Deterministic fallback"}
            </p>
          </div>

          <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface)] p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
              Current Stage
            </p>
            <p className="mt-1 truncate font-mono text-xs text-[var(--cavil-white)]">
              {investigation.current_stage || investigation.status}
            </p>
          </div>
        </div>
      </header>

      <div className="space-y-6 p-5 sm:p-6">
        {/* Normalized Brief Summary */}
        {investigation.normalized_brief && (
          <section
            aria-label="Normalized Decision Brief"
            className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4 sm:p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cavil-line)] pb-3">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
                  Normalized Brief Summary
                </p>
                {investigation.normalized_brief.title && (
                  <h3 className="mt-0.5 text-sm font-semibold text-[var(--cavil-ink)]">
                    {investigation.normalized_brief.title}
                  </h3>
                )}
              </div>
              {investigation.normalized_brief.decision_type && (
                <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--cavil-ink)]">
                  {formatDecisionTypeLabel(
                    String(investigation.normalized_brief.decision_type),
                  )}
                </span>
              )}
            </div>
            {renderNormalizedBriefFields(investigation.normalized_brief)}
          </section>
        )}

        {/* Material Gaps */}
        <section aria-label="Material Gaps">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
              Material Gaps ({investigation.material_gaps.length})
            </h3>
          </div>

          {investigation.material_gaps.length === 0 ? (
            <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-4 py-3 text-xs text-[var(--cavil-muted)]">
              No material gaps were flagged in the normalized brief.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {investigation.material_gaps.map((gap: MaterialGapItem) => (
                <article
                  key={gap.gap_id}
                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[var(--cavil-ink)]">
                        {gap.gap_id}
                      </span>
                      <span className="text-xs font-medium text-[var(--cavil-muted)]">
                        · {formatFieldLabel(gap.field)}
                      </span>
                    </div>
                    <span
                      className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getGapSeverityClasses(gap.severity)}`}
                    >
                      {gap.severity}
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-medium leading-relaxed text-[var(--cavil-ink)]">
                    {gap.description}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--cavil-muted)]">
                    <span className="font-medium text-[var(--cavil-ink)]">
                      Why it matters:{" "}
                    </span>
                    {gap.why_it_matters}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Hypotheses (3–7) */}
        <section aria-label="Falsifiable Hypotheses">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
              Falsifiable Hypotheses ({investigation.hypotheses.length})
            </h3>
            <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
              Ordinal risk tags · No synthetic certainty scores
            </span>
          </div>

          {investigation.hypotheses.length === 0 ? (
            <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-4 py-6 text-center text-xs text-[var(--cavil-muted)]">
              No hypotheses were returned for this investigation.
            </div>
          ) : (
            <div className="space-y-4">
              {investigation.hypotheses.map((hypothesis) => {
                const risk = resolveRisk(hypothesis);
                const supportingList = normalizeStringList(
                  hypothesis.supporting_evidence_needed,
                );
                const disconfirmingList = normalizeStringList(
                  hypothesis.disconfirming_evidence_needed,
                );

                return (
                  <article
                    key={hypothesis.hypothesis_id}
                    className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4 sm:p-5"
                  >
                    {/* Card Top: ID + Ordinal Risk Tags */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cavil-line)] pb-3">
                      <span className="inline-flex items-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-black)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--cavil-white)]">
                        {hypothesis.hypothesis_id}
                      </span>

                      {risk && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(risk.impact_if_false)}`}
                          >
                            Impact if false:{" "}
                            {formatOrdinalLabel(risk.impact_if_false)}
                          </span>
                          <span
                            className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(risk.evidence_uncertainty)}`}
                          >
                            Uncertainty:{" "}
                            {formatOrdinalLabel(risk.evidence_uncertainty)}
                          </span>
                          <span
                            className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(risk.reversibility)}`}
                          >
                            Reversibility:{" "}
                            {formatOrdinalLabel(risk.reversibility)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Statement & Why It Matters */}
                    <div className="mt-3.5">
                      <h4 className="font-serif text-lg leading-snug text-[var(--cavil-ink)]">
                        {hypothesis.statement}
                      </h4>
                      <p className="mt-2 text-xs leading-relaxed text-[var(--cavil-muted)]">
                        <span className="font-semibold text-[var(--cavil-ink)]">
                          Why it matters:{" "}
                        </span>
                        {hypothesis.why_it_matters}
                      </p>
                    </div>

                    {/* Supporting vs Disconfirming Evidence Needed */}
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3">
                        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--cavil-ink)]">
                          Supporting Evidence Needed
                        </p>
                        {supportingList.length > 0 ? (
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--cavil-ink)]">
                            {supportingList.map((item, idx) => (
                              <li key={`${hypothesis.hypothesis_id}-sup-${idx}`}>
                                {item}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-xs text-[var(--cavil-muted)]">
                            None specified.
                          </p>
                        )}
                      </div>

                      <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3">
                        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--cavil-accent)]">
                          Disconfirming Evidence Needed
                        </p>
                        {disconfirmingList.length > 0 ? (
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--cavil-ink)]">
                            {disconfirmingList.map((item, idx) => (
                              <li key={`${hypothesis.hypothesis_id}-dis-${idx}`}>
                                {item}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-xs text-[var(--cavil-muted)]">
                            None specified.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Falsifier, Rationale & Uncertainty */}
                    <dl className="mt-4 grid gap-3 border-t border-[var(--cavil-line)] pt-3.5 sm:grid-cols-3">
                      <div>
                        <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--cavil-accent)]">
                          Falsifier
                        </dt>
                        <dd className="mt-1 text-xs leading-relaxed text-[var(--cavil-ink)]">
                          {hypothesis.falsifier}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
                          Rationale
                        </dt>
                        <dd className="mt-1 text-xs leading-relaxed text-[var(--cavil-ink)]">
                          {hypothesis.rationale}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
                          Key Uncertainty
                        </dt>
                        <dd className="mt-1 text-xs leading-relaxed text-[var(--cavil-ink)]">
                          {hypothesis.uncertainty}
                          {risk?.rationale ? ` (${risk.rationale})` : ""}
                        </dd>
                      </div>
                    </dl>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Workflow Progress Events */}
        {investigation.events && investigation.events.length > 0 && (
          <section aria-label="Workflow Progress Events">
            <h3 className="mb-3 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
              Workflow Progress Events ({investigation.events.length})
            </h3>
            <div className="overflow-x-auto rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)] font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
                    <th scope="col" className="px-3 py-2.5">
                      Stage
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Detail
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      Time
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--cavil-line)]">
                  {investigation.events.map((ev, index) => (
                    <tr
                      key={ev.event_id ?? `${ev.stage}-${ev.status}-${index}`}
                      className="hover:bg-[var(--cavil-light-hover)]"
                    >
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[var(--cavil-ink)]">
                        {ev.stage}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`inline-block rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getEventStatusClasses(ev.status)}`}
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[var(--cavil-ink)]">
                        {ev.message}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-[11px] text-[var(--cavil-muted)]">
                        {formatTimestamp(ev.timestamp ?? ev.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
