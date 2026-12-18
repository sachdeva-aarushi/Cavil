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
      return "border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]";
    case "partial":
    case "failed":
      return "border-[var(--ws-accent)]/50 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]";
    case "running":
    case "pending":
    default:
      return "border-[var(--ws-line-strong)] bg-white/85 text-[var(--ws-ink)]";
  }
}

function getAdapterStatusClasses(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "succeeded" || normalized === "completed") {
    return "border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]";
  }
  if (normalized === "failed" || normalized === "partial") {
    return "border-[var(--ws-accent)]/50 bg-white/85 text-[var(--ws-accent-hover)]";
  }
  return "border-[var(--ws-line)] bg-[var(--ws-glass-subtle)] text-[var(--ws-muted)]";
}

function getBranchBadgeClasses(branch: ResearchBranch): string {
  if (branch === "disconfirming") {
    return "border-[var(--ws-accent)]/40 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]";
  }
  return "border-[var(--ws-line-strong)] bg-white/85 text-[var(--ws-ink)]";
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
  const [selectedBranch, setSelectedBranch] = useState<"all" | ResearchBranch>(
    "all",
  );

  const hypothesisFilterOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const h of hypotheses) ids.add(h.hypothesis_id);
    if (run) {
      for (const q of run.query_plans) ids.add(q.hypothesis_id);
      for (const c of run.evidence_candidates) ids.add(c.hypothesis_id);
    }
    return Array.from(ids).sort();
  }, [hypotheses, run]);

  const activeHypothesisFilter =
    selectedHypothesisId !== "all" &&
    hypothesisFilterOptions.includes(selectedHypothesisId)
      ? selectedHypothesisId
      : "all";

  const filteredPlans = useMemo(() => {
    if (!run) return [];
    return run.query_plans.filter((q) => {
      if (
        activeHypothesisFilter !== "all" &&
        q.hypothesis_id !== activeHypothesisFilter
      ) {
        return false;
      }
      if (selectedBranch !== "all" && q.branch !== selectedBranch) {
        return false;
      }
      return true;
    });
  }, [run, activeHypothesisFilter, selectedBranch]);

  const supportingPlans = useMemo(
    () => filteredPlans.filter((q) => q.branch === "supporting"),
    [filteredPlans],
  );
  const disconfirmingPlans = useMemo(
    () => filteredPlans.filter((q) => q.branch === "disconfirming"),
    [filteredPlans],
  );

  const filteredCandidates = useMemo(() => {
    if (!run) return [];
    return run.evidence_candidates.filter((c) => {
      if (
        activeHypothesisFilter !== "all" &&
        c.hypothesis_id !== activeHypothesisFilter
      ) {
        return false;
      }
      if (selectedBranch !== "all" && c.branch !== selectedBranch) {
        return false;
      }
      return true;
    });
  }, [run, activeHypothesisFilter, selectedBranch]);

  if (isLoading) {
    return (
      <section
        aria-label="Research Run Loading"
        className="ws-glass-panel p-6"
      >
        <p className="ws-label">Stage S2–S4 · Parallel Research</p>
        <p className="mt-2 text-xs text-[var(--ws-muted)]">
          Loading latest adversarial research run for {investigationId}...
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Adversarial Research Run"
      className="ws-glass-panel overflow-hidden text-[var(--ws-ink)]"
    >
      {/* Header */}
      <div className="border-b border-[var(--ws-line)] bg-white/55 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="ws-label">
              Stage S2–S4 · Supporting &amp; Disconfirming Research
            </p>
            <h2 className="ws-display mt-1.5 text-2xl">
              {run
                ? `Research Run ${run.run_id}`
                : "Bounded Adversarial Retrieval"}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {run && (
              <span
                className={`rounded-[var(--ws-radius-pill)] border px-2.5 py-0.5 font-mono text-[11px] uppercase ${getRunStatusClasses(run.status)}`}
              >
                {run.status}
              </span>
            )}
            <button
              type="button"
              onClick={onStartResearch}
              disabled={isStarting}
              className="ws-btn-primary"
            >
              {isStarting
                ? "Running Retrieval..."
                : run
                  ? "Re-run Research"
                  : "Run Adversarial Research"}
            </button>
            {run && (
              <Link
                href={`/decisions/${run.decision_id}/evidence`}
                className="ws-btn-secondary"
              >
                Open Evidence Matrix →
              </Link>
            )}
          </div>
        </div>

        {run?.scope_note && (
          <p className="mt-2 text-xs text-[var(--ws-muted)]">{run.scope_note}</p>
        )}
      </div>

      <div className="space-y-6 p-5 sm:p-6">
        {error && (
          <div
            role="alert"
            className="rounded-[var(--ws-radius-sm)] border border-[var(--ws-accent)]/40 bg-[var(--ws-accent-soft)] p-3.5 text-xs"
          >
            <p className="ws-label text-[var(--ws-accent-hover)]">
              Research Run Error
            </p>
            <p className="mt-1 text-[var(--ws-ink)]">{error}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="ws-btn-secondary mt-2"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {!run ? (
          <div className="ws-glass-card p-6 text-xs leading-relaxed text-[var(--ws-muted)]">
            No research run recorded yet for this investigation. Start
            adversarial retrieval to generate separate supporting and
            disconfirming query plans across internal CSVs, ingested URLs,
            GitHub, and Hacker News.
          </div>
        ) : (
          <>
            {/* Usage & Budget Summary */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="ws-neu-inset p-3.5">
                <p className="ws-label">Queries Planned</p>
                <p className="mt-1 text-lg font-semibold text-[var(--ws-ink)]">
                  {run.usage.queries_planned}
                </p>
              </div>
              <div className="ws-neu-inset p-3.5">
                <p className="ws-label">Pages Fetched</p>
                <p className="mt-1 text-lg font-semibold text-[var(--ws-ink)]">
                  {run.usage.pages_fetched} / {run.budget.max_total_fetched_pages}
                </p>
              </div>
              <div className="ws-neu-inset p-3.5">
                <p className="ws-label">Candidates Kept</p>
                <p className="mt-1 text-lg font-semibold text-[var(--ws-ink)]">
                  {run.usage.candidates_kept}
                </p>
              </div>
              <div className="ws-neu-inset p-3.5">
                <p className="ws-label">Duplicates Collapsed</p>
                <p className="mt-1 text-lg font-semibold text-[var(--ws-ink)]">
                  {run.usage.duplicates_collapsed}
                </p>
              </div>
            </div>

            {/* Adapter Status Bar */}
            <div>
              <p className="ws-label mb-2.5">Source Adapter Status</p>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {run.adapter_statuses.map((adapterItem: AdapterStatusItem) => (
                  <div
                    key={adapterItem.adapter}
                    className="ws-glass-card p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--ws-ink)]">
                        {formatAdapterLabel(adapterItem.adapter)}
                      </span>
                      <span
                        className={`rounded-[var(--ws-radius-pill)] border px-2 py-0.5 font-mono text-[10px] uppercase ${getAdapterStatusClasses(adapterItem.status)}`}
                      >
                        {adapterItem.status}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-[11px] text-[var(--ws-muted)]">
                      {adapterItem.candidates_found} candidates
                    </p>
                    {adapterItem.error_message && (
                      <p className="mt-1 text-[11px] text-[var(--ws-accent-hover)]">
                        {isGitHubRateLimited(adapterItem)
                          ? "GitHub rate limit reached; other adapters continued."
                          : adapterItem.error_message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="research-hyp-filter" className="ws-label">
                  Hypothesis
                </label>
                <select
                  id="research-hyp-filter"
                  value={activeHypothesisFilter}
                  onChange={(e) => setSelectedHypothesisId(e.target.value)}
                  className="ws-pill cursor-pointer text-xs focus:outline-none"
                >
                  <option value="all">All hypotheses</option>
                  {hypothesisFilterOptions.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="research-branch-filter" className="ws-label">
                  Branch
                </label>
                <select
                  id="research-branch-filter"
                  value={selectedBranch}
                  onChange={(e) =>
                    setSelectedBranch(
                      e.target.value as "all" | ResearchBranch,
                    )
                  }
                  className="ws-pill cursor-pointer text-xs focus:outline-none"
                >
                  <option value="all">All branches</option>
                  <option value="supporting">Supporting</option>
                  <option value="disconfirming">Disconfirming</option>
                </select>
              </div>
            </div>

            {/* Supporting vs Disconfirming Query Plans */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="ws-glass-card p-4">
                <p className="ws-label mb-3">
                  Supporting Query Plans ({supportingPlans.length})
                </p>
                {supportingPlans.length === 0 ? (
                  <p className="text-xs text-[var(--ws-muted)]">
                    No supporting queries match the current filter.
                  </p>
                ) : (
                  <ul className="space-y-2.5 text-xs">
                    {supportingPlans.map((plan: ResearchQueryPlanItem, idx) => (
                      <li
                        key={plan.plan_id ?? `sup-${idx}`}
                        className="ws-neu-inset p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-medium">
                            {plan.hypothesis_id}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--ws-muted)]">
                            {plan.target_adapters
                              .map(formatAdapterLabel)
                              .join(", ")}
                          </span>
                        </div>
                        <p className="mt-1 font-medium text-[var(--ws-ink)]">
                          {plan.query_text}
                        </p>
                        <p className="mt-1 text-[11px] text-[var(--ws-muted)]">
                          {plan.rationale}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="ws-glass-card p-4">
                <p className="ws-label mb-3 text-[var(--ws-accent-hover)]">
                  Disconfirming Query Plans ({disconfirmingPlans.length})
                </p>
                {disconfirmingPlans.length === 0 ? (
                  <p className="text-xs text-[var(--ws-muted)]">
                    No disconfirming queries match the current filter.
                  </p>
                ) : (
                  <ul className="space-y-2.5 text-xs">
                    {disconfirmingPlans.map(
                      (plan: ResearchQueryPlanItem, idx) => (
                        <li
                          key={plan.plan_id ?? `dis-${idx}`}
                          className="rounded-[var(--ws-radius-sm)] border border-[var(--ws-accent)]/30 bg-[var(--ws-accent-soft)]/45 p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-medium">
                              {plan.hypothesis_id}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--ws-muted)]">
                              {plan.target_adapters
                                .map(formatAdapterLabel)
                                .join(", ")}
                            </span>
                          </div>
                          <p className="mt-1 font-medium text-[var(--ws-ink)]">
                            {plan.query_text}
                          </p>
                          <p className="mt-1 text-[11px] text-[var(--ws-muted)]">
                            {plan.rationale}
                          </p>
                        </li>
                      ),
                    )}
                  </ul>
                )}
              </div>
            </div>

            {/* Compact Raw Evidence Candidate Cards */}
            <div>
              <p className="ws-label mb-3">
                Retrieved Evidence Candidates ({filteredCandidates.length})
              </p>
              {filteredCandidates.length === 0 ? (
                <div className="ws-glass-card p-5 text-xs text-[var(--ws-muted)]">
                  No evidence candidates match the current filter.
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {filteredCandidates.map((cand: EvidenceCandidateItem) => (
                    <article
                      key={cand.candidate_id}
                      className="ws-glass-card flex flex-col justify-between p-4 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="ws-pill font-mono text-[10px]">
                              {cand.hypothesis_id}
                            </span>
                            <span
                              className={`rounded-[var(--ws-radius-pill)] border px-2 py-0.5 font-mono text-[10px] uppercase ${getBranchBadgeClasses(cand.branch)}`}
                            >
                              {cand.branch}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-[var(--ws-muted)]">
                            {formatAdapterLabel(cand.source_type)}
                          </span>
                        </div>

                        <p className="mt-2 font-medium text-[var(--ws-ink)]">
                          {cand.source_name}
                        </p>
                        <p className="mt-1.5 line-clamp-4 leading-relaxed text-[var(--ws-muted)]">
                          {cand.excerpt}
                        </p>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ws-line)] pt-2.5 text-[11px]">
                        <span className="font-mono text-[var(--ws-muted)]">
                          {cand.locator}
                          {cand.duplicate_count > 1
                            ? ` · ${cand.duplicate_count}x`
                            : ""}
                        </span>
                        {isSafeExternalUrl(cand.canonical_url) ? (
                          <a
                            href={cand.canonical_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-[var(--ws-accent)] hover:underline"
                          >
                            Source ↗
                          </a>
                        ) : (
                          <span className="font-mono text-[var(--ws-muted)]">
                            {formatTimestamp(cand.captured_at)}
                          </span>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
