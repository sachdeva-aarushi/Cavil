"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ApiClientError,
  deleteDecision,
  getDecision,
  listDecisions,
} from "@/lib/api/decisions";
import {
  deleteSource,
  getSourceDetail,
  listDecisionSources,
  loadSyntheticDemoSources,
  retrySource,
} from "@/lib/api/sources";
import {
  WorkspaceShell,
  type WorkspaceStatusPill,
} from "@/components/workspace/WorkspaceShell";
import { CsvIngestionPanel } from "@/components/sources/CsvIngestionPanel";
import { UrlIngestionPanel } from "@/components/sources/UrlIngestionPanel";
import { SourceListAndInspector } from "@/components/sources/SourceListAndInspector";
import type {
  DecisionDetailResponse,
  DecisionSummaryItem,
} from "@/types/decision";
import type {
  SourceDetailResponse,
  SourceListResponse,
} from "@/types/source";

interface EvidenceIngestionWorkspaceProps {
  decisionId: string;
}

const ROWS_LIMIT = 100;

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "An unexpected error occurred.";
}

function deriveStatusPill(params: {
  decision: DecisionDetailResponse | null;
  decisionLoading: boolean;
  decisionError: string | null;
  sourcesData: SourceListResponse | null;
}): WorkspaceStatusPill {
  const { decision, decisionLoading, decisionError, sourcesData } = params;

  if (decisionLoading) {
    return { label: "Loading Workspace...", tone: "loading" };
  }
  if (decisionError && !decision) {
    return { label: "API Unavailable", tone: "offline" };
  }
  if (!decision) {
    return { label: "Evidence Intake", tone: "idle" };
  }
  if (decision.status !== "confirmed") {
    return { label: "Confirmation Required", tone: "clarification" };
  }
  if (sourcesData && sourcesData.failed_url_count > 0) {
    return { label: "Evidence · Partial", tone: "draft" };
  }
  return { label: "Stage 02 · Evidence", tone: "confirmed" };
}

function deriveReadinessLabel(sourcesData: SourceListResponse | null): {
  value: string;
  detail: string;
} {
  if (!sourcesData) {
    return {
      value: "Awaiting Sources",
      detail: "Ingest CSVs or public URLs to begin",
    };
  }

  const { csv_count, fetched_url_count, failed_url_count } = sourcesData;

  if (failed_url_count > 0) {
    return {
      value: "Partial · Failed URLs",
      detail: `${failed_url_count} URL fetch${failed_url_count === 1 ? "" : "es"} need retry or inspection`,
    };
  }
  if (csv_count > 0 && fetched_url_count > 0) {
    return {
      value: "Internal + External Ready",
      detail: "Both internal CSV and external URL sources ingested",
    };
  }
  if (csv_count > 0) {
    return {
      value: "Internal CSVs Ready",
      detail: "Add at least one public URL for external evidence",
    };
  }
  if (fetched_url_count > 0) {
    return {
      value: "Public URLs Ready",
      detail: "Add internal CSVs or synthetic demo data",
    };
  }
  return {
    value: "Awaiting Sources",
    detail: "No internal CSVs or public URLs ingested yet",
  };
}

