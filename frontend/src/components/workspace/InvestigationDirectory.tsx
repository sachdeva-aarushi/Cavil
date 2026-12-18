"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  WorkspaceShell,
  type WorkspaceStageKey,
  type WorkspaceStatusPill,
} from "@/components/workspace/WorkspaceShell";
import { ApiClientError, deleteDecision, listDecisions } from "@/lib/api/decisions";
import type { DecisionStatus, DecisionSummaryItem } from "@/types/decision";

export type DirectoryMode = "investigations" | "evidence" | "experiments";

interface InvestigationDirectoryProps {
  mode: DirectoryMode;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "An unexpected error occurred.";
}

function getModeCopy(mode: DirectoryMode): {
  eyebrow: string;
  title: string;
  subtitle: string;
  stage: WorkspaceStageKey;
  ctaLabel: string;
  buildHref: (id: string) => string;
} {
  switch (mode) {
    case "evidence":
      return {
        eyebrow: "Directory · Evidence Library",
        title: "Evidence Matrices by Investigation",
        subtitle:
          "Select an investigation to review claim-level supporting and contradicting evidence, source quality dimensions, and human overrides.",
        stage: "evidence_matrix",
        ctaLabel: "Open Evidence Matrix →",
        buildHref: (id) => `/decisions/${id}/evidence`,
      };
    case "experiments":
      return {
        eyebrow: "Directory · Experiments",
        title: "Compiled Experiments by Investigation",
        subtitle:
          "Select an investigation to inspect, edit, approve, or export its measurable pre-commitment experiment.",
        stage: "experiment",
        ctaLabel: "Open Experiment →",
        buildHref: (id) => `/decisions/${id}/experiment`,
      };
    case "investigations":
    default:
      return {
        eyebrow: "Directory · Investigations",
        title: "Saved Decision Investigations",
        subtitle:
          "Browse all saved product-decision briefs, check confirmation status, or jump back into any active investigation.",
        stage: "decision_brief",
        ctaLabel: "Open Decision Brief →",
        buildHref: (id) => `/decisions/${id}`,
      };
  }
}

function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatStatusBadge(status: DecisionStatus | string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "confirmed":
      return {
        label: "Confirmed",
        className:
          "border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]",
      };
    case "needs_clarification":
      return {
        label: "Needs Clarification",
        className:
          "border-[var(--ws-line-strong)] bg-white/85 text-[var(--ws-ink)]",
      };
    case "draft":
    default:
      return {
        label: "Draft",
        className:
          "border-[var(--ws-line)] bg-[var(--ws-glass-subtle)] text-[var(--ws-muted)]",
      };
  }
}

