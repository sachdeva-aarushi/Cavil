"use client";

import React, { useState } from "react";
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
    return "border-[var(--ws-accent)]/40 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]";
  }
  if (normalized === "medium") {
    return "border-[var(--ws-line-strong)] bg-white/85 text-[var(--ws-ink)]";
  }
  return "border-[var(--ws-line)] bg-[var(--ws-glass-subtle)] text-[var(--ws-muted)]";
}

function getGapSeverityClasses(severity: string): string {
  const normalized = severity.toLowerCase();
  if (normalized === "high" || normalized === "required") {
    return "border-[var(--ws-accent)]/40 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]";
  }
  if (normalized === "medium" || normalized === "recommended") {
    return "border-[var(--ws-line-strong)] bg-white/85 text-[var(--ws-ink)]";
  }
  return "border-[var(--ws-line)] bg-[var(--ws-glass-subtle)] text-[var(--ws-muted)]";
}

function normalizeStringList(
  items: string[] | string | undefined | null,
): string[] {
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
      <p className="text-xs text-[var(--ws-muted)]">
        No normalized brief fields were returned.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {brief.summary && (
        <p className="text-sm leading-relaxed text-[var(--ws-ink)]">
          {brief.summary}
        </p>
      )}

      {populated.length > 0 && (
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {populated.map((entry) => (
            <div key={entry.label} className="ws-neu-inset p-3">
              <dt className="ws-label">{entry.label}</dt>
              <dd className="mt-1.5 text-xs leading-relaxed text-[var(--ws-ink)]">
                {entry.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {brief.key_assumptions && brief.key_assumptions.length > 0 && (
        <div className="ws-neu-inset p-3.5">
          <p className="ws-label">Key Assumptions Extracted</p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--ws-ink)]">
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
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>(
    {},
  );
  const [showBriefContext, setShowBriefContext] = useState(false);

  const toggleCard = (id: string) => {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (isLoading) {
    return (
      <section
        aria-label="Hypothesis Board Loading"
        className="ws-glass-panel p-6 sm:p-8"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="ws-label">Stage S0–S1 · Hypothesis Decomposition</p>
            <h2 className="ws-display mt-2 text-2xl">
              Decomposing Decision Brief...
            </h2>
          </div>
          <span className="ws-pill animate-pulse text-xs">Running</span>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[var(--ws-muted)]">
          CAVIL is normalizing your confirmed brief, extracting material gaps,
          and building 3–7 falsifiable hypotheses with ordinal risk assessments.
        </p>
      </section>
    );
  }

  if (error) {
    return (
      <section
        role="alert"
        aria-label="Hypothesis Decomposition Error"
        className="ws-glass-panel space-y-3 p-6"
      >
        <p className="ws-label text-[var(--ws-accent-hover)]">
          Hypothesis Decomposition Error
        </p>
        <p className="text-sm leading-relaxed text-[var(--ws-ink)]">{error}</p>
        {(onRetry || onRunInterpretation) && (
          <button
            type="button"
            onClick={onRetry ?? onRunInterpretation}
            className="ws-btn-secondary"
          >
            Retry Decomposition
          </button>
        )}
      </section>
    );
  }

  if (!investigation) {
    return (
      <section
        aria-label="Hypothesis Board Empty"
        className="ws-glass-panel flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center"
      >
        <div>
          <p className="ws-label">Stage S0–S1 · Hypothesis Decomposition</p>
          <h2 className="ws-display mt-1.5 text-2xl">
            Ready to Decompose Hypotheses
          </h2>
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[var(--ws-muted)]">
            {isConfirmed
              ? "Your Decision Brief is confirmed. Run hypothesis decomposition to generate 3–7 atomic, falsifiable claims and surface material gaps."
              : "Confirm your Decision Brief first to unlock hypothesis decomposition."}
          </p>
        </div>

        {onRunInterpretation && (
          <button
            type="button"
            onClick={onRunInterpretation}
            disabled={!isConfirmed}
            className="ws-btn-primary shrink-0"
          >
            Generate Hypotheses
          </button>
        )}
      </section>
    );
  }

  const {
    investigation_id: investigationId,
    status,
    model_used: modelUsed,
    is_fallback: isFallback,
    fallback_reason: fallbackReason,
    scope_note: scopeNote,
    normalized_brief: normalizedBrief,
    material_gaps: materialGaps,
    hypotheses,
    events,
    error: invError,
  } = investigation;

  return (
    <section
      aria-label="Hypothesis Board"
      className="ws-glass-panel overflow-hidden text-[var(--ws-ink)]"
    >
      {/* Header */}
      <div className="border-b border-[var(--ws-line)] bg-white/55 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-[var(--ws-muted)]">
              {investigationId}
            </span>
            <span className="ws-pill font-mono text-[11px] uppercase">
              {status}
            </span>
            {researchRunStatus && (
              <span className="ws-pill border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)] font-mono text-[11px] text-[var(--ws-accent-hover)]">
                Research: {researchRunStatus}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {modelUsed && (
              <span className="ws-pill font-mono text-[11px]">
                Model: {modelUsed}
              </span>
            )}
            {onRunInterpretation && (
              <button
                type="button"
                onClick={onRunInterpretation}
                disabled={!isConfirmed}
                className="ws-btn-secondary"
              >
                Re-run Decomposition
              </button>
            )}
          </div>
        </div>

        <h1 className="ws-display mt-3 text-2xl sm:text-3xl">
          Falsifiable Hypotheses ({hypotheses.length})
        </h1>
        {scopeNote && (
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ws-muted)]">
            {scopeNote}
          </p>
        )}

        {isFallback && (
          <div className="mt-3 rounded-[var(--ws-radius-sm)] border border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--ws-ink)]">
            <span className="ws-label text-[var(--ws-accent-hover)]">
              Deterministic Fallback Active
            </span>
            {fallbackReason && (
              <p className="mt-1 text-xs text-[var(--ws-muted)]">
                {fallbackReason}
              </p>
            )}
          </div>
        )}

        {invError && (
          <div
            role="alert"
            className="mt-3 rounded-[var(--ws-radius-sm)] border border-[var(--ws-accent)]/40 bg-[var(--ws-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--ws-ink)]"
          >
            <span className="ws-label text-[var(--ws-accent-hover)]">
              {invError.code}
            </span>
            <p className="mt-1">{invError.message}</p>
          </div>
        )}
      </div>

      <div className="space-y-6 p-5 sm:p-6">
        {/* Hypothesis Cards */}
        {hypotheses.length === 0 ? (
          <div className="ws-glass-card p-6 text-center text-xs text-[var(--ws-muted)]">
            No hypotheses were returned for this investigation.
          </div>
        ) : (
          <div className="grid gap-4">
            {hypotheses.map((hypothesis) => {
              const risk = resolveRisk(hypothesis);
              const supportingNeeded = normalizeStringList(
                hypothesis.supporting_evidence_needed,
              );
              const disconfirmingNeeded = normalizeStringList(
                hypothesis.disconfirming_evidence_needed,
              );
              const isExpanded = Boolean(
                expandedCards[hypothesis.hypothesis_id],
              );

              return (
                <article
                  key={hypothesis.hypothesis_id}
                  className="ws-glass-card p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="ws-pill font-mono text-[11px] font-semibold">
                        {hypothesis.hypothesis_id}
                      </span>
                      {risk && (
                        <>
                          <span
                            className={`rounded-[var(--ws-radius-pill)] border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(risk.impact_if_false)}`}
                          >
                            Impact: {formatOrdinalLabel(risk.impact_if_false)}
                          </span>
                          <span
                            className={`rounded-[var(--ws-radius-pill)] border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(risk.evidence_uncertainty)}`}
                          >
                            Uncertainty:{" "}
                            {formatOrdinalLabel(risk.evidence_uncertainty)}
                          </span>
                          <span
                            className={`rounded-[var(--ws-radius-pill)] border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(risk.reversibility)}`}
                          >
                            Reversibility:{" "}
                            {formatOrdinalLabel(risk.reversibility)}
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleCard(hypothesis.hypothesis_id)}
                      className="ws-btn-secondary px-2.5 py-1 text-[11px]"
                    >
                      {isExpanded ? "Hide Details" : "Expand Reasoning"}
                    </button>
                  </div>

                  {/* Clear visual separation: Business Assumption vs Falsifier */}
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <div className="ws-neu-inset p-3.5">
                      <p className="ws-label">Business Assumption</p>
                      <p className="mt-1.5 text-sm font-medium leading-relaxed text-[var(--ws-ink)]">
                        {hypothesis.statement}
                      </p>
                    </div>

                    <div className="rounded-[var(--ws-radius-sm)] border border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)]/55 p-3.5">
                      <p className="ws-label text-[var(--ws-accent-hover)]">
                        Falsifier / Disconfirming Condition
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--ws-ink)]">
                        {hypothesis.falsifier}
                      </p>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-4 space-y-3 border-t border-[var(--ws-line)] pt-4 text-xs">
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <p className="ws-label">Why It Matters</p>
                          <p className="mt-1 leading-relaxed text-[var(--ws-ink)]">
                            {hypothesis.why_it_matters}
                          </p>
                        </div>
                        <div>
                          <p className="ws-label">Rationale & Uncertainty</p>
                          <p className="mt-1 leading-relaxed text-[var(--ws-ink)]">
                            {hypothesis.rationale}
                          </p>
                          {hypothesis.uncertainty && (
                            <p className="mt-1 text-[var(--ws-muted)]">
                              Uncertainty: {hypothesis.uncertainty}
                            </p>
                          )}
                          {risk?.rationale && (
                            <p className="mt-1 text-[var(--ws-muted)]">
                              Risk note: {risk.rationale}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="grid gap-3 md:grid-cols-2">
                        {supportingNeeded.length > 0 && (
                          <div className="ws-neu-inset p-3">
                            <p className="ws-label">
                              Supporting Evidence Needed
                            </p>
                            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[var(--ws-ink)]">
                              {supportingNeeded.map((item, idx) => (
                                <li key={idx}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {disconfirmingNeeded.length > 0 && (
                          <div className="ws-neu-inset p-3">
                            <p className="ws-label">
                              Disconfirming Evidence Needed
                            </p>
                            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[var(--ws-ink)]">
                              {disconfirmingNeeded.map((item, idx) => (
                                <li key={idx}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* Material Gaps */}
        {materialGaps.length > 0 && (
          <div className="space-y-3">
            <h2 className="ws-label">
              Material Gaps Identified ({materialGaps.length})
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {materialGaps.map((gap: MaterialGapItem) => (
                <div key={gap.gap_id} className="ws-glass-card p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="ws-label">
                      {formatFieldLabel(gap.field)}
                    </span>
                    <span
                      className={`rounded-[var(--ws-radius-pill)] border px-2 py-0.5 font-mono text-[10px] uppercase ${getGapSeverityClasses(gap.severity)}`}
                    >
                      {gap.severity}
                    </span>
                  </div>
                  <p className="mt-2 font-medium text-[var(--ws-ink)]">
                    {gap.description}
                  </p>
                  <p className="mt-1 text-[var(--ws-muted)]">
                    {gap.why_it_matters}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Collapsible Normalized Brief & Stage Events */}
        <div className="ws-glass-card overflow-hidden">
          <button
            type="button"
            aria-expanded={showBriefContext}
            onClick={() => setShowBriefContext((prev) => !prev)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/50"
          >
            <span className="ws-label">
              Normalized Brief &amp; Decomposition Trace (
              {normalizedBrief?.decision_type
                ? formatDecisionTypeLabel(normalizedBrief.decision_type)
                : "Context"}
              )
            </span>
            <span className="ws-pill text-[11px]">
              {showBriefContext ? "Hide" : "Show"}
            </span>
          </button>

          {showBriefContext && (
            <div className="space-y-4 border-t border-[var(--ws-line)] p-4">
              {normalizedBrief && renderNormalizedBriefFields(normalizedBrief)}
              {events.length > 0 && (
                <div>
                  <p className="ws-label mb-2">Workflow Events</p>
                  <ul className="space-y-1.5 text-xs">
                    {events.map((ev, idx) => (
                      <li
                        key={ev.event_id ?? `${ev.stage}-${idx}`}
                        className="ws-neu-inset flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <span className="font-mono text-[11px]">
                          {ev.stage} · {ev.status}
                        </span>
                        <span className="text-[var(--ws-muted)]">
                          {ev.message}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--ws-muted)]">
                          {formatTimestamp(ev.created_at ?? ev.timestamp)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
