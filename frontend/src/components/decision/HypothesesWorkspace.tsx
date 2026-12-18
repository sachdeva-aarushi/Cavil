"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HypothesisBoard } from "@/components/decision/HypothesisBoard";
import { ResearchRunPanel } from "@/components/decision/ResearchRunPanel";
import {
  WorkspaceShell,
  type WorkspaceStatusPill,
} from "@/components/workspace/WorkspaceShell";
import {
  ApiClientError,
  deleteDecision,
  getDecision,
  listDecisionInvestigations,
  listDecisions,
  triggerInvestigationGate,
} from "@/lib/api/decisions";
import {
  listInvestigationResearchRuns,
  startResearchRun,
} from "@/lib/api/research";
import type {
  DecisionDetailResponse,
  DecisionSummaryItem,
  InvestigationResponse,
} from "@/types/decision";
import type { ResearchRunResponse } from "@/types/research";

interface HypothesesWorkspaceProps {
  decisionId: string;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "An unexpected error occurred.";
}

function deriveStatusPill(params: {
  detail: DecisionDetailResponse | null;
  investigation: InvestigationResponse | null;
  loading: boolean;
  error: string | null;
}): WorkspaceStatusPill {
  const { detail, investigation, loading, error } = params;
  if (loading) return { label: "Loading Hypotheses...", tone: "loading" };
  if (error && !detail) return { label: "API Unavailable", tone: "offline" };
  if (investigation) {
    return {
      label: `Hypotheses · ${investigation.status}`,
      tone: detail?.status === "confirmed" ? "confirmed" : "draft",
    };
  }
  if (detail?.status === "confirmed") {
    return { label: "Ready for Decomposition", tone: "confirmed" };
  }
  return { label: "Brief Unconfirmed", tone: "clarification" };
}