export function InvestigationDirectory({ mode }: InvestigationDirectoryProps) {
  const router = useRouter();
  const copy = getModeCopy(mode);

  const [decisions, setDecisions] = useState<DecisionSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(
    null,
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | DecisionStatus>(
    "all",
  );

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listDecisions();
      setDecisions(res.items);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await listDecisions();
        if (!cancelled) {
          setDecisions(res.items);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(getErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDeleteDecision = async (decisionId: string) => {
    setDeletingDecisionId(decisionId);
    try {
      await deleteDecision(decisionId);
      setDecisions((prev) =>
        prev.filter((item) => item.decision_id !== decisionId),
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setDeletingDecisionId(null);
    }
  };

  const filteredDecisions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return decisions.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.decision_id.toLowerCase().includes(q)
      );
    });
  }, [decisions, searchQuery, statusFilter]);

  const statusPill: WorkspaceStatusPill = loading
    ? { label: "Loading Directory...", tone: "loading" }
    : error
      ? { label: "API Unavailable", tone: "offline" }
      : { label: `${decisions.length} Saved`, tone: "idle" };

  return (
    <WorkspaceShell
      activeDecisionId={null}
      activeStage={copy.stage}
      statusPill={statusPill}
      researchGate={null}
      decisions={decisions}
      decisionsLoading={loading}
      decisionsError={error}
      deletingDecisionId={deletingDecisionId}
      onRetryDecisions={() => void fetchList()}
      onNewInvestigation={() => router.push("/chat")}
      onSelectDecision={(id) => router.push(copy.buildHref(id))}
      onDeleteDecision={handleDeleteDecision}
    >
      <div className="mx-auto max-w-5xl space-y-6 pb-10">
        {/* Header Card */}
        <section className="ws-glass-panel p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="ws-label">{copy.eyebrow}</p>
              <h1 className="ws-display mt-2 text-2xl sm:text-3xl">
                {copy.title}
              </h1>
              <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[var(--ws-muted)]">
                {copy.subtitle}
              </p>
            </div>

            <Link href="/chat" className="ws-btn-primary shrink-0">
              + New Investigation
            </Link>
          </div>

          {/* Search & Status Filter */}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <div className="min-w-[220px] flex-1">
              <label htmlFor="directory-search" className="sr-only">
                Search investigations
              </label>
              <input
                id="directory-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title or decision ID..."
                className="ws-neu-inset w-full px-3.5 py-2 text-xs text-[var(--ws-ink)] placeholder:text-[var(--ws-muted)] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="directory-status-filter" className="ws-label">
                Status
              </label>
              <select
                id="directory-status-filter"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "all" | DecisionStatus)
                }
                className="ws-pill cursor-pointer text-xs focus:outline-none"
              >
                <option value="all">All statuses</option>
                <option value="confirmed">Confirmed</option>
                <option value="needs_clarification">Needs Clarification</option>
                <option value="draft">Draft</option>
              </select>
            </div>
          </div>
        </section>

        {/* Directory Listing */}
        {loading ? (
          <div className="ws-glass-card flex items-center justify-center p-12">
            <p className="ws-label">Loading saved investigations...</p>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="ws-glass-card space-y-3 p-6 text-xs text-[var(--ws-ink)]"
          >
            <p className="ws-label text-[var(--ws-accent-hover)]">
              Could not load directory
            </p>
            <p className="text-[var(--ws-muted)]">{error}</p>
            <button
              type="button"
              onClick={() => void fetchList()}
              className="ws-btn-secondary"
            >
              Retry
            </button>
          </div>
        ) : filteredDecisions.length === 0 ? (
          <div className="ws-glass-card flex flex-col items-center justify-center p-10 text-center">
            <p className="ws-display text-xl">
              {decisions.length === 0
                ? "No investigations saved yet"
                : "No matching investigations"}
            </p>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--ws-muted)]">
              {decisions.length === 0
                ? "Start a new product-decision investigation in Talk to CAVIL to build your first Decision Brief."
                : "Try clearing your search query or switching the status filter."}
            </p>
            <Link href="/chat" className="ws-btn-primary mt-4">
              Talk to CAVIL →
            </Link>
          </div>
        ) : (
          <div className="grid gap-3.5 md:grid-cols-2">
            {filteredDecisions.map((item) => {
              const badge = formatStatusBadge(item.status);
              return (
                <article
                  key={item.decision_id}
                  className="ws-glass-card flex flex-col justify-between p-4 sm:p-5"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[var(--ws-muted)]">
                        {item.decision_id}
                      </span>
                      <span
                        className={`rounded-[var(--ws-radius-pill)] border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <h2 className="ws-display mt-2.5 text-lg leading-snug text-[var(--ws-ink)]">
                      {item.title}
                    </h2>

                    <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-[var(--ws-muted)]">
                      <span>Updated {formatDate(item.updated_at)}</span>
                      {item.missing_required_count > 0 && (
                        <span>
                          · {item.missing_required_count} required{" "}
                          {item.missing_required_count === 1 ? "gap" : "gaps"}
                        </span>
                      )}
                      {item.research_unlocked && <span>· Research unlocked</span>}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--ws-line)] pt-3">
                    <Link
                      href={`/decisions/${item.decision_id}`}
                      className="font-mono text-[11px] text-[var(--ws-muted)] hover:text-[var(--ws-ink)]"
                    >
                      Brief
                    </Link>

                    <Link
                      href={copy.buildHref(item.decision_id)}
                      className="ws-btn-secondary px-3 py-1.5 text-xs"
                    >
                      {copy.ctaLabel}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