export function EvidenceIngestionWorkspace({
  decisionId,
}: EvidenceIngestionWorkspaceProps) {
  const router = useRouter();

  const [decisions, setDecisions] = useState<DecisionSummaryItem[]>([]);
  const [decisionsLoading, setDecisionsLoading] = useState(true);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(
    null,
  );

  const [decision, setDecision] = useState<DecisionDetailResponse | null>(null);
  const [decisionLoading, setDecisionLoading] = useState(true);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const [sourcesData, setSourcesData] = useState<SourceListResponse | null>(
    null,
  );
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState<string | null>(null);

  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [demoSuccess, setDemoSuccess] = useState<string | null>(null);

  const [inspectedSourceId, setInspectedSourceId] = useState<string | null>(
    null,
  );
  const [inspectedDetail, setInspectedDetail] =
    useState<SourceDetailResponse | null>(null);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [inspectorError, setInspectorError] = useState<string | null>(null);
  const [rowsOffset, setRowsOffset] = useState(0);

  const [retryingSourceId, setRetryingSourceId] = useState<string | null>(null);
  const [deletingSourceId, setDeletingSourceId] = useState<string | null>(null);
  const [sourceActionError, setSourceActionError] = useState<string | null>(
    null,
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

  const fetchSourcesList = useCallback(async () => {
    setSourcesLoading(true);
    setSourcesError(null);
    try {
      const response = await listDecisionSources(decisionId);
      setSourcesData(response);
    } catch (err) {
      setSourcesError(getErrorMessage(err));
    } finally {
      setSourcesLoading(false);
    }
  }, [decisionId]);

  const loadWorkspaceData = useCallback(async () => {
    setDecisionLoading(true);
    setDecisionError(null);
    try {
      const detail = await getDecision(decisionId);
      setDecision(detail);
      if (detail.status === "confirmed") {
        await fetchSourcesList();
      } else {
        setSourcesData(null);
      }
    } catch (err) {
      setDecision(null);
      setDecisionError(getErrorMessage(err));
    } finally {
      setDecisionLoading(false);
    }
  }, [decisionId, fetchSourcesList]);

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
        const detail = await getDecision(decisionId);
        if (cancelled) return;
        setDecision(detail);
        setDecisionError(null);
        if (detail.status === "confirmed") {
          try {
            const srcResp = await listDecisionSources(decisionId);
            if (!cancelled) {
              setSourcesData(srcResp);
              setSourcesError(null);
            }
          } catch (err) {
            if (!cancelled) {
              setSourcesError(getErrorMessage(err));
            }
          }
        } else {
          setSourcesData(null);
        }
      } catch (err) {
        if (!cancelled) {
          setDecision(null);
          setDecisionError(getErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setDecisionLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [decisionId]);

  const handleInspectSource = useCallback(
    async (sourceId: string, offset = 0) => {
      setInspectedSourceId(sourceId);
      setRowsOffset(offset);
      setInspectorLoading(true);
      setInspectorError(null);

      try {
        const detail = await getSourceDetail(sourceId, {
          rows_limit: ROWS_LIMIT,
          rows_offset: offset,
        });
        setInspectedDetail(detail);
      } catch (err) {
        setInspectedDetail(null);
        setInspectorError(getErrorMessage(err));
      } finally {
        setInspectorLoading(false);
      }
    },
    [],
  );

  const handleSourceIngested = useCallback(
    async (source: SourceDetailResponse) => {
      await fetchSourcesList();
      setInspectedSourceId(source.source_id);
      setRowsOffset(0);
      await handleInspectSource(source.source_id, 0);
    },
    [fetchSourcesList, handleInspectSource],
  );

  const handleLoadSyntheticDemo = async () => {
    setIsLoadingDemo(true);
    setDemoError(null);
    setDemoSuccess(null);

    try {
      const result = await loadSyntheticDemoSources(decisionId);
      setSourcesData(result);
      setDemoSuccess(
        `Loaded ${result.csv_count} synthetic Northstar CSV dataset${result.csv_count === 1 ? "" : "s"} (${result.total_rows} rows). Labelled SYNTHETIC DEMO DATA.`,
      );
      if (result.items.length > 0 && !inspectedSourceId) {
        void handleInspectSource(result.items[0].source_id, 0);
      }
    } catch (err) {
      setDemoError(getErrorMessage(err));
    } finally {
      setIsLoadingDemo(false);
    }
  };

  const handleRetrySource = async (sourceId: string) => {
    setRetryingSourceId(sourceId);
    setSourceActionError(null);
    try {
      const updated = await retrySource(sourceId);
      await fetchSourcesList();
      if (inspectedSourceId === sourceId) {
        setInspectedDetail(updated);
      }
    } catch (err) {
      setSourceActionError(getErrorMessage(err));
    } finally {
      setRetryingSourceId(null);
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    setDeletingSourceId(sourceId);
    setSourceActionError(null);
    try {
      await deleteSource(sourceId);
      if (inspectedSourceId === sourceId) {
        setInspectedSourceId(null);
        setInspectedDetail(null);
        setInspectorError(null);
      }
      await fetchSourcesList();
    } catch (err) {
      setSourceActionError(getErrorMessage(err));
    } finally {
      setDeletingSourceId(null);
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

  const statusPill = deriveStatusPill({
    decision,
    decisionLoading,
    decisionError,
    sourcesData,
  });

  const csvCount = sourcesData?.csv_count ?? 0;
  const totalRows = sourcesData?.total_rows ?? 0;
  const fetchedUrlCount = sourcesData?.fetched_url_count ?? 0;
  const failedUrlCount = sourcesData?.failed_url_count ?? 0;
  const readiness = deriveReadinessLabel(sourcesData);

  return (
    <WorkspaceShell
      activeDecisionId={decisionId}
      activeStage="evidence_intake"
      statusPill={statusPill}
      researchGate={decision?.research_gate ?? null}
      decisions={decisions}
      decisionsLoading={decisionsLoading}
      decisionsError={decisionsError}
      deletingDecisionId={deletingDecisionId}
      onRetryDecisions={() => void fetchDecisionsList()}
      onNewInvestigation={() => router.push("/chat")}
      onSelectDecision={(id) => router.push(`/decisions/${id}`)}
      onDeleteDecision={handleDeleteDecision}
    >
      {/* Loading State */}
      {decisionLoading && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-1 items-center justify-center bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]"
        >
          <div className="w-full max-w-md rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-6 text-center">
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-accent)]">
              Loading Stage 02 · Evidence Intake
            </p>
            <p className="mt-2 font-mono text-sm text-[var(--cavil-ink)]">
              {decisionId}
            </p>
            <p className="mt-1 text-xs text-[var(--cavil-muted)]">
              Verifying brief confirmation gate and loading ingested sources...
            </p>
          </div>
        </div>
      )}

      {/* Error Loading Decision */}
      {!decisionLoading && decisionError && (
        <div className="flex flex-1 items-center justify-center bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]">
          <div
            role="alert"
            className="w-full max-w-lg rounded-[var(--cavil-radius-md)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] p-6"
          >
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-accent)]">
              Investigation Unavailable
            </p>
            <h1 className="font-editorial mt-2 text-2xl text-[var(--cavil-ink)]">
              Could not load {decisionId}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--cavil-muted)]">
              {decisionError}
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
                href="/chat"
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-4 py-2 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
              >
                Return to Chat
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Gate Blocked State */}
      {!decisionLoading && !decisionError && decision && decision.status !== "confirmed" && (
        <div className="flex flex-1 items-center justify-center bg-[var(--cavil-paper)] p-6 text-[var(--cavil-ink)]">
          <div className="w-full max-w-xl rounded-[var(--cavil-radius-md)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] p-6 sm:p-8">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-accent)]">
              Stage 02 Gate · {decision.decision_id}
            </p>
            <h1 className="font-editorial mt-2 text-2xl text-[var(--cavil-ink)] sm:text-3xl">
              Decision Brief must be confirmed before ingesting evidence
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[var(--cavil-muted)]">
              {decision.research_gate.blocked_reason ||
                "Review the structured Decision Brief, fill any required missing context, and confirm the brief before uploading internal CSVs or fetching external public URLs."}
            </p>

            <div className="mt-5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] p-4 text-xs">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
                Current Brief Status
              </p>
              <p className="mt-1 font-medium text-[var(--cavil-ink)]">
                {decision.title} ({decision.status.replace("_", " ")})
              </p>
              {decision.missing_fields.length > 0 && (
                <p className="mt-1 text-[var(--cavil-muted)]">
                  {decision.missing_fields.length} open gap
                  {decision.missing_fields.length === 1 ? "" : "s"} remaining.
                </p>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href={`/decisions/${decision.decision_id}`}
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

      {/* Confirmed Stage 02 Workspace */}
      {!decisionLoading && !decisionError && decision && decision.status === "confirmed" && (
        <div className="flex flex-1 flex-col bg-[var(--cavil-paper)] text-[var(--cavil-ink)]">
          {/* Editorial Stage Header */}
          <div className="border-b border-[var(--cavil-line)] bg-[var(--cavil-white)] px-5 py-5 lg:px-8">
            <div className="mx-auto flex max-w-7xl flex-wrap items-start justify-between gap-4">
              <div className="max-w-3xl">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
                  Stage 02 · Evidence Intake · {decision.decision_id}
                </p>
                <h1 className="font-editorial mt-1.5 text-2xl text-[var(--cavil-ink)] sm:text-3xl">
                  {decision.title}
                </h1>
                {decision.brief.proposed_decision && (
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--cavil-muted)]">
                    {decision.brief.proposed_decision}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/decisions/${decision.decision_id}`}
                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
                >
                  ← Stage 01: Brief
                </Link>
                <Link
                  href={`/decisions/${decision.decision_id}#hypotheses`}
                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-ink)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-white)] hover:opacity-90"
                >
                  Stage 03: Hypotheses →
                </Link>
              </div>
            </div>
          </div>

          <div className="mx-auto w-full max-w-7xl space-y-6 p-5 lg:p-8">
            {/* Solid Black Summary KPI Cards */}
            <section aria-label="Evidence summary">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                    CSV Datasets
                  </p>
                  <p className="mt-2 font-mono text-2xl font-medium">
                    {csvCount}
                  </p>
                  <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                    Internal evidence tables persisted
                  </p>
                </div>

                <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                    Ingested Rows
                  </p>
                  <p className="mt-2 font-mono text-2xl font-medium">
                    {totalRows}
                  </p>
                  <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                    Normalized rows with provenance
                  </p>
                </div>

                <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                    Public URLs
                  </p>
                  <p className="mt-2 font-mono text-2xl font-medium">
                    {fetchedUrlCount} fetched
                  </p>
                  <p className="mt-1 font-mono text-xs text-[var(--cavil-dark-muted)]">
                    {failedUrlCount} failed
                  </p>
                </div>

                <div className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                    Source Readiness
                  </p>
                  <p className="mt-2 text-lg font-medium leading-snug text-[var(--cavil-white)]">
                    {readiness.value}
                  </p>
                  <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                    {readiness.detail}
                  </p>
                </div>
              </div>
            </section>

            {/* Synthetic Demo Bar */}
            <section
              aria-label="Synthetic demo fixtures"
              className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--cavil-ink)]">
                      SYNTHETIC DEMO DATA
                    </span>
                    <span className="text-xs font-medium text-[var(--cavil-ink)]">
                      For evaluation only; labelled synthetic in persistence and
                      exports
                    </span>
                  </div>
                  <p className="text-xs text-[var(--cavil-muted)]">
                    Load the three Northstar Deploy internal CSV fixtures
                    (feature requests, support tickets, usage aggregates) via the
                    standard ingestion pipeline.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLoadSyntheticDemo()}
                  disabled={isLoadingDemo}
                  className="inline-flex shrink-0 items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-white)] px-4 py-2 text-xs font-medium text-[var(--cavil-ink)] transition-colors hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
                >
                  {isLoadingDemo
                    ? "Loading Synthetic CSVs..."
                    : "Load Northstar Synthetic Demo CSVs"}
                </button>
              </div>

              {demoError && (
                <div
                  role="alert"
                  className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] px-3.5 py-2.5 text-xs"
                >
                  <span className="text-[var(--cavil-ink)]">{demoError}</span>
                  <button
                    type="button"
                    onClick={() => void handleLoadSyntheticDemo()}
                    disabled={isLoadingDemo}
                    className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-2.5 py-1 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
                  >
                    Retry
                  </button>
                </div>
              )}

              {demoSuccess && (
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-3.5 py-2 text-xs text-[var(--cavil-ink)]"
                >
                  {demoSuccess}
                </p>
              )}
            </section>

            {/* Two-Column Ingestion Panels */}
            <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
              <CsvIngestionPanel
                decisionId={decision.decision_id}
                onIngested={handleSourceIngested}
              />
              <UrlIngestionPanel
                decisionId={decision.decision_id}
                onIngested={handleSourceIngested}
              />
            </div>

            {/* Source List & Detail Inspector */}
            <SourceListAndInspector
              sources={sourcesData?.items ?? []}
              isLoading={sourcesLoading}
              error={sourcesError}
              onRetryList={() => void fetchSourcesList()}
              inspectedSourceId={inspectedSourceId}
              inspectedDetail={inspectedDetail}
              inspectorLoading={inspectorLoading}
              inspectorError={inspectorError}
              rowsOffset={rowsOffset}
              rowsLimit={ROWS_LIMIT}
              retryingSourceId={retryingSourceId}
              deletingSourceId={deletingSourceId}
              actionError={sourceActionError}
              onInspect={(sourceId, offset = 0) =>
                void handleInspectSource(sourceId, offset)
              }
              onCloseInspector={() => {
                setInspectedSourceId(null);
                setInspectedDetail(null);
                setInspectorError(null);
              }}
              onRetrySource={(sourceId) => void handleRetrySource(sourceId)}
              onDeleteSource={handleDeleteSource}
            />
          </div>
        </div>
      )}
    </WorkspaceShell>
  );
}