export function HypothesesWorkspace({ decisionId }: HypothesesWorkspaceProps) {
  const router = useRouter();

  const [decisions, setDecisions] = useState<DecisionSummaryItem[]>([]);
  const [decisionsLoading, setDecisionsLoading] = useState(true);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(
    null,
  );

  const [detail, setDetail] = useState<DecisionDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [investigation, setInvestigation] =
    useState<InvestigationResponse | null>(null);
  const [investigationLoading, setInvestigationLoading] = useState(true);
  const [investigationError, setInvestigationError] = useState<string | null>(
    null,
  );

  const [researchRun, setResearchRun] = useState<ResearchRunResponse | null>(
    null,
  );
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchStarting, setResearchStarting] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);

  const fetchDecisionList = useCallback(async () => {
    setDecisionsLoading(true);
    setDecisionsError(null);
    try {
      const res = await listDecisions();
      setDecisions(res.items);
    } catch (err) {
      setDecisionsError(getErrorMessage(err));
    } finally {
      setDecisionsLoading(false);
    }
  }, []);

  const fetchResearchRuns = useCallback(async (investigationId: string) => {
    setResearchLoading(true);
    setResearchError(null);
    try {
      const runs = await listInvestigationResearchRuns(investigationId);
      setResearchRun(runs.items[0] ?? null);
    } catch (err) {
      setResearchError(getErrorMessage(err));
    } finally {
      setResearchLoading(false);
    }
  }, []);

  const fetchStageData = useCallback(async () => {
    setDetailLoading(true);
    setInvestigationLoading(true);
    setDetailError(null);
    setInvestigationError(null);

    try {
      const [decisionData, invData] = await Promise.all([
        getDecision(decisionId),
        listDecisionInvestigations(decisionId),
      ]);
      setDetail(decisionData);
      const latest = invData.items[0] ?? null;
      setInvestigation(latest);
      if (latest) {
        void fetchResearchRuns(latest.investigation_id);
      } else {
        setResearchRun(null);
      }
    } catch (err) {
      const msg = getErrorMessage(err);
      setDetailError(msg);
      setInvestigationError(msg);
    } finally {
      setDetailLoading(false);
      setInvestigationLoading(false);
    }
  }, [decisionId, fetchResearchRuns]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [listRes, decisionRes, invRes] = await Promise.allSettled([
        listDecisions(),
        getDecision(decisionId),
        listDecisionInvestigations(decisionId),
      ]);
      if (cancelled) return;

      if (listRes.status === "fulfilled") {
        setDecisions(listRes.value.items);
        setDecisionsError(null);
      } else {
        setDecisionsError(getErrorMessage(listRes.reason));
      }
      setDecisionsLoading(false);

      if (decisionRes.status === "fulfilled") {
        setDetail(decisionRes.value);
        setDetailError(null);
      } else {
        setDetailError(getErrorMessage(decisionRes.reason));
      }
      setDetailLoading(false);

      if (invRes.status === "fulfilled") {
        const latest = invRes.value.items[0] ?? null;
        setInvestigation(latest);
        setInvestigationError(null);
        setInvestigationLoading(false);
        if (latest) {
          try {
            const runs = await listInvestigationResearchRuns(
              latest.investigation_id,
            );
            if (!cancelled) {
              setResearchRun(runs.items[0] ?? null);
              setResearchError(null);
            }
          } catch (err) {
            if (!cancelled) {
              setResearchError(getErrorMessage(err));
            }
          }
        } else {
          setResearchRun(null);
        }
      } else {
        setInvestigationError(getErrorMessage(invRes.reason));
        setInvestigationLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [decisionId]);

  const handleRunInterpretation = async () => {
    setInvestigationLoading(true);
    setInvestigationError(null);
    try {
      const created = await triggerInvestigationGate(decisionId);
      setInvestigation(created);
      void fetchResearchRuns(created.investigation_id);
    } catch (err) {
      setInvestigationError(getErrorMessage(err));
    } finally {
      setInvestigationLoading(false);
    }
  };

  const handleStartResearch = async () => {
    if (!investigation) return;
    setResearchStarting(true);
    setResearchError(null);
    try {
      const run = await startResearchRun(investigation.investigation_id, {});
      setResearchRun(run);
    } catch (err) {
      setResearchError(getErrorMessage(err));
    } finally {
      setResearchStarting(false);
    }
  };

  const handleDeleteDecision = async (id: string) => {
    setDeletingDecisionId(id);
    try {
      await deleteDecision(id);
      setDecisions((prev) => prev.filter((d) => d.decision_id !== id));
      if (id === decisionId) {
        router.push("/investigations");
      }
    } catch (err) {
      setInvestigationError(getErrorMessage(err));
    } finally {
      setDeletingDecisionId(null);
    }
  };

  const isConfirmed = detail?.status === "confirmed";
  const statusPill = deriveStatusPill({
    detail,
    investigation,
    loading: detailLoading || investigationLoading,
    error: detailError,
  });

  return (
    <WorkspaceShell
      activeDecisionId={decisionId}
      activeStage="hypotheses"
      statusPill={statusPill}
      researchGate={detail?.research_gate ?? null}
      decisions={decisions}
      decisionsLoading={decisionsLoading}
      decisionsError={decisionsError}
      deletingDecisionId={deletingDecisionId}
      onRetryDecisions={() => void fetchDecisionList()}
      onNewInvestigation={() => router.push("/chat")}
      onSelectDecision={(id) => router.push(`/decisions/${id}/hypotheses`)}
      onDeleteDecision={handleDeleteDecision}
    >
      <div className="mx-auto max-w-6xl space-y-6 pb-10">
        {!detailLoading && detail && !isConfirmed && (
          <div
            role="status"
            className="ws-glass-card flex flex-wrap items-center justify-between gap-3 border-[var(--ws-accent)]/40 p-4 text-xs"
          >
            <div>
              <p className="ws-label text-[var(--ws-accent-hover)]">
                Brief Confirmation Required
              </p>
              <p className="mt-1 text-[var(--ws-muted)]">
                Confirm the Decision Brief before generating hypotheses or
                running adversarial research.
              </p>
            </div>
            <Link href={`/decisions/${decisionId}`} className="ws-btn-primary">
              Return to Decision Brief →
            </Link>
          </div>
        )}

        <HypothesisBoard
          investigation={investigation}
          isLoading={investigationLoading}
          error={investigationError}
          isConfirmed={Boolean(isConfirmed)}
          onRunInterpretation={() => void handleRunInterpretation()}
          onRetry={() => void fetchStageData()}
          researchRunStatus={researchRun?.status ?? null}
        />

        {investigation && (
          <ResearchRunPanel
            investigationId={investigation.investigation_id}
            hypotheses={investigation.hypotheses}
            run={researchRun}
            isLoading={researchLoading}
            isStarting={researchStarting}
            error={researchError}
            onStartResearch={() => void handleStartResearch()}
            onRetry={() => void fetchResearchRuns(investigation.investigation_id)}
          />
        )}
      </div>
    </WorkspaceShell>
  );
}
