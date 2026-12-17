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
  approveExperiment,
  compileExperiment,
  exportDecisionRecord,
  getExperiment,
  listExperiments,
  patchExperiment,
} from "@/lib/api/experiments";
import {
  WorkspaceShell,
  type WorkspaceStatusPill,
} from "@/components/workspace/WorkspaceShell";
import type {
  DecisionDetailResponse,
  DecisionSummaryItem,
} from "@/types/decision";
import type {
  BaselineSpec,
  ExperimentApprovalRequest,
  ExperimentPatchRequest,
  ExperimentResponse,
  MetricDefinition,
  SuccessThreshold,
} from "@/types/experiment";

interface ExperimentWorkspaceProps {
  decisionId: string;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "An unexpected error occurred.";
}

function formatTimestamp(value: string | null): string {
  if (!value) return "Not approved";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function listToLines(values: string[]): string {
  return values.join("\n");
}

function linesToList(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export function ExperimentWorkspace({ decisionId }: ExperimentWorkspaceProps) {
  const router = useRouter();
  const [decisions, setDecisions] = useState<DecisionSummaryItem[]>([]);
  const [decisionsLoading, setDecisionsLoading] = useState(true);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(null);
  const [decision, setDecision] = useState<DecisionDetailResponse | null>(null);
  const [experiment, setExperiment] = useState<ExperimentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedAt, setExportedAt] = useState<string | null>(null);
  const [approvalConfirmation, setApprovalConfirmation] = useState(false);
  const [approvalCheckbox, setApprovalCheckbox] = useState(false);
  const [approvalNote, setApprovalNote] = useState("");
  const [showReject, setShowReject] = useState(false);
  const [rejectNote, setRejectNote] = useState("");

  const [cohort, setCohort] = useState("");
  const [inclusionCriteria, setInclusionCriteria] = useState("");
  const [method, setMethod] = useState("");
  const [durationDays, setDurationDays] = useState("");
  const [minimumObservations, setMinimumObservations] = useState("");
  const [owner, setOwner] = useState("");
  const [rationale, setRationale] = useState("");
  const [failureConditions, setFailureConditions] = useState("");
  const [primaryMetric, setPrimaryMetric] = useState<MetricDefinition>({
    name: "",
  });
  const [baseline, setBaseline] = useState<BaselineSpec>({});
  const [guardrailMetrics, setGuardrailMetrics] = useState<MetricDefinition[]>([]);
  const [threshold, setThreshold] = useState<SuccessThreshold | null>(null);

  const resetDraft = useCallback((value: ExperimentResponse) => {
    setApprovalConfirmation(false);
    setApprovalCheckbox(false);
    setApprovalNote("");
    setShowReject(false);
    setRejectNote("");
    setCohort(value.cohort ?? "");
    setInclusionCriteria(listToLines(value.inclusion_criteria));
    setMethod(value.method ?? "");
    setDurationDays(value.duration_days?.toString() ?? "");
    setMinimumObservations(value.minimum_observations?.toString() ?? "");
    setOwner(value.owner ?? "");
    setRationale(value.rationale ?? "");
    setFailureConditions(listToLines(value.failure_conditions));
    setPrimaryMetric(value.primary_metric ?? { name: "" });
    setBaseline(value.baseline ?? {});
    setGuardrailMetrics(value.guardrail_metrics);
    setThreshold(value.success_threshold);
  }, []);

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

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    try {
      const [decisionResult, experimentsResult] = await Promise.allSettled([
        getDecision(decisionId),
        listExperiments(decisionId),
      ]);

      if (decisionResult.status === "fulfilled") {
        setDecision(decisionResult.value);
      } else {
        throw decisionResult.reason;
      }

      if (experimentsResult.status === "fulfilled") {
        const first = experimentsResult.value.items[0];
        if (!first) {
          setExperiment(null);
        } else {
          const detail = await getExperiment(decisionId, first.experiment_id);
          setExperiment(detail);
          resetDraft(detail);
        }
      } else {
        throw experimentsResult.reason;
      }
    } catch (err) {
      setLoadError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [decisionId, resetDraft]);

  useEffect(() => {
    void (async () => {
      await fetchDecisionsList();
    })();
    void (async () => {
      await loadWorkspace();
    })();
  }, [fetchDecisionsList, loadWorkspace]);

  const handleCompile = async () => {
    setIsCompiling(true);
    setActionError(null);
    try {
      const created = await compileExperiment(decisionId, {});
      setExperiment(created);
      resetDraft(created);
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setIsCompiling(false);
    }
  };

  const handleSave = async () => {
    if (
      !experiment ||
      experiment.status === "approved" ||
      experiment.status === "rejected"
    ) {
      return;
    }
    setIsSaving(true);
    setActionError(null);

    const metric =
      primaryMetric.name.trim().length > 0
        ? {
            name: primaryMetric.name.trim(),
            definition: primaryMetric.definition?.trim() || null,
            unit: primaryMetric.unit?.trim() || null,
          }
        : null;

    const hasBaseline =
      baseline.value !== null &&
      baseline.value !== undefined &&
      String(baseline.value).trim() !== ""
        ? true
        : Boolean(baseline.collection_plan?.trim());
    const baselinePayload = hasBaseline
      ? {
          value:
            baseline.value === null || baseline.value === undefined
              ? null
              : typeof baseline.value === "number"
                ? baseline.value
                : baseline.value,
          unit: baseline.unit?.trim() || null,
          collection_plan: baseline.collection_plan?.trim() || null,
        }
      : null;

    const thresholdPayload =
      threshold &&
      String(threshold.value).trim() !== ""
        ? {
            ...threshold,
            value:
              typeof threshold.value === "number"
                ? threshold.value
                : String(threshold.value).trim(),
            unit: threshold.unit?.trim() || null,
            rationale: threshold.rationale?.trim() || null,
          }
        : null;

    const payload: ExperimentPatchRequest = {
      cohort: cohort.trim() || null,
      inclusion_criteria: linesToList(inclusionCriteria),
      method: method.trim() || null,
      duration_days: durationDays.trim() ? Number(durationDays) : null,
      minimum_observations: minimumObservations.trim()
        ? Number(minimumObservations)
        : null,
      owner: owner.trim() || null,
      rationale: rationale.trim() || null,
      failure_conditions: linesToList(failureConditions),
      primary_metric: metric,
      baseline: baselinePayload,
      guardrail_metrics: guardrailMetrics
        .filter((item) => item.name.trim())
        .map((item) => ({
          name: item.name.trim(),
          definition: item.definition?.trim() || null,
          unit: item.unit?.trim() || null,
        })),
      success_threshold: thresholdPayload,
    };

    try {
      const saved = await patchExperiment(
        decisionId,
        experiment.experiment_id,
        payload,
      );
      setExperiment(saved);
      resetDraft(saved);
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleApprovalAction = async (action: "approve" | "reject") => {
    if (!experiment) return;
    setIsApproving(true);
    setActionError(null);
    const payload: ExperimentApprovalRequest = {
      action,
      actor: "founder",
      note:
        action === "approve"
          ? approvalNote.trim() || null
          : rejectNote.trim() || null,
    };
    try {
      const updated = await approveExperiment(
        decisionId,
        experiment.experiment_id,
        payload,
      );
      setExperiment(updated);
      resetDraft(updated);
      setApprovalConfirmation(false);
      setShowReject(false);
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setIsApproving(false);
    }
  };

  const handleExportDecisionRecord = async () => {
    if (!experiment || experiment.status !== "approved") return;
    setIsExporting(true);
    setExportError(null);
    setExportedAt(null);
    try {
      const record = await exportDecisionRecord(
        decisionId,
        experiment.experiment_id,
      );
      const blob = new Blob([JSON.stringify(record, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = record.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportedAt(record.exported_at);
    } catch (err) {
      setExportError(getErrorMessage(err));
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteDecision = async (targetDecisionId: string) => {
    setDeletingDecisionId(targetDecisionId);
    try {
      await deleteDecision(targetDecisionId);
      setDecisions((items) =>
        items.filter((item) => item.decision_id !== targetDecisionId),
      );
      if (targetDecisionId === decisionId) router.push("/chat");
    } finally {
      setDeletingDecisionId(null);
    }
  };

  const statusPill = useMemo<WorkspaceStatusPill>(() => {
    if (loading) return { label: "Loading Experiment...", tone: "loading" };
    if (loadError) return { label: "API Unavailable", tone: "offline" };
    if (!experiment) return { label: "Draft Not Created", tone: "draft" };
    if (experiment.status === "approved") {
      return { label: "Experiment Approved", tone: "confirmed" };
    }
    if (experiment.status === "rejected") {
      return { label: "Experiment Rejected", tone: "draft" };
    }
    return { label: "Stage 05 · Experiment", tone: "draft" };
  }, [loading, loadError, experiment]);

  const canApprove =
    experiment !== null &&
    experiment.status !== "approved" &&
    experiment.status !== "rejected" &&
    experiment.approval_blockers.length === 0 &&
    experiment.missing_fields.length === 0;

  const isImmutable =
    experiment?.status === "approved" ||
    experiment?.status === "rejected";

  const effectiveResearchGate =
    decision?.research_gate ??
    (decision?.status === "confirmed"
      ? {
          research_unlocked: true,
          blocked_reason: null,
          next_stage: "hypothesis_decomposition" as const,
        }
      : null);

  return (
    <WorkspaceShell
      activeDecisionId={decisionId}
      activeStage="experiment"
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
      {loading && (
        <div
          role="status"
          aria-live="polite"
          className="flex-1 bg-[var(--cavil-paper)] p-5 lg:p-8"
        >
          <div className="mx-auto max-w-7xl rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-6">
            <div className="h-3 w-36 rounded bg-[var(--cavil-line)] motion-safe:animate-pulse" />
            <div className="mt-3 h-8 w-2/3 rounded bg-[var(--cavil-paper)] motion-safe:animate-pulse" />
          </div>
        </div>
      )}

      {!loading && (loadError || (decision && decision.status !== "confirmed")) && (
        <div className="flex flex-1 items-center justify-center bg-[var(--cavil-paper)] p-6">
          <div
            role={loadError ? "alert" : undefined}
            className="w-full max-w-xl rounded-[var(--cavil-radius-md)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] p-6"
          >
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-accent)]">
              {loadError ? "Experiment Workspace Unavailable" : "Approval Gate"}
            </p>
            <h1 className="font-editorial mt-2 text-2xl">
              {loadError
                ? `Could not load experiment for ${decisionId}`
                : "Confirm the Decision Brief first"}
            </h1>
            <p className="mt-2 text-sm text-[var(--cavil-muted)]">
              {loadError ||
                "Experiment compilation is available only after the founder confirms the Decision Brief."}
            </p>
            <div className="mt-5 flex gap-3">
              {loadError ? (
                <button
                  type="button"
                  onClick={() => void loadWorkspace()}
                  className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)]"
                >
                  Retry
                </button>
              ) : (
                <Link
                  href={`/decisions/${decisionId}`}
                  className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)]"
                >
                  Review Decision Brief
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {!loading &&
        !loadError &&
        decision?.status === "confirmed" &&
        !experiment && (
          <div className="flex flex-1 items-center justify-center bg-[var(--cavil-paper)] p-6">
            <div className="w-full max-w-xl rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-6">
              <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-muted)]">
                Stage 05 · No Draft
              </p>
              <h1 className="font-editorial mt-2 text-3xl">
                Compile an experiment draft
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[var(--cavil-muted)]">
                CAVIL will derive this draft only from the confirmed decision,
                selected hypothesis, and persisted evidence. Missing inputs remain
                visible as blockers.
              </p>
              {actionError && (
                <p role="alert" className="mt-4 text-sm text-[var(--cavil-accent)]">
                  {actionError}
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleCompile()}
                disabled={isCompiling}
                className="mt-5 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2.5 text-xs font-medium text-[var(--cavil-white)] disabled:opacity-50"
              >
                {isCompiling ? "Compiling..." : "Compile Draft"}
              </button>
            </div>
          </div>
        )}

      {!loading &&
        !loadError &&
        decision?.status === "confirmed" &&
        experiment && (
          <div className="flex flex-1 flex-col bg-[var(--cavil-paper)] text-[var(--cavil-ink)]">
            <header className="border-b border-[var(--cavil-line)] bg-[var(--cavil-white)] px-5 py-5 lg:px-8">
              <div className="mx-auto flex max-w-7xl flex-wrap items-start justify-between gap-4">
                <div className="max-w-3xl">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-muted)]">
                    Stage 05 · Experiment · {experiment.experiment_id}
                  </p>
                  <h1 className="font-editorial mt-1.5 text-2xl sm:text-3xl">
                    {experiment.decision_question}
                  </h1>
                  <p className="mt-1.5 text-sm text-[var(--cavil-muted)]">
                    Evidence: {experiment.evidence_status.replace("_", " ")} ·
                    Status: {experiment.status.replaceAll("_", " ")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/decisions/${decisionId}/evidence`}
                    className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] px-3.5 py-2 text-xs font-medium"
                  >
                    ← Evidence Matrix
                  </Link>
                  <Link
                    href={`/decisions/${decisionId}`}
                    className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] px-3.5 py-2 text-xs font-medium"
                  >
                    Decision Brief
                  </Link>
                </div>
              </div>
            </header>

            <div className="mx-auto w-full max-w-7xl space-y-5 p-5 lg:p-8">
              {actionError && (
                <div role="alert" className="rounded border border-[var(--cavil-accent)] bg-[var(--cavil-white)] p-4 text-sm">
                  {actionError}
                </div>
              )}

              {(experiment.missing_fields.length > 0 ||
                experiment.approval_blockers.length > 0 ||
                experiment.metric_conflicts.length > 0 ||
                experiment.evidence_status !== "complete") && (
                <section
                  aria-labelledby="blockers-heading"
                  className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] p-5"
                >
                  <h2
                    id="blockers-heading"
                    className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-accent)]"
                  >
                    Approval Blockers
                  </h2>
                  <ul className="mt-3 space-y-2 text-sm">
                    {experiment.missing_fields.map((item) => (
                      <li key={item.field}>
                        <strong>{item.label}:</strong> {item.reason}
                      </li>
                    ))}
                    {experiment.approval_blockers.map((item) => (
                      <li key={`${item.code}-${item.field ?? "none"}`}>
                        <strong>{item.code}:</strong> {item.message}
                      </li>
                    ))}
                    {experiment.metric_conflicts.map((item) => (
                      <li key={item.normalized_name}>
                        <strong>Metric conflict — {item.metric_name}:</strong>{" "}
                        {item.reason}
                      </li>
                    ))}
                    {experiment.evidence_status !== "complete" && (
                      <li>
                        <strong>Evidence incomplete:</strong> Reviewed evidence
                        is incomplete, conflicting, or insufficient for approval.
                      </li>
                    )}
                  </ul>
                </section>
              )}

              <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
                <div className="space-y-5">
                  <fieldset disabled={isImmutable} className="contents">
                  <section className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5">
                    <h2 className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-muted)]">
                      Derived &amp; Read-only
                    </h2>
                    <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                      <div>
                        <dt className="text-xs text-[var(--cavil-muted)]">Target segment</dt>
                        <dd className="mt-1 text-sm">{experiment.target_segment || "Missing"}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--cavil-muted)]">Hypothesis</dt>
                        <dd className="mt-1 text-sm">{experiment.hypothesis}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--cavil-muted)]">Falsifier</dt>
                        <dd className="mt-1 text-sm">{experiment.falsifier}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--cavil-muted)]">Selected priority</dt>
                        <dd className="mt-1 text-sm">
                          {experiment.priority_selection.hypothesis_id} · impact{" "}
                          {experiment.priority_selection.impact_if_false} · evidence{" "}
                          {experiment.priority_selection.evidence_uncertainty} · reversal{" "}
                          {experiment.priority_selection.reversibility}
                        </dd>
                      </div>
                    </dl>
                    <p className="mt-4 border-t border-[var(--cavil-line)] pt-4 text-xs leading-relaxed text-[var(--cavil-muted)]">
                      {experiment.priority_selection.reason}
                    </p>
                  </section>

                  <section className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5">
                    <h2 className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-muted)]">
                      Editable Experiment
                    </h2>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <label className="text-xs font-medium sm:col-span-2">
                        Cohort
                        <input
                          value={cohort}
                          onChange={(event) => setCohort(event.target.value)}
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium sm:col-span-2">
                        Inclusion criteria
                        <textarea
                          rows={4}
                          value={inclusionCriteria}
                          onChange={(event) => setInclusionCriteria(event.target.value)}
                          placeholder="One criterion per line"
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium sm:col-span-2">
                        Method
                        <textarea
                          rows={4}
                          value={method}
                          onChange={(event) => setMethod(event.target.value)}
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Duration (days)
                        <input
                          type="number"
                          min={1}
                          value={durationDays}
                          onChange={(event) => setDurationDays(event.target.value)}
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Minimum observations
                        <input
                          type="number"
                          min={1}
                          value={minimumObservations}
                          onChange={(event) => setMinimumObservations(event.target.value)}
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium sm:col-span-2">
                        Owner
                        <input
                          value={owner}
                          onChange={(event) => setOwner(event.target.value)}
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium sm:col-span-2">
                        Rationale
                        <textarea
                          rows={3}
                          value={rationale}
                          onChange={(event) => setRationale(event.target.value)}
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium sm:col-span-2">
                        Failure conditions
                        <textarea
                          rows={4}
                          value={failureConditions}
                          onChange={(event) => setFailureConditions(event.target.value)}
                          placeholder="One condition per line"
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                    </div>
                  </section>

                  <section className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5">
                    <h2 className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-muted)]">
                      Primary Metric &amp; Baseline
                    </h2>
                    <div className="mt-4 grid gap-4 sm:grid-cols-3">
                      <label className="text-xs font-medium">
                        Metric name
                        <input
                          value={primaryMetric.name}
                          onChange={(event) =>
                            setPrimaryMetric((value) => ({
                              ...value,
                              name: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Unit
                        <input
                          value={primaryMetric.unit ?? ""}
                          onChange={(event) =>
                            setPrimaryMetric((value) => ({
                              ...value,
                              unit: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium sm:col-span-3">
                        Exact definition
                        <textarea
                          rows={2}
                          value={primaryMetric.definition ?? ""}
                          onChange={(event) =>
                            setPrimaryMetric((value) => ({
                              ...value,
                              definition: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                    </div>

                    <div className="mt-5 grid gap-4 border-t border-[var(--cavil-line)] pt-5 sm:grid-cols-3">
                      <label className="text-xs font-medium">
                        Baseline value
                        <input
                          value={
                            baseline.value === null ||
                            baseline.value === undefined
                              ? ""
                              : String(baseline.value)
                          }
                          onChange={(event) =>
                            setBaseline((value) => ({
                              ...value,
                              value: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Baseline unit
                        <input
                          value={baseline.unit ?? ""}
                          onChange={(event) =>
                            setBaseline((value) => ({
                              ...value,
                              unit: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium sm:col-span-3">
                        Baseline collection plan
                        <textarea
                          rows={3}
                          value={baseline.collection_plan ?? ""}
                          onChange={(event) =>
                            setBaseline((value) => ({
                              ...value,
                              collection_plan: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                    </div>
                  </section>

                  <section className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5">
                    <h2 className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-muted)]">
                      Success Threshold
                    </h2>
                    <div className="mt-4 grid gap-4 sm:grid-cols-4">
                      <label className="text-xs font-medium">
                        Operator
                        <select
                          value={threshold?.operator ?? ""}
                          onChange={(event) => {
                            if (!event.target.value) {
                              setThreshold(null);
                              return;
                            }
                            setThreshold((value) => ({
                              operator:
                                event.target.value as SuccessThreshold["operator"],
                              value: value?.value ?? "",
                              unit: value?.unit ?? null,
                              rationale: value?.rationale ?? null,
                            }));
                          }}
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        >
                          <option value="">Not set</option>
                          <option value="gte">≥</option>
                          <option value="lte">≤</option>
                          <option value="gt">&gt;</option>
                          <option value="lt">&lt;</option>
                          <option value="eq">=</option>
                        </select>
                      </label>
                      <label className="text-xs font-medium">
                        Value
                        <input
                          value={
                            threshold?.value === undefined
                              ? ""
                              : String(threshold.value)
                          }
                          onChange={(event) =>
                            setThreshold((value) => ({
                              operator: value?.operator ?? "gte",
                              value: event.target.value,
                              unit: value?.unit ?? null,
                              rationale: value?.rationale ?? null,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Unit
                        <input
                          value={threshold?.unit ?? ""}
                          onChange={(event) =>
                            setThreshold((value) => ({
                              operator: value?.operator ?? "gte",
                              value: value?.value ?? "",
                              unit: event.target.value,
                              rationale: value?.rationale ?? null,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium sm:col-span-4">
                        Rationale
                        <textarea
                          rows={2}
                          value={threshold?.rationale ?? ""}
                          onChange={(event) =>
                            setThreshold((value) => ({
                              operator: value?.operator ?? "gte",
                              value: value?.value ?? "",
                              unit: value?.unit ?? null,
                              rationale: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                        />
                      </label>
                    </div>
                  </section>

                  <section className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5">
                    <div className="flex items-center justify-between">
                      <h2 className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-muted)]">
                        Guardrail Metrics
                      </h2>
                      <button
                        type="button"
                        onClick={() =>
                          setGuardrailMetrics((values) => [
                            ...values,
                            { name: "", definition: null, unit: null },
                          ])
                        }
                        className="text-xs underline"
                      >
                        Add guardrail
                      </button>
                    </div>
                    {guardrailMetrics.length === 0 ? (
                      <p className="mt-3 text-sm text-[var(--cavil-muted)]">
                        No guardrail metrics set.
                      </p>
                    ) : (
                      <div className="mt-4 space-y-3">
                        {guardrailMetrics.map((metric, index) => (
                          <div
                            key={index}
                            className="grid gap-3 border-t border-[var(--cavil-line)] pt-3 sm:grid-cols-3"
                          >
                            <input
                              aria-label={`Guardrail ${index + 1} name`}
                              value={metric.name}
                              onChange={(event) =>
                                setGuardrailMetrics((values) =>
                                  values.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, name: event.target.value }
                                      : item,
                                  ),
                                )
                              }
                              placeholder="Metric name"
                              className="rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                            />
                            <input
                              aria-label={`Guardrail ${index + 1} unit`}
                              value={metric.unit ?? ""}
                              onChange={(event) =>
                                setGuardrailMetrics((values) =>
                                  values.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, unit: event.target.value }
                                      : item,
                                  ),
                                )
                              }
                              placeholder="Unit"
                              className="rounded border border-[var(--cavil-line)] px-3 py-2 text-sm"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setGuardrailMetrics((values) =>
                                  values.filter((_, itemIndex) => itemIndex !== index),
                                )
                              }
                              className="text-xs text-[var(--cavil-accent)]"
                            >
                              Remove
                            </button>
                            <textarea
                              aria-label={`Guardrail ${index + 1} definition`}
                              rows={2}
                              value={metric.definition ?? ""}
                              onChange={(event) =>
                                setGuardrailMetrics((values) =>
                                  values.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, definition: event.target.value }
                                      : item,
                                  ),
                                )
                              }
                              placeholder="Exact definition"
                              className="rounded border border-[var(--cavil-line)] px-3 py-2 text-sm sm:col-span-3"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleSave()}
                      disabled={
                        isSaving ||
                        experiment.status === "approved" ||
                        experiment.status === "rejected"
                      }
                      className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-ink)] px-4 py-2.5 text-xs font-medium text-[var(--cavil-white)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSaving ? "Saving..." : "Save Draft"}
                    </button>
                  </div>
                  </fieldset>
                </div>

                <aside className="space-y-5">
                  <section className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5">
                    <h2 className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-muted)]">
                      Linked Evidence
                    </h2>
                    {experiment.linked_evidence.length === 0 ? (
                      <p className="mt-3 text-sm text-[var(--cavil-muted)]">
                        No accepted or edited evidence is linked.
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-4">
                        {experiment.linked_evidence.map((item) => (
                          <li key={item.evidence_id} className="border-t border-[var(--cavil-line)] pt-3 text-xs">
                            <p className="font-medium">{item.source_name}</p>
                            <p className="mt-1 text-[var(--cavil-muted)]">
                              {item.review_status} · {item.effective_relation}
                            </p>
                            <p className="mt-2 leading-relaxed">{item.excerpt}</p>
                            {item.canonical_url && (
                              <a
                                href={item.canonical_url}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-2 inline-block underline"
                              >
                                Open source
                              </a>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-ink)] bg-[var(--cavil-black)] p-5 text-[var(--cavil-white)]">
                    <h2 className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-dark-muted)]">
                      Human Approval
                    </h2>
                    {experiment.status === "approved" ? (
                      <div className="mt-3">
                        <p className="text-sm font-medium">Approved</p>
                        <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                          by {experiment.approved_by ?? "unknown"} ·{" "}
                          {formatTimestamp(experiment.approved_at)}
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-[var(--cavil-dark-muted)]">
                          This approval authorizes review of this experiment only. CAVIL does not execute it or make the final build, kill, or rollout decision.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleExportDecisionRecord()}
                          disabled={isExporting}
                          className="mt-4 w-full rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-2.5 text-xs font-medium text-[var(--cavil-white)] disabled:cursor-wait disabled:opacity-60"
                        >
                          {isExporting
                            ? "Preparing decision record..."
                            : "Download Decision Record (JSON)"}
                        </button>
                        {exportError && (
                          <div role="alert" className="mt-3 rounded border border-[var(--cavil-accent)] px-3 py-2 text-xs text-[var(--cavil-white)]">
                            <p>{exportError}</p>
                            <button
                              type="button"
                              onClick={() => void handleExportDecisionRecord()}
                              disabled={isExporting}
                              className="mt-2 underline disabled:opacity-50"
                            >
                              Retry export
                            </button>
                          </div>
                        )}
                        {exportedAt && (
                          <p role="status" className="mt-2 text-[11px] text-[var(--cavil-dark-muted)]">
                            Decision record downloaded · {formatTimestamp(exportedAt)}
                          </p>
                        )}
                      </div>
                    ) : experiment.status === "rejected" ? (
                      <div className="mt-3">
                        <p className="text-sm font-medium">Rejected</p>
                        {experiment.approval_events[0] && (
                          <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
                            {experiment.approval_events.at(-1)?.note || "No rejection note"}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCompile()}
                          disabled={isCompiling}
                          className="mt-4 w-full rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-2.5 text-xs font-medium text-[var(--cavil-white)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isCompiling ? "Creating..." : "Create new draft"}
                        </button>
                      </div>
                    ) : (
                      <>
                        <p className="mt-3 text-xs leading-relaxed text-[var(--cavil-dark-muted)]">
                          CAVIL does not execute or approve this experiment.
                          Approval requires a saved, complete draft.
                        </p>
                        {!approvalConfirmation ? (
                          <button
                            type="button"
                            onClick={() => setApprovalConfirmation(true)}
                            disabled={!canApprove || isApproving}
                            className="mt-4 w-full rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-2.5 text-xs font-medium text-[var(--cavil-white)] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Review for approval
                          </button>
                        ) : (
                          <div className="mt-4 space-y-3">
                            <label className="block text-xs">
                              Approval note (optional)
                              <textarea
                                rows={3}
                                value={approvalNote}
                                onChange={(event) =>
                                  setApprovalNote(event.target.value)
                                }
                                className="mt-1 w-full rounded border border-[var(--cavil-dark-line)] bg-[var(--cavil-ink)] px-3 py-2 text-sm text-[var(--cavil-white)]"
                              />
                            </label>
                            <label className="flex gap-2 text-xs leading-relaxed">
                              <input
                                type="checkbox"
                                checked={approvalCheckbox}
                                onChange={(event) =>
                                  setApprovalCheckbox(event.target.checked)
                                }
                                aria-label="Explicitly confirm approval"
                              />
                              I explicitly approve this experiment for human execution.
                            </label>
                            <button
                              type="button"
                              onClick={() => void handleApprovalAction("approve")}
                              disabled={isApproving || !approvalCheckbox}
                              className="w-full rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-2.5 text-xs font-medium text-[var(--cavil-white)] disabled:opacity-50"
                            >
                              {isApproving ? "Saving approval..." : "Approve Experiment"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setApprovalConfirmation(false)}
                              className="w-full text-xs underline"
                            >
                              Cancel
                            </button>
                          </div>
                        )}

                        {!showReject ? (
                          <button
                            type="button"
                            onClick={() => setShowReject(true)}
                            className="mt-3 w-full text-xs underline text-[var(--cavil-dark-muted)]"
                          >
                            Reject draft
                          </button>
                        ) : (
                          <div className="mt-3 space-y-2">
                            <textarea
                              rows={3}
                              value={rejectNote}
                              onChange={(event) => setRejectNote(event.target.value)}
                              placeholder="Optional rejection note"
                              className="w-full rounded border border-[var(--cavil-dark-line)] bg-[var(--cavil-ink)] px-3 py-2 text-xs text-[var(--cavil-white)]"
                            />
                            <button
                              type="button"
                              onClick={() => void handleApprovalAction("reject")}
                              disabled={isApproving}
                              className="w-full rounded border border-[var(--cavil-dark-line)] px-3 py-2 text-xs disabled:opacity-50"
                            >
                              Confirm Reject
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </section>

                  {experiment.approval_events.length > 0 && (
                    <section
                      aria-label="Experiment approval audit history"
                      className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5"
                    >
                      <h2 className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-muted)]">
                        Approval Audit History
                      </h2>
                      <ol className="mt-3 space-y-3">
                        {experiment.approval_events.map((event) => {
                          const snapshotStatus = event.snapshot.status;
                          const snapshotCohort = event.snapshot.cohort;
                          return (
                            <li
                              key={event.event_id}
                              className="border-l-2 border-[var(--cavil-accent)] pl-3"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <p className="text-xs font-semibold uppercase text-[var(--cavil-ink)]">
                                  {event.action} · {event.actor}
                                </p>
                                <time
                                  dateTime={event.created_at}
                                  className="font-mono text-[10px] text-[var(--cavil-muted)]"
                                >
                                  {formatTimestamp(event.created_at)}
                                </time>
                              </div>
                              <p className="mt-1 text-xs text-[var(--cavil-muted)]">
                                Saved snapshot · status {typeof snapshotStatus === "string" ? snapshotStatus : "recorded"}
                                {typeof snapshotCohort === "string" && snapshotCohort
                                  ? ` · cohort: ${snapshotCohort}`
                                  : ""}
                              </p>
                              <p className="mt-1 text-xs text-[var(--cavil-ink)]">
                                {event.note || "No approval note recorded."}
                              </p>
                            </li>
                          );
                        })}
                      </ol>
                    </section>
                  )}
                </aside>
              </div>
            </div>
          </div>
        )}
    </WorkspaceShell>
  );
}
