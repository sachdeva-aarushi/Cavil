"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { HypothesisItem } from "@/types/decision";
import type {
  AdapterName,
  AdapterStatusItem,
  EvidenceCandidateItem,
  ResearchBranch,
  ResearchQueryPlanItem,
  ResearchRunResponse,
  ResearchRunStatus,
} from "@/types/research";

interface ResearchRunPanelProps {
  investigationId: string;
  hypotheses: HypothesisItem[];
  run: ResearchRunResponse | null;
  isLoading: boolean;
  isStarting: boolean;
  error: string | null;
  onStartResearch: () => void;
  onRetry?: () => void;
}

const CORE_ADAPTERS: ReadonlyArray<{ key: AdapterName; label: string }> = [
  { key: "internal_csv", label: "Internal CSV" },
  { key: "ingested_url", label: "Ingested URLs" },
  { key: "github", label: "GitHub" },
  { key: "hn", label: "Hacker News" },
];

function formatAdapterLabel(adapter: string): string {
  const match = CORE_ADAPTERS.find((item) => item.key === adapter);
  if (match) return match.label;
  if (adapter === "official_docs") return "Official Docs";
  if (adapter === "research") return "Research";
  return adapter
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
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

function isSafeExternalUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function getRunStatusClasses(status: ResearchRunStatus | string): string {
  switch (status) {
    case "completed":
      return "border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-white)] text-[var(--cavil-black)]";
    case "partial":
    case "failed":
      return "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]";
    case "running":
    case "pending":
    default:
      return "border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] text-[var(--cavil-white)]";
  }
}

function getAdapterStatusClasses(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "succeeded" || normalized === "completed") {
    return "border-[var(--cavil-ink)] bg-[var(--cavil-ink)] text-[var(--cavil-white)]";
  }
  if (normalized === "failed" || normalized === "partial") {
    return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
  }
  return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-muted)]";
}

function getBranchBadgeClasses(branch: ResearchBranch): string {
  if (branch === "disconfirming") {
    return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]";
  }
  return "border-[var(--cavil-ink)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]";
}

function formatEvidenceRoleLabel(role: unknown): string | null {
  switch (role) {
    case "problem_signal":
      return "Problem Signal";
    case "solution_evidence":
      return "Solution Evidence";
    case "alternative_or_friction":
      return "Alternative / Friction";
    case "general_context":
      return "Context";
    default:
      return null;
  }
}

function isGitHubRateLimited(item: AdapterStatusItem): boolean {
  if (item.error_code === "GITHUB_RATE_LIMITED") return true;
  return (
    item.adapter === "github" &&
    (item.error_code === "HTTP_403" || item.error_code === "HTTP_429")
  );
}

