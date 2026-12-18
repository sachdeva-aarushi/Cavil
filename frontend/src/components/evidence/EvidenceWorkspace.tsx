"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ApiClientError,
  deleteDecision,
  getDecision,
  listDecisions,
} from "@/lib/api/decisions";
import {
  getEvidenceMatrix,
  reviewEvidenceItem,
  syncEvidenceMatrix,
  verifyEvidenceMatrix,
} from "@/lib/api/evidence";
import {
  WorkspaceShell,
  type WorkspaceStatusPill,
} from "@/components/workspace/WorkspaceShell";
import { EvidenceCard } from "@/components/evidence/EvidenceCard";
import type {
  DecisionDetailResponse,
  DecisionSummaryItem,
  OrdinalRiskLevel,
} from "@/types/decision";
import {
  REVIEW_STATUS_OPTIONS,
  SOURCE_TYPE_OPTIONS,
  formatReviewStatusLabel,
  formatSourceTypeLabel,
  type EvidenceBranch,
  type EvidenceItem,
  type EvidenceMatrixResponse,
  type EvidenceReviewPatchPayload,
  type HypothesisEvidenceGroup,
} from "@/types/evidence";

interface EvidenceWorkspaceProps {
  decisionId: string;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "An unexpected error occurred.";
}

function formatOrdinalRisk(level: OrdinalRiskLevel | null | undefined): string {
  if (!level) return "Unknown";
  return String(level)
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getRiskTagClasses(level: OrdinalRiskLevel | null | undefined): string {
  const normalized = String(level ?? "").toLowerCase();
  if (normalized === "high" || normalized === "irreversible") {
    return "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]";
  }
  if (normalized === "medium") {
    return "border-[var(--cavil-ink)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]";
  }
  return "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-muted)]";
}

function formatAdapterName(adapter: string): string {
  if (adapter === "ingested_url") return "Ingested URLs";
  return formatSourceTypeLabel(adapter);
}

function resolveGroupItems(
  group: HypothesisEvidenceGroup,
  matrix: EvidenceMatrixResponse,
): EvidenceItem[] {
  if (Array.isArray(group.items)) {
    return group.items;
  }
  if (Array.isArray(matrix.items)) {
    return matrix.items.filter(
      (item) => item.hypothesis_id === group.hypothesis_id,
    );
  }
  return [];
}

function collectAllItems(matrix: EvidenceMatrixResponse | null): EvidenceItem[] {
  if (!matrix) return [];
  if (Array.isArray(matrix.items) && matrix.items.length > 0) {
    return matrix.items;
  }
  const seen = new Set<string>();
  const collected: EvidenceItem[] = [];
  for (const group of matrix.hypothesis_groups) {
    for (const item of group.items ?? []) {
      if (!seen.has(item.evidence_id)) {
        seen.add(item.evidence_id);
        collected.push(item);
      }
    }
  }
  return collected;
}

function updateItemInMatrix(
  prev: EvidenceMatrixResponse,
  updated: EvidenceItem,
): EvidenceMatrixResponse {
  const nextGroups = prev.hypothesis_groups.map((group) => {
    if (!group.items) return group;
    const nextGroupItems = group.items.map((item) =>
      item.evidence_id === updated.evidence_id ? updated : item,
    );
    return {
      ...group,
      items: nextGroupItems,
      pending_count: nextGroupItems.filter((i) => i.review_status === "pending")
        .length,
      unresolved_count: nextGroupItems.filter(
        (i) => i.review_status === "unresolved",
      ).length,
    };
  });

  const nextTopItems = prev.items
    ? prev.items.map((item) =>
        item.evidence_id === updated.evidence_id ? updated : item,
      )
    : undefined;

  const tempMatrix: EvidenceMatrixResponse = {
    ...prev,
    hypothesis_groups: nextGroups,
    ...(nextTopItems ? { items: nextTopItems } : {}),
  };

  const allItems = collectAllItems(tempMatrix);
  const sourceTypeCounts: Record<string, number> = {};
  let supportingCount = 0;
  let disconfirmingCount = 0;
  let pendingCount = 0;
  let acceptedCount = 0;
  let rejectedCount = 0;
  let editedCount = 0;
  let unresolvedCount = 0;

  for (const item of allItems) {
    sourceTypeCounts[item.source_type] =
      (sourceTypeCounts[item.source_type] ?? 0) + 1;
    if (item.branch === "supporting") supportingCount += 1;
    if (item.branch === "disconfirming") disconfirmingCount += 1;
    if (item.review_status === "pending") pendingCount += 1;
    if (item.review_status === "accepted") acceptedCount += 1;
    if (item.review_status === "rejected") rejectedCount += 1;
    if (item.review_status === "edited") editedCount += 1;
    if (item.review_status === "unresolved") unresolvedCount += 1;
  }

  return {
    ...tempMatrix,
    summary: {
      ...prev.summary,
      total_items: allItems.length,
      supporting_branch_count: supportingCount,
      disconfirming_branch_count: disconfirmingCount,
      pending_count: pendingCount,
      accepted_count: acceptedCount,
      rejected_count: rejectedCount,
      edited_count: editedCount,
      unresolved_count: unresolvedCount,
      source_type_counts: sourceTypeCounts,
      by_source_type: sourceTypeCounts,
    },
  };
}

function deriveStatusPill(params: {
  loading: boolean;
  error: string | null;
  decision: DecisionDetailResponse | null;
  matrix: EvidenceMatrixResponse | null;
}): WorkspaceStatusPill {
  const { loading, error, decision, matrix } = params;

  if (loading) {
    return { label: "Loading Matrix...", tone: "loading" };
  }
  if (error && !matrix && !decision) {
    return { label: "API Unavailable", tone: "offline" };
  }
  const decisionStatus = matrix?.decision_status ?? decision?.status;
  if (decisionStatus && decisionStatus !== "confirmed") {
    return { label: "Confirmation Required", tone: "clarification" };
  }
  if (!matrix?.run_id) {
    return { label: "Awaiting Research Run", tone: "draft" };
  }
  if (matrix.run_status === "partial" || matrix.run_status === "failed") {
    return { label: `Evidence · ${matrix.run_status}`, tone: "draft" };
  }
  return { label: "Stage 04 · Evidence Matrix", tone: "confirmed" };
}

export function EvidenceWorkspace({ decisionId }: EvidenceWorkspaceProps) {
  const router = useRouter();

  const [decisions, setDecisions] = useState<DecisionSummaryItem[]>([]);
  const [decisionsLoading, setDecisionsLoading] = useState(true);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(
    null,
  );

  const [decision, setDecision] = useState<DecisionDetailResponse | null>(null);
  const [matrix, setMatrix] = useState<EvidenceMatrixResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [activeHypothesisTab, setActiveHypothesisTab] = useState<string>("all");
  const [sourceTypeFilter, setSourceTypeFilter] = useState<string>("all");
  const [reviewStatusFilter, setReviewStatusFilter] = useState<string>("all");
  const [branchFilter, setBranchFilter] = useState<"all" | EvidenceBranch>(
    "all",
  );

  const [savingByCard, setSavingByCard] = useState<Record<string, boolean>>({});
  const [errorByCard, setErrorByCard] = useState<Record<string, string | null>>(
    {},
  );

  const fetchDecisionsList = useCallback(async () => {
    setDecisionsLoading(true);
    setDecisionsError(null);
    try {
      const response = await listDecisions();
      setDecisions(response.items);
    } catch (err) {
      setDecisionsError(getErrorMessage(err));
    } finally {
      setDecisionsLoading(false);
    }
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSyncError(null);

    try {
      const [decisionResult, matrixResult] = await Promise.allSettled([
        getDecision(decisionId),
        getEvidenceMatrix(decisionId),
      ]);

      if (decisionResult.status === "fulfilled") {
        setDecision(decisionResult.value);
      }

      if (matrixResult.status === "fulfilled") {
        setMatrix(matrixResult.value);
      } else {
        if (
          decisionResult.status === "fulfilled" &&
          decisionResult.value.status !== "confirmed"
        ) {
          setMatrix(null);
        } else {
          setError(getErrorMessage(matrixResult.reason));
        }
      }
    } finally {
      setLoading(false);
    }
  }, [decisionId]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const response = await listDecisions();
        if (!cancelled) {
          setDecisions(response.items);
          setDecisionsError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setDecisionsError(getErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setDecisionsLoading(false);
        }
      }
    })();

    (async () => {
      try {
        const [decisionResult, matrixResult] = await Promise.allSettled([
          getDecision(decisionId),
          getEvidenceMatrix(decisionId),
        ]);
        if (cancelled) return;

        if (decisionResult.status === "fulfilled") {
          setDecision(decisionResult.value);
        }

        if (matrixResult.status === "fulfilled") {
          setMatrix(matrixResult.value);
          setError(null);
        } else if (
          decisionResult.status === "fulfilled" &&
          decisionResult.value.status !== "confirmed"
        ) {
          setMatrix(null);
          setError(null);
        } else {
          setError(getErrorMessage(matrixResult.reason));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [decisionId]);

  const handleSyncEvidence = async () => {
    setIsSyncing(true);
    setSyncError(null);
    try {
      const synced = await syncEvidenceMatrix(decisionId);
      setMatrix(synced);
      setError(null);
    } catch (err) {
      setSyncError(getErrorMessage(err));
    } finally {
      setIsSyncing(false);
    }
  };

  const handleVerifyEvidence = async () => {
    setIsVerifying(true);
    setVerifyError(null);
    try {
      const verified = await verifyEvidenceMatrix(
        decisionId,
        matrix?.run_id ?? undefined,
      );
      setMatrix(verified);
      setError(null);
    } catch (err) {
      setVerifyError(getErrorMessage(err));
    } finally {
      setIsVerifying(false);
    }
  };

  const handleReviewItem = async (
    evidenceId: string,
    payload: EvidenceReviewPatchPayload,
  ): Promise<boolean> => {
    setSavingByCard((prev) => ({ ...prev, [evidenceId]: true }));
    setErrorByCard((prev) => ({ ...prev, [evidenceId]: null }));

    try {
      const updated = await reviewEvidenceItem(evidenceId, payload);
      setMatrix((prev) => (prev ? updateItemInMatrix(prev, updated) : prev));
      return true;
    } catch (err) {
      setErrorByCard((prev) => ({
        ...prev,
        [evidenceId]: getErrorMessage(err),
      }));
      return false;
    } finally {
      setSavingByCard((prev) => ({ ...prev, [evidenceId]: false }));
    }
  };

  const handleDeleteDecision = async (targetDecisionId: string) => {
    setDeletingDecisionId(targetDecisionId);
    try {
      await deleteDecision(targetDecisionId);
      setDecisions((prev) =>
        prev.filter((item) => item.decision_id !== targetDecisionId),
      );
      if (targetDecisionId === decisionId) {
        router.push("/chat");
      }
    } finally {
      setDeletingDecisionId(null);
    }
  };

  const allItems = useMemo(() => collectAllItems(matrix), [matrix]);

  const sourceTypeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const fromSummary =
      matrix?.summary?.source_type_counts ?? matrix?.summary?.by_source_type;
    if (fromSummary && Object.keys(fromSummary).length > 0) {
      for (const [k, v] of Object.entries(fromSummary)) {
        counts[k] = v;
      }
      return counts;
    }
    for (const item of allItems) {
      counts[item.source_type] = (counts[item.source_type] ?? 0) + 1;
    }
    return counts;
  }, [matrix, allItems]);

  const reviewStatusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of allItems) {
      counts[item.review_status] = (counts[item.review_status] ?? 0) + 1;
    }
    return counts;
  }, [allItems]);

  const adjudicatedCount = useMemo(() => {
    if (!matrix?.summary) return 0;
    const s = matrix.summary;
    if (
      typeof s.accepted_count === "number" &&
      typeof s.rejected_count === "number" &&
      typeof s.edited_count === "number"
    ) {
      return s.accepted_count + s.rejected_count + s.edited_count;
    }
    return allItems.filter(
      (item) =>
        item.review_status === "accepted" ||
        item.review_status === "rejected" ||
        item.review_status === "edited",
    ).length;
  }, [matrix, allItems]);

  const failedAdapters = useMemo(() => {
    if (!matrix) return [];
    return matrix.adapter_statuses.filter(
      (a) =>
        a.status === "failed" ||
        a.status === "partial" ||
        Boolean(a.error_message),
    );
  }, [matrix]);

  const isPartialOrFailedRun =
    matrix?.run_status === "partial" ||
    matrix?.run_status === "failed" ||
    failedAdapters.length > 0;

  const hypothesisIds = useMemo(
    () => (matrix?.hypothesis_groups ?? []).map((g) => g.hypothesis_id),
    [matrix],
  );

  const effectiveHypothesisTab =
    activeHypothesisTab !== "all" &&
    hypothesisIds.includes(activeHypothesisTab)
      ? activeHypothesisTab
      : "all";

  const hasActiveFilters =
    effectiveHypothesisTab !== "all" ||
    sourceTypeFilter !== "all" ||
    reviewStatusFilter !== "all" ||
    branchFilter !== "all";

  const clearFilters = () => {
    setActiveHypothesisTab("all");
    setSourceTypeFilter("all");
    setReviewStatusFilter("all");
    setBranchFilter("all");
  };

  const visibleHypothesisGroups = useMemo(() => {
    if (!matrix) return [];
    const groups = matrix.hypothesis_groups
      .filter(
        (group) =>
          effectiveHypothesisTab === "all" ||
          group.hypothesis_id === effectiveHypothesisTab,
      )
      .map((group) => {
        const groupItems = resolveGroupItems(group, matrix);
        const filteredItems = groupItems.filter((item) => {
          const matchesSource =
            sourceTypeFilter === "all" || item.source_type === sourceTypeFilter;
          const matchesStatus =
            reviewStatusFilter === "all" ||
            item.review_status === reviewStatusFilter;
          const matchesBranch =
            branchFilter === "all" || item.branch === branchFilter;
          return matchesSource && matchesStatus && matchesBranch;
        });
        return {
          group,
          totalInGroup: groupItems.length,
          filteredItems,
        };
      });

    const compareAxis = (
      left: string | undefined,
      right: string | undefined,
      order: readonly string[],
    ) => {
      const rank = (value: string | undefined) => {
        if (!value) return order.length;
        const index = order.indexOf(value);
        return index < 0 ? order.length : index;
      };
      return rank(left) - rank(right);
    };

    return groups
      .sort((left, right) => {
        const leftPriority = left.group.priority_assessment;
        const rightPriority = right.group.priority_assessment;
        return (
          compareAxis(
            leftPriority?.impact_if_wrong,
            rightPriority?.impact_if_wrong,
            ["high", "medium", "low"],
          ) ||
          compareAxis(
            leftPriority?.evidence_sufficiency,
            rightPriority?.evidence_sufficiency,
            ["low", "medium", "high"],
          ) ||
          compareAxis(
            leftPriority?.ease_of_reversal,
            rightPriority?.ease_of_reversal,
            ["low", "medium", "high"],
          )
        );
      });
  }, [
    matrix,
    effectiveHypothesisTab,
    sourceTypeFilter,
    reviewStatusFilter,
    branchFilter,
  ]);

  const totalVisibleItems = useMemo(
    () =>
      visibleHypothesisGroups.reduce(
        (acc, entry) => acc + entry.filteredItems.length,
        0,
      ),
    [visibleHypothesisGroups],
  );

  const effectiveDecisionStatus =
    matrix?.decision_status ?? decision?.status ?? null;
  const effectiveResearchGate =
    decision?.research_gate ??
    (matrix?.decision_status === "confirmed"
      ? {
          research_unlocked: true,
          blocked_reason: null,
          next_stage: "hypothesis_decomposition" as const,
        }
      : null);

  const statusPill = deriveStatusPill({
    loading,
    error,
    decision,
    matrix,
  });

  const titleText =
    matrix?.decision_title || decision?.title || `Decision ${decisionId}`;

  return (
    <WorkspaceShell
      activeDecisionId={decisionId}
      activeStage="evidence_matrix"
      statusPill={statusPill}
      researchGate={effectiveResearchGate}
      decisions={decisions}
      decisionsLoading={decisionsLoading}
      decisionsError={decisionsError}
      deletingDecisionId={deletingDecisionId}
      onRetryDecisions={() => void fetchDecisionsList()}
      onNewInvestigation={() => router.push("/chat")}
      onSelectDecision={(id) => router.push(`/decisions/${id}`)}
      onDeleteDecision={handleDeleteDecision}
    >
      {/* State 1: Loading Skeleton */}
      {loading && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Loading evidence workspace"
          className="flex-1 bg-[var(--cavil-paper)] p-5 text-[var(--cavil-ink)] lg:p-8"
        >
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-6">
              <div className="h-3 w-44 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-line)] motion-safe:animate-pulse" />
              <div className="mt-3 h-7 w-2/3 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-paper)] motion-safe:animate-pulse" />
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className="h-24 rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4"
                >
                  <div className="h-2.5 w-24 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-dark-surface)] motion-safe:animate-pulse" />
                  <div className="mt-4 h-6 w-16 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-dark-surface)] motion-safe:animate-pulse" />
                </div>
              ))}
            </div>

            <div className="space-y-4">
              {[0, 1].map((slot) => (
                <div
                  key={slot}
                  className="h-52 rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5"
                >
                  <div className="h-4 w-48 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-paper)] motion-safe:animate-pulse" />
                  <div className="mt-4 h-16 w-full rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-paper)] motion-safe:animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* State 2: Fatal Load Error */}
      {!loading && error && !matrix && (
        <div className="flex flex-1 items-center justify-center bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]">
          <div
            role="alert"
            className="w-full max-w-lg rounded-[var(--cavil-radius-md)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] p-6"
          >
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-accent)]">
              Evidence Matrix Unavailable
            </p>
            <h1 className="font-editorial mt-2 text-2xl text-[var(--cavil-ink)]">
              Could not load evidence for {decisionId}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--cavil-muted)]">
              {error}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void loadWorkspaceData()}
                className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
              >
                Retry
              </button>
              <Link
                href={`/decisions/${decisionId}`}
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-4 py-2 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
              >
                ← Back to Decision Brief
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* State 3: Unconfirmed Gate State */}
      {!loading &&
        !error &&
        effectiveDecisionStatus &&
        effectiveDecisionStatus !== "confirmed" && (
          <div className="flex flex-1 items-center justify-center bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]">
            <div className="w-full max-w-xl rounded-[var(--cavil-radius-md)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] p-6 sm:p-8">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-accent)]">
                Stage 04 Gate · {decisionId}
              </p>
              <h1 className="font-editorial mt-2 text-2xl text-[var(--cavil-ink)] sm:text-3xl">
                Confirm your Decision Brief before reviewing evidence
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[var(--cavil-muted)]">
                {decision?.research_gate?.blocked_reason ||
                  "Evidence adjudication is locked until the Decision Brief is confirmed, hypotheses are decomposed, and bounded adversarial research has been executed."}
              </p>

              <div className="mt-5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-4 text-xs">
                <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
                  Current Brief Status
                </p>
                <p className="mt-1 font-medium text-[var(--cavil-ink)]">
                  {titleText} ({effectiveDecisionStatus.replace("_", " ")})
                </p>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link
                  href={`/decisions/${decisionId}`}
                  className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
                >
                  Review &amp; Confirm Decision Brief →
                </Link>
                <Link
                  href="/chat"
                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-4 py-2.5 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                >
                  All Investigations
                </Link>
              </div>
            </div>
          </div>
        )}

      {/* State 4 & 5: Confirmed Decision (Empty Run OR Active Evidence Matrix) */}
      {!loading &&
        matrix &&
        matrix.decision_status === "confirmed" && (
          <div className="flex flex-1 flex-col bg-[var(--cavil-paper)] text-[var(--cavil-ink)]">
            {/* Stage Header */}
            <header className="border-b border-[var(--cavil-line)] bg-[var(--cavil-white)] px-5 py-5 lg:px-8">
              <div className="mx-auto flex max-w-7xl flex-wrap items-start justify-between gap-4">
                <div className="max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
                      Stage 04 · Evidence Matrix &amp; Human Adjudication ·{" "}
                      {matrix.decision_id}
                    </p>
                    {matrix.run_id && (
                      <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[10px] text-[var(--cavil-ink)]">
                        Run {matrix.run_id}
                      </span>
                    )}
                  </div>
                  <h1 className="font-editorial mt-1.5 text-2xl text-[var(--cavil-ink)] sm:text-3xl">
                    {titleText}
                  </h1>
                  {decision?.brief.proposed_decision && (
                    <p className="mt-1.5 text-sm leading-relaxed text-[var(--cavil-muted)]">
                      {decision.brief.proposed_decision}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/decisions/${decisionId}`}
                    className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                  >
                    ← Stage 01–03: Brief &amp; Research
                  </Link>
                  <Link
                    href={`/decisions/${decisionId}/sources`}
                    className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                  >
                    Stage 02: Sources
                  </Link>
                  <Link
                    href={`/decisions/${decisionId}/experiment`}
                    className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-ink)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-dark-surface)]"
                  >
                    Stage 05: Experiment →
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleSyncEvidence()}
                    disabled={isSyncing}
                    className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
                  >
                    {isSyncing ? "Syncing..." : "Sync Latest Research"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleVerifyEvidence()}
                    disabled={isVerifying || !matrix.run_id}
                    className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
                  >
                    {isVerifying ? "Analysis in progress…" : "Verify Evidence"}
                  </button>
                </div>
              </div>
            </header>

            <div className="mx-auto w-full max-w-7xl space-y-6 p-5 lg:p-8">
              {/* Inline Error Banner (non-fatal refresh/sync errors) */}
              {(error || syncError || verifyError) && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] px-4 py-3 text-xs text-[var(--cavil-ink)]"
                >
                  <div>
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--cavil-accent)]">
                      Evidence Workspace Error
                    </p>
                    <p className="mt-0.5">{verifyError || syncError || error}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadWorkspaceData()}
                    className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Empty / No Research Run State */}
              {matrix.run_id === null ? (
                <section
                  aria-label="No research run found"
                  className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-6 sm:p-8"
                >
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
                    Stage 04 · Awaiting Retrieval
                  </p>
                  <h2 className="font-editorial mt-2 text-2xl text-[var(--cavil-ink)]">
                    No research run found yet
                  </h2>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--cavil-muted)]">
                    CAVIL has not executed an adversarial research run for{" "}
                    <span className="font-mono text-[var(--cavil-ink)]">
                      {decisionId}
                    </span>{" "}
                    yet. Run hypothesis decomposition and bounded
                    supporting/disconfirming retrieval first to populate the
                    evidence matrix. Missing evidence is always shown honestly
                    rather than fabricated.
                  </p>

                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <Link
                      href={`/decisions/${decisionId}#research-run`}
                      className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
                    >
                      Run Bounded Adversarial Research →
                    </Link>
                    <button
                      type="button"
                      onClick={() => void handleSyncEvidence()}
                      disabled={isSyncing}
                      className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-4 py-2.5 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
                    >
                      {isSyncing ? "Checking..." : "Check & Sync Again"}
                    </button>
                  </div>
                </section>
              ) : (
                <>
                  {/* Partial / Failed Research Warning Banner */}
                  {isPartialOrFailedRun && (
                    <section
                      role="alert"
                      aria-label="Partial or failed research warning"
                      className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] p-4 sm:p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--cavil-accent)]">
                          Research Coverage Warning · Run Status:{" "}
                          {matrix.run_status || "partial"}
                        </p>
                        <Link
                          href={`/decisions/${decisionId}#research-run`}
                          className="font-mono text-[11px] text-[var(--cavil-ink)] underline hover:text-[var(--cavil-accent)]"
                        >
                          Inspect Research Run →
                        </Link>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--cavil-ink)]">
                        {matrix.run_error?.message ||
                          "One or more retrieval adapters degraded or failed during this run. Do not treat missing evidence from unavailable sources as disconfirmation or validation."}
                      </p>

                      {failedAdapters.length > 0 && (
                        <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-[var(--cavil-ink)]">
                          {failedAdapters.map((adapter) => (
                            <li key={adapter.adapter}>
                              <span className="font-semibold">
                                {formatAdapterName(adapter.adapter)}
                              </span>{" "}
                              <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
                                ({adapter.status}
                                {adapter.error_code
                                  ? ` · ${adapter.error_code}`
                                  : ""}
                                )
                              </span>
                              :{" "}
                              {adapter.error_message ||
                                "Adapter did not complete within the bounded budget."}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}

                  {/* Pre-verification Scope Banner */}
                  <section
                    aria-label="Epistemic scope note"
                    className="flex items-start gap-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] px-4 py-3 text-xs text-[var(--cavil-ink)]"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 16 16"
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cavil-ink)]"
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
                    <div>
                      <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
                        Epistemic Scope · No Automated Viability Score
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        {matrix.scope_note ||
                          "Retrieved passages await CAVIL AI verification or founder adjudication. Model suggestions remain separate from human overrides and do not constitute factual proof or a 0-100 viability score."}
                      </p>
                    </div>
                  </section>

                  {/* 4 Solid Black Summary KPI Cards */}
                  <section aria-label="Evidence matrix summary">
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
                        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                          Retrieved Evidence
                        </p>
                        <p className="mt-2 font-mono text-2xl font-medium">
                          {matrix.summary.total_items}
                        </p>
                        <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                          Across supporting &amp; disconfirming queries
                        </p>
                      </div>

                      <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
                        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                          Branch Split
                        </p>
                        <p className="mt-2 font-mono text-xl font-medium">
                          {matrix.summary.supporting_branch_count} supporting /{" "}
                          {matrix.summary.disconfirming_branch_count}{" "}
                          disconfirming
                        </p>
                        <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                          Adversarial query-branch balance
                        </p>
                      </div>

                      <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
                        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                          Human Adjudicated
                        </p>
                        <p className="mt-2 font-mono text-2xl font-medium">
                          {adjudicatedCount} / {matrix.summary.total_items}
                        </p>
                        <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                          Accepted, rejected, or edited by founder
                        </p>
                      </div>

                      <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
                        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                          Needs Attention
                        </p>
                        <p className="mt-2 font-mono text-xl font-medium">
                          {matrix.summary.pending_count} pending ·{" "}
                          {matrix.summary.unresolved_count} unresolved
                        </p>
                        <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                          Remaining checkpoints for founder review
                        </p>
                      </div>
                    </div>
                  </section>

                  {/* Hypothesis Tab Bar */}
                  <section
                    aria-label="Hypothesis tabs"
                    className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-3.5"
                  >
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
                      Hypothesis Matrix View
                    </p>
                    <div
                      role="tablist"
                      aria-label="Filter by hypothesis"
                      className="mt-2.5 flex flex-wrap gap-2"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveHypothesisTab === "all"}
                        onClick={() => setActiveHypothesisTab("all")}
                        className={`inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] border px-3 py-1.5 font-mono text-xs transition-colors ${
                          effectiveHypothesisTab === "all"
                            ? "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]"
                            : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
                        }`}
                      >
                        <span>All Hypotheses</span>
                        <span className="opacity-85">({allItems.length})</span>
                      </button>

                      {matrix.hypothesis_groups.map((group) => {
                        const groupItems = resolveGroupItems(group, matrix);
                        const attentionCount = groupItems.filter(
                          (i) =>
                            i.review_status === "pending" ||
                            i.review_status === "unresolved",
                        ).length;
                        const active =
                          effectiveHypothesisTab === group.hypothesis_id;

                        return (
                          <button
                            key={group.hypothesis_id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() =>
                              setActiveHypothesisTab(group.hypothesis_id)
                            }
                            className={`inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] border px-3 py-1.5 font-mono text-xs transition-colors ${
                              active
                                ? "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]"
                                : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
                            }`}
                          >
                            <span>{group.hypothesis_id}</span>
                            <span className="opacity-85">
                              ({groupItems.length})
                            </span>
                            {attentionCount > 0 && (
                              <span
                                className={`rounded-[var(--cavil-radius-sm)] px-1.5 py-0.5 text-[10px] ${
                                  active
                                    ? "bg-[var(--cavil-black)] text-[var(--cavil-white)]"
                                    : "border border-[var(--cavil-accent)] text-[var(--cavil-accent)]"
                                }`}
                              >
                                {attentionCount} open
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Filter Controls */}
                  <section
                    aria-label="Evidence filters"
                    className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cavil-line)] pb-2.5">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--cavil-muted)]">
                        Filter Evidence Cards
                      </span>
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-accent)] underline hover:text-[var(--cavil-accent-hover)]"
                        >
                          Clear Filters
                        </button>
                      )}
                    </div>

                    <div className="mt-3 space-y-3">
                      {/* Source Type Filter */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                          Source Type:
                        </span>
                        <button
                          type="button"
                          onClick={() => setSourceTypeFilter("all")}
                          aria-pressed={sourceTypeFilter === "all"}
                          className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                            sourceTypeFilter === "all"
                              ? "border-[var(--cavil-black)] bg-[var(--cavil-black)] text-[var(--cavil-white)]"
                              : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
                          }`}
                        >
                          All ({allItems.length})
                        </button>
                        {SOURCE_TYPE_OPTIONS.map((opt) => {
                          const count = sourceTypeCounts[opt.value] ?? 0;
                          const active = sourceTypeFilter === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setSourceTypeFilter(opt.value)}
                              aria-pressed={active}
                              className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                active
                                  ? "border-[var(--cavil-black)] bg-[var(--cavil-black)] text-[var(--cavil-white)]"
                                  : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
                              }`}
                            >
                              {opt.label} ({count})
                            </button>
                          );
                        })}
                      </div>

                      {/* Review Status Filter */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                          Review Status:
                        </span>
                        <button
                          type="button"
                          onClick={() => setReviewStatusFilter("all")}
                          aria-pressed={reviewStatusFilter === "all"}
                          className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                            reviewStatusFilter === "all"
                              ? "border-[var(--cavil-black)] bg-[var(--cavil-black)] text-[var(--cavil-white)]"
                              : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
                          }`}
                        >
                          All ({allItems.length})
                        </button>
                        {REVIEW_STATUS_OPTIONS.map((opt) => {
                          const count = reviewStatusCounts[opt.value] ?? 0;
                          const active = reviewStatusFilter === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setReviewStatusFilter(opt.value)}
                              aria-pressed={active}
                              className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                active
                                  ? "border-[var(--cavil-black)] bg-[var(--cavil-black)] text-[var(--cavil-white)]"
                                  : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
                              }`}
                            >
                              {formatReviewStatusLabel(opt.value)} ({count})
                            </button>
                          );
                        })}
                      </div>

                      {/* Query Branch Filter */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                          Query Branch:
                        </span>
                        {(
                          [
                            { value: "all", label: "All" },
                            { value: "supporting", label: "Supporting" },
                            { value: "disconfirming", label: "Disconfirming" },
                          ] as const
                        ).map((opt) => {
                          const active = branchFilter === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setBranchFilter(opt.value)}
                              aria-pressed={active}
                              className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                active
                                  ? "border-[var(--cavil-black)] bg-[var(--cavil-black)] text-[var(--cavil-white)]"
                                  : "border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)] hover:border-[var(--cavil-ink)]"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>

                  {/* Filtered Empty State */}
                  {totalVisibleItems === 0 && allItems.length > 0 && (
                    <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-6 text-center">
                      <p className="text-sm font-medium text-[var(--cavil-ink)]">
                        No evidence cards match the active filters.
                      </p>
                      <p className="mt-1 text-xs text-[var(--cavil-muted)]">
                        {allItems.length} evidence item
                        {allItems.length === 1 ? "" : "s"} hidden by current
                        hypothesis, source type, review status, or query branch
                        filters.
                      </p>
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="mt-4 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
                      >
                        Clear Filters
                      </button>
                    </div>
                  )}

                  {/* Hypothesis Sections */}
                  <aside
                    aria-label="Hypothesis ordering"
                    className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-4 py-3 text-xs leading-relaxed text-[var(--cavil-muted)]"
                  >
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-ink)]">
                      Assumption order · lexicographic, not a composite score
                    </span>
                    <p className="mt-1">
                      Impact if wrong: high first; evidence sufficiency: low
                      first; ease of reversal: low first. Exact ties retain
                      their incoming order. Hypotheses without a priority
                      assessment follow assessed hypotheses.
                    </p>
                  </aside>
                  {visibleHypothesisGroups.length === 0 ? (
                    <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-6 text-center text-xs text-[var(--cavil-muted)]">
                      No hypothesis groups were returned for this research run.
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {visibleHypothesisGroups.map(
                        ({ group, totalInGroup, filteredItems }) => {
                          const impact =
                            group.impact_if_false ??
                            null;
                          const uncertainty =
                            group.evidence_uncertainty ??
                            null;
                          const reversibility =
                            group.reversibility ??
                            null;
                          const priority = group.priority_assessment ?? null;
                          const priorityRationale = priority?.reason ?? null;

                          const supportingItems = filteredItems.filter(
                            (item) => item.branch === "supporting",
                          );
                          const disconfirmingItems = filteredItems.filter(
                            (item) => item.branch === "disconfirming",
                          );
                          const otherItems = filteredItems.filter(
                            (item) =>
                              item.branch !== "supporting" &&
                              item.branch !== "disconfirming",
                          );

                          return (
                            <section
                              key={group.hypothesis_id}
                              aria-label={`Evidence for ${group.hypothesis_id}`}
                              className="overflow-hidden rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)]"
                            >
                              {/* Hypothesis Group Header */}
                              <div className="border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-5">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                  <div className="max-w-3xl space-y-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-black)] px-2.5 py-0.5 font-mono text-xs font-medium text-[var(--cavil-white)]">
                                        {group.hypothesis_id}
                                      </span>
                                      <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
                                        {filteredItems.length} shown of{" "}
                                        {totalInGroup} items
                                      </span>
                                    </div>
                                    <h2 className="font-serif text-xl font-normal leading-snug text-[var(--cavil-ink)]">
                                      {group.statement}
                                    </h2>
                                    <p className="text-xs leading-relaxed text-[var(--cavil-ink)]">
                                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                        Falsifier:{" "}
                                      </span>
                                      {group.falsifier}
                                    </p>
                                  </div>

                                  {/* Ordinal Risk Tags (No percentages) */}
                                  <div className="flex flex-wrap gap-1.5">
                                    <span
                                      className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(impact)}`}
                                    >
                                      Impact if false:{" "}
                                      {formatOrdinalRisk(impact)}
                                    </span>
                                    <span
                                      className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(uncertainty)}`}
                                    >
                                      Uncertainty:{" "}
                                      {formatOrdinalRisk(uncertainty)}
                                    </span>
                                    <span
                                      className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider ${getRiskTagClasses(reversibility)}`}
                                    >
                                      Reversibility:{" "}
                                      {formatOrdinalRisk(reversibility)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              {(priority || priorityRationale) && (
                                <div className="border-b border-[var(--cavil-line)] bg-[var(--cavil-white)] px-5 py-3">
                                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-muted)]">
                                    Transparent Priority Assessment
                                  </p>
                                  {priority && (
                                    <dl className="mt-2 grid gap-2 text-[11px] sm:grid-cols-3">
                                      <div>
                                        <dt className="text-[var(--cavil-muted)]">Impact if wrong</dt>
                                        <dd className="mt-0.5 font-mono uppercase text-[var(--cavil-ink)]">{priority.impact_if_wrong}</dd>
                                      </div>
                                      <div>
                                        <dt className="text-[var(--cavil-muted)]">Evidence sufficiency</dt>
                                        <dd className="mt-0.5 font-mono uppercase text-[var(--cavil-ink)]">{priority.evidence_sufficiency}</dd>
                                      </div>
                                      <div>
                                        <dt className="text-[var(--cavil-muted)]">Ease of reversal</dt>
                                        <dd className="mt-0.5 font-mono uppercase text-[var(--cavil-ink)]">{priority.ease_of_reversal}</dd>
                                      </div>
                                    </dl>
                                  )}
                                  {priorityRationale && (
                                    <p className="mt-2 text-xs leading-relaxed text-[var(--cavil-ink)]">{priorityRationale}</p>
                                  )}
                                </div>
                              )}

                              {/* Grouped Supporting vs Disconfirming Evidence */}
                              <div className="space-y-6 p-5">
                                {filteredItems.length === 0 ? (
                                  <p className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-4 py-5 text-center text-xs text-[var(--cavil-muted)]">
                                    {totalInGroup === 0
                                      ? `No evidence was retrieved for ${group.hypothesis_id} in this run.`
                                      : `No evidence items for ${group.hypothesis_id} match the active filters.`}
                                  </p>
                                ) : (
                                  <>
                                    {(branchFilter === "all" ||
                                      branchFilter === "supporting") && (
                                      <div className="space-y-3">
                                        <div className="flex items-center justify-between border-b border-[var(--cavil-line)] pb-2">
                                          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-ink)]">
                                            Supporting Query Branch (
                                            {supportingItems.length})
                                          </h3>
                                          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                            Support-seeking retrieval
                                          </span>
                                        </div>
                                        {supportingItems.length === 0 ? (
                                          <p className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-3.5 py-3 text-xs text-[var(--cavil-muted)]">
                                            No supporting-branch evidence items
                                            for {group.hypothesis_id} under the
                                            current filter.
                                          </p>
                                        ) : (
                                          <div className="space-y-4">
                                            {supportingItems.map((item) => (
                                              <EvidenceCard
                                                key={item.evidence_id}
                                                item={item}
                                                isSaving={Boolean(
                                                  savingByCard[
                                                    item.evidence_id
                                                  ],
                                                )}
                                                error={
                                                  errorByCard[
                                                    item.evidence_id
                                                  ] ?? null
                                                }
                                                onReview={handleReviewItem}
                                                onDismissError={(id) =>
                                                  setErrorByCard((prev) => ({
                                                    ...prev,
                                                    [id]: null,
                                                  }))
                                                }
                                              />
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {(branchFilter === "all" ||
                                      branchFilter === "disconfirming") && (
                                      <div className="space-y-3">
                                        <div className="flex items-center justify-between border-b border-[var(--cavil-line)] pb-2">
                                          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--cavil-accent)]">
                                            Disconfirming Query Branch (
                                            {disconfirmingItems.length})
                                          </h3>
                                          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                                            Falsification-seeking retrieval
                                          </span>
                                        </div>
                                        {disconfirmingItems.length === 0 ? (
                                          <p className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-3.5 py-3 text-xs text-[var(--cavil-muted)]">
                                            No disconfirming-branch evidence
                                            items for {group.hypothesis_id}{" "}
                                            under the current filter. Missing
                                            counter-evidence is not
                                            confirmation.
                                          </p>
                                        ) : (
                                          <div className="space-y-4">
                                            {disconfirmingItems.map((item) => (
                                              <EvidenceCard
                                                key={item.evidence_id}
                                                item={item}
                                                isSaving={Boolean(
                                                  savingByCard[
                                                    item.evidence_id
                                                  ],
                                                )}
                                                error={
                                                  errorByCard[
                                                    item.evidence_id
                                                  ] ?? null
                                                }
                                                onReview={handleReviewItem}
                                                onDismissError={(id) =>
                                                  setErrorByCard((prev) => ({
                                                    ...prev,
                                                    [id]: null,
                                                  }))
                                                }
                                              />
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {otherItems.length > 0 && (
                                      <div className="space-y-4">
                                        {otherItems.map((item) => (
                                          <EvidenceCard
                                            key={item.evidence_id}
                                            item={item}
                                            isSaving={Boolean(
                                              savingByCard[item.evidence_id],
                                            )}
                                            error={
                                              errorByCard[item.evidence_id] ??
                                              null
                                            }
                                            onReview={handleReviewItem}
                                            onDismissError={(id) =>
                                              setErrorByCard((prev) => ({
                                                ...prev,
                                                [id]: null,
                                              }))
                                            }
                                          />
                                        ))}
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            </section>
                          );
                        },
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
    </WorkspaceShell>
  );
}