export function ResearchRunPanel({
  investigationId,
  hypotheses,
  run,
  isLoading,
  isStarting,
  error,
  onStartResearch,
  onRetry,
}: ResearchRunPanelProps) {
  const [selectedHypothesisId, setSelectedHypothesisId] =
    useState<string>("all");
  const [selectedBranch, setSelectedBranch] = useState<
    "all" | ResearchBranch
  >("all");

  const hypothesisFilterOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const h of hypotheses) {
      ids.add(h.hypothesis_id);
    }
    if (run) {
      for (const q of run.query_plans) {
        ids.add(q.hypothesis_id);
      }
      for (const c of run.evidence_candidates) {
        ids.add(c.hypothesis_id);
      }
    }
    return Array.from(ids).sort();
  }, [hypotheses, run]);

  const activeHypothesisFilter =
    selectedHypothesisId !== "all" &&
    hypothesisFilterOptions.includes(selectedHypothesisId)
      ? selectedHypothesisId
      : "all";

  const normalizedAdapters = useMemo<AdapterStatusItem[]>(() => {
    if (!run) return [];
    const byKey = new Map<string, AdapterStatusItem>();
    for (const item of run.adapter_statuses) {
      byKey.set(item.adapter, item);
    }
    const ordered: AdapterStatusItem[] = [];
    for (const core of CORE_ADAPTERS) {
      const found = byKey.get(core.key);
      if (found) {
        ordered.push(found);
        byKey.delete(core.key);
      } else {
        ordered.push({
          adapter: core.key,
          status: "skipped",
          candidates_found: 0,
          error_code: null,
          error_message: null,
        });
      }
    }
    for (const extra of byKey.values()) {
      ordered.push(extra);
    }
    return ordered;
  }, [run]);

  const failedAdapters = useMemo(
    () =>
      normalizedAdapters.filter(
        (item) =>
          item.status === "failed" ||
          item.status === "partial" ||
          Boolean(item.error_message),
      ),
    [normalizedAdapters],
  );

  const filteredSupportingQueries = useMemo<ResearchQueryPlanItem[]>(() => {
    if (!run) return [];
    return run.query_plans.filter(
      (q) =>
        q.branch === "supporting" &&
        (activeHypothesisFilter === "all" ||
          q.hypothesis_id === activeHypothesisFilter),
    );
  }, [run, activeHypothesisFilter]);

  const filteredDisconfirmingQueries = useMemo<ResearchQueryPlanItem[]>(() => {
    if (!run) return [];
    return run.query_plans.filter(
      (q) =>
        q.branch === "disconfirming" &&
        (activeHypothesisFilter === "all" ||
          q.hypothesis_id === activeHypothesisFilter),
    );
  }, [run, activeHypothesisFilter]);

  const filteredCandidates = useMemo<EvidenceCandidateItem[]>(() => {
    if (!run) return [];
    return run.evidence_candidates.filter((c) => {
      const matchesHypothesis =
        activeHypothesisFilter === "all" ||
        c.hypothesis_id === activeHypothesisFilter;
      const matchesBranch =
        selectedBranch === "all" || c.branch === selectedBranch;
      return matchesHypothesis && matchesBranch;
    });
  }, [run, activeHypothesisFilter, selectedBranch]);

  const busy = isLoading || isStarting || run?.status === "running";
  const canStart = hypotheses.length > 0 && !busy;

  if (isLoading && !run) {
    return (
      <section
        aria-label="Adversarial research loading"
        aria-busy="true"
        className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cavil-line)] pb-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
              Stage S2–S4 · Adversarial Research Orchestrator
            </p>
            <h2 className="mt-1 font-serif text-xl font-normal tracking-tight text-[var(--cavil-ink)]">
              Loading Research Runs
            </h2>
          </div>
          <span className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-black)] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-white)]">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[var(--cavil-accent)] motion-safe:animate-pulse"
            />
            Checking {investigationId}
          </span>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4"
            >
              <div className="h-3 w-20 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-line)] motion-safe:animate-pulse" />
              <div className="mt-3 h-4 w-full rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-paper)] motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (isStarting) {
    return (
      <section
        aria-label="Adversarial research running"
        aria-busy="true"
        className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cavil-line)] pb-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
              Stage S2–S4 · Bounded Orchestrator
            </p>
            <h2 className="mt-1 font-serif text-xl font-normal tracking-tight text-[var(--cavil-ink)]">
              Planning &amp; Executing Supporting vs. Disconfirming Research
            </h2>
          </div>
          <span className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-black)] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-white)]">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[var(--cavil-accent)] motion-safe:animate-pulse"
            />
            Running Bounded Retrieval
          </span>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-[var(--cavil-muted)]">
          Generating separate supporting and disconfirming query plans across
          available adapters (Internal CSV, Official Docs, GitHub, Hacker News)
          within strict request budgets, canonicalizing URLs, and deduplicating
          raw candidates. CAVIL does not invent results while retrieval is
          running.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          {CORE_ADAPTERS.map((adapter) => (
            <div
              key={adapter.key}
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-3.5"
            >
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
                {adapter.label}
              </p>
              <div className="mt-2 h-3 w-24 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-paper)] motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (error && !run) {
    return (
      <section
        aria-label="Adversarial research error"
        role="alert"
        className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-accent)]">
              Research Orchestrator Error
            </p>
            <h2 className="mt-1 font-serif text-xl font-normal tracking-tight text-[var(--cavil-ink)]">
              Unable to load or run adversarial research
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--cavil-ink)]">
              {error}
            </p>
          </div>

          <button
            type="button"
            onClick={onRetry ?? onStartResearch}
            disabled={busy}
            className="inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
          >
            Retry Research
          </button>
        </div>
      </section>
    );
  }

  if (!run) {
    return (
      <section
        aria-label="Adversarial research empty state"
        className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
              Stage S2–S4 · Adversarial Research Planner
            </p>
            <h2 className="mt-1 font-serif text-xl font-normal tracking-tight text-[var(--cavil-ink)]">
              Run bounded supporting &amp; disconfirming research
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--cavil-muted)]">
              CAVIL will draft separate support-seeking and disconfirmation
              query plans for each hypothesis, query your ingested CSVs and
              bounded external adapters, deduplicate repeated sources, and
              persist unverified raw candidates for claim verification.
            </p>
          </div>

          <button
            type="button"
            onClick={onStartResearch}
            disabled={!canStart}
            className="inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Run Adversarial Research
          </button>
        </div>
      </section>
    );
  }

  const scopeNote =
    run.scope_note?.trim() ||
    "Raw candidates are unverified retrieved passages. They have not yet been checked for factual truth or claim-level entailment.";

  return (
    <section
      aria-label="Adversarial Research Run"
      className="overflow-hidden rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]"
    >
      {/* Editorial Dark Header */}
      <header className="border-b border-[var(--cavil-line)] bg-[var(--cavil-black)] px-5 py-5 text-[var(--cavil-white)] sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-dark-muted)]">
                Stage S2–S4 · Adversarial Research
              </span>
              <span className="font-mono text-[11px] text-[var(--cavil-dark-muted)]">
                · {run.run_id}
              </span>
              {run.created_at && (
                <span className="font-mono text-[11px] text-[var(--cavil-dark-muted)]">
                  · {formatTimestamp(run.created_at)}
                </span>
              )}
            </div>
            <h2 className="mt-1.5 font-serif text-2xl font-normal tracking-tight text-[var(--cavil-white)]">
              Supporting &amp; Disconfirming Query Plans and Raw Candidates
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider ${getRunStatusClasses(run.status)}`}
            >
              Status: {run.status}
            </span>
            <Link
              href={`/decisions/${run.decision_id}/evidence`}
              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:border-[var(--cavil-white)]/50 hover:bg-[var(--cavil-dark-hover)]"
            >
              Open Evidence Matrix →
            </Link>
            <button
              type="button"
              onClick={onStartResearch}
              disabled={!canStart}
              className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? "Running..." : "Re-run Research"}
            </button>
          </div>
        </div>

        {/* Epistemic Scope Note */}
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

        {/* Planner Model & Fallback Disclosure */}
        {run.planner_is_fallback ? (
          <div
            role="status"
            className="mt-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-surface)] px-3.5 py-3 text-xs text-[var(--cavil-white)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-accent)]">
                Planner Fallback Disclosure
              </span>
              <span className="font-mono text-[11px] text-[var(--cavil-dark-muted)]">
                Planner Model: {run.planner_model_used || "deterministic-fallback"}
              </span>
            </div>
            <p className="mt-1 leading-relaxed text-[var(--cavil-white)]">
              {run.planner_fallback_reason ||
                "The primary local planner model was unavailable or returned invalid structured output. CAVIL used deterministic query-plan templates to preserve bounded research execution."}
            </p>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-surface)] px-3.5 py-2 text-xs">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-dark-muted)]">
              Planner Model
            </span>
            <span className="font-mono text-[11px] text-[var(--cavil-white)]">
              {run.planner_model_used || "qwen3:4b"}
            </span>
          </div>
        )}

        {/* Inline Error Banner (when a previous run exists or run status is failed) */}
        {(error || run.error) && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-surface)] px-3.5 py-3 text-xs text-[var(--cavil-white)]"
          >
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-accent)]">
                {run.error?.code || "RESEARCH_RUN_ERROR"}
              </p>
              <p className="mt-1 leading-relaxed">
                {error || run.error?.message}
              </p>
            </div>
            <button
              type="button"
              onClick={onRetry ?? onStartResearch}
              disabled={busy}
              className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
            >
              Retry
            </button>
          </div>
        )}

        {/* Budget & Deduplication Summary Cards (Solid Black) */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface)] p-3.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
              Queries Planned
            </p>
            <p className="mt-1 font-serif text-xl text-[var(--cavil-white)]">
              {run.usage.queries_planned}
              <span className="ml-1.5 font-mono text-xs text-[var(--cavil-dark-muted)]">
                · {run.usage.hypotheses_planned} hyp · {run.usage.pages_fetched} pages
              </span>
            </p>
          </div>

          <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface)] p-3.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
              Retrieved vs. Kept
            </p>
            <p className="mt-1 font-serif text-xl text-[var(--cavil-white)]">
              {run.usage.candidates_retrieved}{" "}
              <span className="font-mono text-xs text-[var(--cavil-dark-muted)]">
                raw → {run.usage.candidates_kept} kept
              </span>
            </p>
          </div>

          <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface)] p-3.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
              Collapsed Duplicates
            </p>
            <p className="mt-1 font-serif text-xl text-[var(--cavil-white)]">
              {run.usage.duplicates_collapsed}
            </p>
          </div>
        </div>
      </header>

      <div className="space-y-6 p-5 sm:p-6">
        {/* Adapter Status Bar */}
        <section aria-label="Source Adapter Status">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
              Source Adapter Coverage ({normalizedAdapters.length})
            </h3>
            {run.status === "partial" && (
              <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-accent)]">
                Partial Coverage
              </span>
            )}
          </div>

          {failedAdapters.length > 0 && (
            <div
              role="alert"
              className="mb-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] px-4 py-3 text-xs text-[var(--cavil-ink)]"
            >
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-accent)]">
                Partial Failure Warning · {failedAdapters.length} Adapter
                {failedAdapters.length === 1 ? "" : "s"} Degraded
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {failedAdapters.map((adapter) => (
                  <li key={adapter.adapter}>
                    <span className="font-semibold">
                      {formatAdapterLabel(adapter.adapter)}
                    </span>{" "}
                    ({adapter.status}):{" "}
                    {adapter.error_message ||
                      "Source adapter did not complete within budget."}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {normalizedAdapters.map((item) => (
              <div
                key={item.adapter}
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--cavil-ink)]">
                    {formatAdapterLabel(item.adapter)}
                  </span>
                  <span
                    className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getAdapterStatusClasses(item.status)}`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="mt-2 font-mono text-xs text-[var(--cavil-ink)]">
                  {item.candidates_found} candidates
                </p>
                {isGitHubRateLimited(item) ? (
                  <p className="mt-1.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2 py-1.5 text-[11px] leading-snug text-[var(--cavil-ink)]">
                    GitHub rate-limited this request; remaining sources were
                    preserved (partial run).
                  </p>
                ) : (
                  item.error_message && (
                    <p className="mt-1 text-[11px] leading-snug text-[var(--cavil-accent)]">
                      {item.error_message}
                    </p>
                  )
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Hypothesis Filter Bar */}
        {hypothesisFilterOptions.length > 0 && (
          <div
            role="group"
            aria-label="Filter query plans and candidates by hypothesis"
            className="flex flex-wrap items-center gap-1.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-3"
          >
            <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
              Filter by Hypothesis:
            </span>
            <button
              type="button"
              onClick={() => setSelectedHypothesisId("all")}
              aria-pressed={activeHypothesisFilter === "all"}
              className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                activeHypothesisFilter === "all"
                  ? "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]"
                  : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
              }`}
            >
              All ({hypothesisFilterOptions.length})
            </button>
            {hypothesisFilterOptions.map((hid) => {
              const active = activeHypothesisFilter === hid;
              return (
                <button
                  key={hid}
                  type="button"
                  onClick={() => setSelectedHypothesisId(hid)}
                  aria-pressed={active}
                  className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    active
                      ? "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]"
                      : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                  }`}
                >
                  {hid}
                </button>
              );
            })}
          </div>
        )}

        {/* Separate Supporting vs. Disconfirming Query Plans */}
        <section aria-label="Supporting and Disconfirming Query Plans">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
              Adversarial Query Plans ({filteredSupportingQueries.length}{" "}
              supporting · {filteredDisconfirmingQueries.length} disconfirming)
            </h3>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Supporting Query Plans */}
            <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--cavil-line)] pb-2.5">
                <h4 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-ink)]">
                  Supporting Query Plans ({filteredSupportingQueries.length})
                </h4>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                  Support-seeking
                </span>
              </div>

              {filteredSupportingQueries.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--cavil-muted)]">
                  No supporting query plans match the current filter.
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {filteredSupportingQueries.map((plan, idx) => (
                    <li
                      key={plan.plan_id ?? `${plan.hypothesis_id}-sup-${idx}`}
                      className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-black)] px-2 py-0.5 font-mono text-[10px] text-[var(--cavil-white)]">
                            {plan.hypothesis_id}
                          </span>
                          {plan.target_adapters.map((adapter) => (
                            <span
                              key={adapter}
                              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2 py-0.5 font-mono text-[10px] text-[var(--cavil-ink)]"
                            >
                              {formatAdapterLabel(adapter)}
                            </span>
                          ))}
                        </div>
                        {plan.plan_id && (
                          <span className="font-mono text-[10px] text-[var(--cavil-muted)]">
                            {plan.plan_id}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 font-mono text-xs text-[var(--cavil-ink)]">
                        {plan.query_text}
                      </p>
                      {plan.rationale && (
                        <p className="mt-1.5 text-xs leading-relaxed text-[var(--cavil-muted)]">
                          {plan.rationale}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Disconfirming Query Plans */}
            <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--cavil-line)] pb-2.5">
                <h4 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-accent)]">
                  Disconfirming Query Plans (
                  {filteredDisconfirmingQueries.length})
                </h4>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                  Falsification-seeking
                </span>
              </div>

              {filteredDisconfirmingQueries.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--cavil-muted)]">
                  No disconfirming query plans match the current filter.
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {filteredDisconfirmingQueries.map((plan, idx) => (
                    <li
                      key={plan.plan_id ?? `${plan.hypothesis_id}-dis-${idx}`}
                      className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-black)] px-2 py-0.5 font-mono text-[10px] text-[var(--cavil-white)]">
                            {plan.hypothesis_id}
                          </span>
                          {plan.target_adapters.map((adapter) => (
                            <span
                              key={adapter}
                              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2 py-0.5 font-mono text-[10px] text-[var(--cavil-ink)]"
                            >
                              {formatAdapterLabel(adapter)}
                            </span>
                          ))}
                        </div>
                        {plan.plan_id && (
                          <span className="font-mono text-[10px] text-[var(--cavil-muted)]">
                            {plan.plan_id}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 font-mono text-xs text-[var(--cavil-ink)]">
                        {plan.query_text}
                      </p>
                      {plan.rationale && (
                        <p className="mt-1.5 text-xs leading-relaxed text-[var(--cavil-muted)]">
                          {plan.rationale}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {/* Persisted Raw Evidence Candidates */}
        <section aria-label="Persisted Raw Evidence Candidates">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
              Raw Evidence Candidates ({filteredCandidates.length})
            </h3>

            <div
              role="group"
              aria-label="Filter candidates by query branch"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(["all", "supporting", "disconfirming"] as const).map(
                (branchOpt) => {
                  const active = selectedBranch === branchOpt;
                  return (
                    <button
                      key={branchOpt}
                      type="button"
                      onClick={() => setSelectedBranch(branchOpt)}
                      aria-pressed={active}
                      className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                        active
                          ? "border-[var(--cavil-ink)] bg-[var(--cavil-ink)] text-[var(--cavil-white)]"
                          : "border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-muted)] hover:text-[var(--cavil-ink)]"
                      }`}
                    >
                      {branchOpt}
                    </button>
                  );
                },
              )}
            </div>
          </div>

          {filteredCandidates.length === 0 ? (
            <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-4 py-6 text-center text-xs text-[var(--cavil-muted)]">
              No raw evidence candidates were persisted for the current filter.
              Missing evidence is reported explicitly rather than fabricated.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCandidates.map((candidate) => (
                <article
                  key={candidate.candidate_id}
                  className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4"
                >
                  {/* Candidate Top Metadata */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cavil-line)] pb-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-black)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--cavil-white)]">
                        {candidate.hypothesis_id}
                      </span>
                      <span
                        className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${getBranchBadgeClasses(candidate.branch)}`}
                      >
                        {candidate.branch} query
                      </span>
                      <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)]">
                        {formatAdapterLabel(candidate.source_type)}
                      </span>
                      {candidate.is_synthetic && (
                        <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)]">
                          Synthetic
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {formatEvidenceRoleLabel(
                        candidate.metadata?.evidence_role,
                      ) && (
                        <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-ink)]">
                          {formatEvidenceRoleLabel(
                            candidate.metadata?.evidence_role,
                          )}
                        </span>
                      )}
                      <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        raw_candidate (unverified)
                      </span>
                    </div>
                  </div>

                  {/* Source Name + Canonical URL */}
                  <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-xs font-semibold text-[var(--cavil-ink)]">
                      {candidate.source_name}
                    </p>
                    {isSafeExternalUrl(candidate.canonical_url) ? (
                      <a
                        href={candidate.canonical_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="max-w-full truncate font-mono text-[11px] text-[var(--cavil-accent)] underline hover:text-[var(--cavil-accent-hover)]"
                      >
                        {candidate.canonical_url}
                      </a>
                    ) : (
                      <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
                        Internal / non-URL source
                      </span>
                    )}
                  </div>

                  {/* Exact Excerpt */}
                  <blockquote className="mt-2.5 rounded-[var(--cavil-radius-sm)] border-l-2 border-[var(--cavil-ink)] bg-[var(--cavil-paper)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--cavil-ink)]">
                    {candidate.excerpt}
                  </blockquote>

                  {/* Provenance & Deduplication Footer */}
                  <dl className="mt-3 grid gap-2 border-t border-[var(--cavil-line)] pt-2.5 font-mono text-[11px] sm:grid-cols-3">
                    <div>
                      <dt className="text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Locator
                      </dt>
                      <dd className="mt-0.5 break-all text-[var(--cavil-ink)]">
                        {candidate.locator}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Independence Group
                      </dt>
                      <dd className="mt-0.5 break-all text-[var(--cavil-ink)]">
                        {candidate.independence_group}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                        Duplicate Count
                      </dt>
                      <dd className="mt-0.5 text-[var(--cavil-ink)]">
                        {candidate.duplicate_count}
                        {candidate.duplicate_count > 1
                          ? " (collapsed)"
                          : " (unique)"}
                      </dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
