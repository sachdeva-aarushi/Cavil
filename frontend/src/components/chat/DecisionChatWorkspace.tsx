"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AmbientOrb } from "@/components/workspace/AmbientOrb";
import {
  WorkspaceShell,
  type WorkspaceStatusPill,
} from "@/components/workspace/WorkspaceShell";
import {
  ApiClientError,
  createDecision,
  deleteDecision,
  getDecision,
  listDecisionInvestigations,
  listDecisions,
  sendDecisionMessage,
} from "@/lib/api/decisions";
import { getEvidenceMatrix } from "@/lib/api/evidence";
import { listExperiments } from "@/lib/api/experiments";
import {
  DECISION_TYPE_OPTIONS,
  formatFieldLabel,
  type BriefFieldKey,
  type DecisionDetailResponse,
  type DecisionSummaryItem,
  type DecisionType,
  type HypothesisItem,
  type InvestigationResponse,
} from "@/types/decision";
import type { EvidenceItem, EvidenceMatrixResponse } from "@/types/evidence";
import type { ExperimentSummary } from "@/types/experiment";

interface DecisionChatWorkspaceProps {
  initialDecisionId?: string | null;
}

interface StageChip {
  label: string;
  href: string;
}

interface AnalyticalChatEntry {
  id: string;
  role: "founder" | "cavil";
  content: string;
  details?: string[];
  chips?: StageChip[];
  created_at: string;
}

const SUGGESTED_ANALYTICAL_PROMPTS: ReadonlyArray<string> = [
  "What are the biggest assumptions behind my current feature decision?",
  "Which hypotheses have the weakest supporting evidence?",
  "What evidence contradicts our proposed direction?",
  "What are the most consequential unknowns?",
  "What experiment would help us resolve the biggest uncertainty?",
];

const ANALYTICAL_KEYWORDS =
  /\b(assumptions?|hypothes[ei]s|weakest|contradicts?|contradiction|unknowns?|experiment|uncertainty)\b/i;

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return "An unexpected error occurred.";
}

function formatMessageTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function deriveStatusPill(params: {
  detail: DecisionDetailResponse | null;
  detailLoading: boolean;
  decisionsError: string | null;
  detailError: string | null;
}): WorkspaceStatusPill {
  const { detail, detailLoading, decisionsError, detailError } = params;

  if (detailLoading) {
    return { label: "Loading Brief...", tone: "loading" };
  }
  if (decisionsError && !detail) {
    return { label: "API Unavailable", tone: "offline" };
  }
  if (detailError && !detail) {
    return { label: "Reconnecting", tone: "offline" };
  }
  if (!detail) {
    return { label: "Talk to CAVIL", tone: "idle" };
  }
  switch (detail.status) {
    case "confirmed":
      return { label: "Brief Confirmed", tone: "confirmed" };
    case "needs_clarification":
      return { label: "Needs Clarification", tone: "clarification" };
    case "draft":
    default:
      return { label: "Draft · Intake", tone: "draft" };
  }
}

function effectiveRelation(item: EvidenceItem): string {
  return item.human_relation ?? item.relation_suggestion;
}

function resolveRiskImpact(h: HypothesisItem): string {
  return h.risk?.impact_if_false ?? h.risk_assessment?.impact_if_false ?? "unknown";
}

function resolveRiskUncertainty(h: HypothesisItem): string {
  return (
    h.risk?.evidence_uncertainty ??
    h.risk_assessment?.evidence_uncertainty ??
    "unknown"
  );
}

function synthesizeAnalyticalAnswer(params: {
  question: string;
  decisionId: string;
  detail: DecisionDetailResponse;
  investigations: InvestigationResponse[];
  matrix: EvidenceMatrixResponse | null;
  experiments: ExperimentSummary[];
}): { content: string; details: string[]; chips: StageChip[] } {
  const { question, decisionId, detail, investigations, matrix, experiments } =
    params;
  const q = question.toLowerCase();
  const latestInv = investigations[0] ?? null;
  const hypotheses = latestInv?.hypotheses ?? [];
  const groups = matrix?.hypothesis_groups ?? [];
  const allEvidence =
    matrix?.items && matrix.items.length > 0
      ? matrix.items
      : groups.flatMap((g) => g.items ?? []);

  const briefChip: StageChip = {
    label: "Open Decision Brief",
    href: `/decisions/${decisionId}`,
  };
  const hypChip: StageChip = {
    label: "Open Hypotheses",
    href: `/decisions/${decisionId}/hypotheses`,
  };
  const evidenceChip: StageChip = {
    label: "Open Evidence Matrix",
    href: `/decisions/${decisionId}/evidence`,
  };
  const expChip: StageChip = {
    label: "Open Experiment",
    href: `/decisions/${decisionId}/experiment`,
  };

  if (q.includes("experiment") || q.includes("resolve the biggest uncertainty")) {
    if (experiments.length === 0) {
      return {
        content: detail.research_gate.research_unlocked
          ? "No experiment has been compiled yet for this investigation. Compile an experiment from the Experiment stage after reviewing hypotheses and evidence."
          : "The Decision Brief is not confirmed yet, so hypothesis decomposition and experiment compilation are still locked.",
        details: [
          `Brief status: ${detail.status}`,
          latestInv
            ? `Latest investigation: ${latestInv.investigation_id} (${hypotheses.length} hypotheses)`
            : "No hypothesis decomposition run recorded yet.",
        ],
        chips: detail.research_gate.research_unlocked
          ? [expChip, evidenceChip, hypChip]
          : [briefChip],
      };
    }

    const exp = experiments[0];
    const details = [
      `Target hypothesis: ${exp.hypothesis_id}`,
      `Evidence status: ${exp.evidence_status}`,
      `Primary metric: ${exp.primary_metric?.name || "Not specified"}`,
      `Approval status: ${exp.status}`,
    ];
    return {
      content: `Latest compiled experiment (${exp.experiment_id}) targets: "${exp.decision_question}". Status is "${exp.status}" (evidence: ${exp.evidence_status}).`,
      details,
      chips: [expChip, evidenceChip],
    };
  }

  if (q.includes("contradict")) {
    if (!matrix || allEvidence.length === 0) {
      return {
        content:
          "No verified evidence items are stored in the Evidence Matrix yet, so CAVIL cannot report contradicting passages.",
        details: [
          latestInv
            ? `Investigation ${latestInv.investigation_id} exists with ${hypotheses.length} hypotheses.`
            : "Hypothesis decomposition has not run yet.",
          "Run research and sync the Evidence Matrix to inspect contradicting passages.",
        ],
        chips: detail.research_gate.research_unlocked
          ? [hypChip, evidenceChip]
          : [briefChip],
      };
    }

    const contradicting = allEvidence.filter(
      (item) => effectiveRelation(item) === "contradicts",
    );
    if (contradicting.length === 0) {
      return {
        content: `Across ${allEvidence.length} evidence items in the matrix, none are currently classified as "contradicts". Review qualifying or unverified items to check for subtle counter-signals.`,
        details: groups.map(
          (g) =>
            `${g.hypothesis_id}: ${g.supporting_count ?? 0} supporting, ${g.disconfirming_count ?? 0} disconfirming, ${g.unresolved_count ?? 0} unresolved`,
        ),
        chips: [evidenceChip, hypChip],
      };
    }

    return {
      content: `Found ${contradicting.length} contradicting evidence ${contradicting.length === 1 ? "item" : "items"} across your Evidence Matrix:`,
      details: contradicting.slice(0, 6).map(
        (item) =>
          `[${item.hypothesis_id}] ${item.source_name} (${item.locator}): "${item.excerpt.slice(0, 180)}${item.excerpt.length > 180 ? "..." : ""}"`,
      ),
      chips: [evidenceChip, hypChip],
    };
  }

  if (q.includes("weakest") || (q.includes("hypothes") && !q.includes("assumption"))) {
    if (hypotheses.length === 0) {
      return {
        content: detail.research_gate.research_unlocked
          ? "No hypotheses have been decomposed yet. Open the Hypotheses stage to run decision interpretation and decomposition."
          : "Confirm the Decision Brief first to unlock hypothesis decomposition.",
        details: [
          `Decision ID: ${decisionId}`,
          `Missing required brief fields: ${detail.missing_fields.filter((f) => f.severity === "required").length}`,
        ],
        chips: detail.research_gate.research_unlocked ? [hypChip] : [briefChip],
      };
    }

    if (!matrix || groups.length === 0) {
      return {
        content: `${hypotheses.length} hypotheses have been generated, but the Evidence Matrix has not been populated yet. Hypotheses with high uncertainty or high impact if false need research first:`,
        details: hypotheses.map(
          (h) =>
            `${h.hypothesis_id} (Impact: ${resolveRiskImpact(h)}, Uncertainty: ${resolveRiskUncertainty(h)}): ${h.statement}`,
        ),
        chips: [hypChip, evidenceChip],
      };
    }

    const sortedGroups = [...groups].sort(
      (a, b) => (a.supporting_count ?? 0) - (b.supporting_count ?? 0),
    );
    return {
      content: `Ranked ${sortedGroups.length} hypotheses from fewest supporting items to most:`,
      details: sortedGroups.map(
        (g) =>
          `${g.hypothesis_id}: ${g.supporting_count ?? 0} supporting, ${g.disconfirming_count ?? 0} disconfirming, ${g.unresolved_count ?? 0} unresolved — ${g.statement}`,
      ),
      chips: [evidenceChip, hypChip],
    };
  }

  if (q.includes("unknown")) {
    const details: string[] = [];
    for (const mf of detail.missing_fields) {
      details.push(
        `Brief gap (${mf.severity}): ${mf.label} — ${mf.reason}`,
      );
    }
    if (latestInv) {
      for (const gap of latestInv.material_gaps) {
        details.push(
          `Material gap (${gap.severity}): ${gap.description} — ${gap.why_it_matters}`,
        );
      }
      for (const h of hypotheses) {
        if (h.uncertainty) {
          details.push(`${h.hypothesis_id} uncertainty: ${h.uncertainty}`);
        }
      }
    }
    if (matrix) {
      const unresolvedItems = allEvidence.filter(
        (item) => item.review_status === "unresolved",
      );
      for (const u of unresolvedItems.slice(0, 5)) {
        details.push(
          `Unresolved evidence [${u.hypothesis_id}]: ${u.source_name} — ${u.excerpt.slice(0, 120)}`,
        );
      }
    }

    if (details.length === 0) {
      return {
        content:
          "No explicit missing fields or unresolved unknowns are recorded yet. Run hypothesis decomposition and evidence sync to surface material gaps.",
        details: [],
        chips: [briefChip, hypChip, evidenceChip],
      };
    }

    return {
      content: `Identified ${details.length} recorded gaps and unknowns across your Decision Brief, investigation, and Evidence Matrix:`,
      details,
      chips: latestInv ? [briefChip, hypChip, evidenceChip] : [briefChip],
    };
  }

  // Default: assumptions
  const keyAssumptions = latestInv?.normalized_brief?.key_assumptions ?? [];
  if (keyAssumptions.length === 0 && hypotheses.length === 0) {
    return {
      content: detail.research_gate.research_unlocked
        ? "Your Decision Brief is confirmed, but hypothesis decomposition has not run yet to extract formal assumptions."
        : "Your Decision Brief is still in intake. Confirming the brief unlocks hypothesis decomposition and assumption extraction.",
      details: detail.missing_fields.map(
        (f) => `Open brief gap: ${f.label} (${f.severity})`,
      ),
      chips: detail.research_gate.research_unlocked ? [hypChip, briefChip] : [briefChip],
    };
  }

  const assumptionLines = [
    ...keyAssumptions.map((a, idx) => `Assumption ${idx + 1}: ${a}`),
    ...hypotheses.map(
      (h) =>
        `${h.hypothesis_id} (${resolveRiskImpact(h)} impact if false): ${h.statement} — Falsifier: ${h.falsifier}`,
    ),
  ];

  return {
    content: `Extracted ${keyAssumptions.length} key assumptions and ${hypotheses.length} falsifiable hypotheses from investigation ${latestInv?.investigation_id ?? ""}:`,
    details: assumptionLines,
    chips: [hypChip, briefChip, evidenceChip],
  };
}

export function DecisionChatWorkspace({
  initialDecisionId = null,
}: DecisionChatWorkspaceProps) {
  const router = useRouter();

  const [activeDecisionId, setActiveDecisionId] = useState<string | null>(
    initialDecisionId,
  );
  const [decisions, setDecisions] = useState<DecisionSummaryItem[]>([]);
  const [decisionsLoading, setDecisionsLoading] = useState<boolean>(true);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);

  const [detail, setDetail] = useState<DecisionDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(
    Boolean(initialDecisionId),
  );
  const [detailError, setDetailError] = useState<string | null>(null);

  const [composerInput, setComposerInput] = useState("");
  const [selectedDecisionType, setSelectedDecisionType] =
    useState<DecisionType>("feature_rollout");
  const [targetField, setTargetField] = useState<BriefFieldKey | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const [analyticalEntries, setAnalyticalEntries] = useState<
    AnalyticalChatEntry[]
  >([]);
  const [expandedMessages, setExpandedMessages] = useState<
    Record<string, boolean>
  >({});
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(
    null,
  );

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const fetchDecisionList = useCallback(async () => {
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

  const fetchDecisionDetail = useCallback(async (decisionId: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const data = await getDecision(decisionId);
      setDetail(data);
    } catch (err) {
      setDetailError(getErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadList() {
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
    }
    void loadList();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadDetail(id: string) {
      try {
        const data = await getDecision(id);
        if (!cancelled) {
          setDetail(data);
          setDetailError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setDetailError(getErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setDetailLoading(false);
        }
      }
    }
    if (activeDecisionId) {
      void loadDetail(activeDecisionId);
    }
    return () => {
      cancelled = true;
    };
  }, [activeDecisionId]);

  const combinedMessages = useMemo(() => {
    const persisted = (detail?.messages ?? []).map((msg) => ({
      id: msg.message_id,
      role: msg.role,
      content: msg.content,
      created_at: msg.created_at,
      extracted_fields: msg.extracted_fields,
      asked_fields: msg.asked_fields,
      details: undefined as string[] | undefined,
      chips: undefined as StageChip[] | undefined,
    }));

    const merged = [
      ...persisted,
      ...analyticalEntries.map((entry) => ({
        id: entry.id,
        role: entry.role,
        content: entry.content,
        created_at: entry.created_at,
        extracted_fields: [] as BriefFieldKey[],
        asked_fields: [] as BriefFieldKey[],
        details: entry.details,
        chips: entry.chips,
      })),
    ];

    return merged.sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
  }, [detail?.messages, analyticalEntries]);

  useEffect(() => {
    if (combinedMessages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [combinedMessages.length]);

  const handleNewInvestigation = useCallback(() => {
    setActiveDecisionId(null);
    setDetail(null);
    setAnalyticalEntries([]);
    setComposerInput("");
    setTargetField(null);
    setSubmitError(null);
    setValidationError(null);
    router.push("/chat");
  }, [router]);

  const handleSelectDecision = useCallback(
    (decisionId: string) => {
      setActiveDecisionId(decisionId);
      setDetailLoading(true);
      setDetailError(null);
      setAnalyticalEntries([]);
      setTargetField(null);
      setSubmitError(null);
      setValidationError(null);
      router.push(`/chat?id=${encodeURIComponent(decisionId)}`);
    },
    [router],
  );

  const handleDeleteDecision = useCallback(
    async (decisionId: string) => {
      setDeletingDecisionId(decisionId);
      try {
        await deleteDecision(decisionId);
        setDecisions((prev) =>
          prev.filter((item) => item.decision_id !== decisionId),
        );
        if (activeDecisionId === decisionId) {
          handleNewInvestigation();
        }
      } catch (err) {
        setSubmitError(getErrorMessage(err));
      } finally {
        setDeletingDecisionId(null);
      }
    },
    [activeDecisionId, handleNewInvestigation],
  );

  const submitPrompt = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) {
        setValidationError("Enter a question or decision description first.");
        return;
      }

      setValidationError(null);
      setSubmitError(null);
      setLastFailedPrompt(null);
      setIsSubmitting(true);

      try {
        if (!activeDecisionId || !detail) {
          const created = await createDecision({
            initial_prompt: trimmed,
            brief: { decision_type: selectedDecisionType },
          });
          setDetail(created);
          setActiveDecisionId(created.decision_id);
          setComposerInput("");
          void fetchDecisionList();
          router.replace(`/chat?id=${encodeURIComponent(created.decision_id)}`);
          return;
        }

        if (ANALYTICAL_KEYWORDS.test(trimmed) && !targetField) {
          const userEntry: AnalyticalChatEntry = {
            id: `local-user-${Date.now()}`,
            role: "founder",
            content: trimmed,
            created_at: new Date().toISOString(),
          };
          setAnalyticalEntries((prev) => [...prev, userEntry]);
          setComposerInput("");

          const [invRes, matrixRes, expRes] = await Promise.allSettled([
            listDecisionInvestigations(activeDecisionId),
            getEvidenceMatrix(activeDecisionId),
            listExperiments(activeDecisionId),
          ]);

          const investigations =
            invRes.status === "fulfilled" ? invRes.value.items : [];
          const matrix =
            matrixRes.status === "fulfilled" ? matrixRes.value : null;
          const experiments =
            expRes.status === "fulfilled" ? expRes.value.items : [];

          const synthesized = synthesizeAnalyticalAnswer({
            question: trimmed,
            decisionId: activeDecisionId,
            detail,
            investigations,
            matrix,
            experiments,
          });

          const cavilEntry: AnalyticalChatEntry = {
            id: `local-cavil-${Date.now()}`,
            role: "cavil",
            content: synthesized.content,
            details: synthesized.details,
            chips: synthesized.chips,
            created_at: new Date().toISOString(),
          };
          setAnalyticalEntries((prev) => [...prev, cavilEntry]);
          return;
        }

        const updated = await sendDecisionMessage(activeDecisionId, {
          content: trimmed,
          target_field: targetField,
        });
        setDetail(updated);
        setComposerInput("");
        setTargetField(null);
        void fetchDecisionList();
      } catch (err) {
        setSubmitError(getErrorMessage(err));
        setLastFailedPrompt(trimmed);
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      activeDecisionId,
      detail,
      fetchDecisionList,
      router,
      selectedDecisionType,
      targetField,
    ],
  );

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitPrompt(composerInput);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!isSubmitting) {
        void submitPrompt(composerInput);
      }
    }
  };

  const handleSuggestedPromptClick = (promptText: string) => {
    if (activeDecisionId && detail) {
      void submitPrompt(promptText);
    } else {
      setComposerInput(promptText);
      composerRef.current?.focus();
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedMessages((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const statusPill = deriveStatusPill({
    detail,
    detailLoading,
    decisionsError,
    detailError,
  });

  const showWelcome = !detailLoading && combinedMessages.length === 0;

  return (
    <WorkspaceShell
      activeDecisionId={activeDecisionId}
      activeStage="decision_brief"
      statusPill={statusPill}
      researchGate={detail?.research_gate ?? null}
      decisions={decisions}
      decisionsLoading={decisionsLoading}
      decisionsError={decisionsError}
      deletingDecisionId={deletingDecisionId}
      onRetryDecisions={() => void fetchDecisionList()}
      onNewInvestigation={handleNewInvestigation}
      onSelectDecision={handleSelectDecision}
      onDeleteDecision={handleDeleteDecision}
    >
      <div className="relative mx-auto flex min-h-[calc(100vh-8.5rem)] w-full max-w-3xl flex-col justify-between pb-4 pt-2">
        {/* Background subtle orb for Welcome State */}
        {showWelcome && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 opacity-40"
          >
            <AmbientOrb size="md" parallax={false} />
          </div>
        )}

        {/* Top Context / Investigation Switcher Bar */}
        <div className="relative z-10 mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="chat-investigation-switcher"
              className="ws-label sr-only"
            >
              Switch investigation
            </label>
            <select
              id="chat-investigation-switcher"
              value={activeDecisionId ?? ""}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  handleNewInvestigation();
                } else {
                  handleSelectDecision(val);
                }
              }}
              className="ws-pill cursor-pointer pr-7 text-xs text-[var(--ws-ink)] focus:outline-none"
            >
              <option value="">New investigation</option>
              {decisions.map((item) => (
                <option key={item.decision_id} value={item.decision_id}>
                  {item.title} ({item.status})
                </option>
              ))}
            </select>

            {activeDecisionId && detail && (
              <Link
                href={`/decisions/${activeDecisionId}`}
                className="ws-pill text-xs text-[var(--ws-accent)] transition-colors hover:bg-white"
              >
                Open Decision Brief →
              </Link>
            )}
          </div>

          {!activeDecisionId && (
            <div className="flex items-center gap-2">
              <label htmlFor="chat-decision-type" className="ws-label">
                Type
              </label>
              <select
                id="chat-decision-type"
                value={selectedDecisionType}
                onChange={(e) =>
                  setSelectedDecisionType(e.target.value as DecisionType)
                }
                className="ws-pill cursor-pointer text-xs text-[var(--ws-ink)] focus:outline-none"
              >
                {DECISION_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Main Content Area */}
        <div className="relative z-10 flex-1">
          {detailLoading ? (
            <div className="ws-glass-card flex items-center justify-center p-10 text-center">
              <p className="ws-label">Loading investigation conversation...</p>
            </div>
          ) : detailError && !detail ? (
            <div
              role="alert"
              className="ws-glass-card space-y-3 p-6 text-sm text-[var(--ws-ink)]"
            >
              <p className="ws-label text-[var(--ws-accent)]">
                Could not load investigation
              </p>
              <p className="text-xs leading-relaxed text-[var(--ws-muted)]">
                {detailError}
              </p>
              <div className="flex flex-wrap gap-2">
                {activeDecisionId && (
                  <button
                    type="button"
                    onClick={() => void fetchDecisionDetail(activeDecisionId)}
                    className="ws-btn-secondary"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleNewInvestigation}
                  className="ws-btn-primary"
                >
                  Start Fresh
                </button>
              </div>
            </div>
          ) : showWelcome ? (
            <section
              aria-label="Talk to CAVIL Welcome"
              className="flex flex-col items-center px-2 py-8 text-center sm:py-12"
            >
              <span className="ws-label">Decision Intelligence Agent</span>
              <h1 className="ws-display mt-3 text-3xl tracking-tight sm:text-4xl">
                Talk to CAVIL
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-[var(--ws-muted)]">
                Describe a product or feature bet to start an evidence-backed
                investigation, or select a saved decision above to interrogate
                assumptions, contradictions, and experiments.
              </p>

              <div className="mt-8 grid w-full gap-2.5 text-left sm:grid-cols-2">
                {SUGGESTED_ANALYTICAL_PROMPTS.map((promptText, index) => (
                  <button
                    key={promptText}
                    type="button"
                    onClick={() => handleSuggestedPromptClick(promptText)}
                    className={`ws-glass-card group flex items-start justify-between gap-3 p-3.5 text-left transition-all hover:border-[var(--ws-accent)]/40 hover:bg-white/90 ${
                      index === SUGGESTED_ANALYTICAL_PROMPTS.length - 1
                        ? "sm:col-span-2"
                        : ""
                    }`}
                  >
                    <span className="text-xs leading-relaxed text-[var(--ws-ink)] group-hover:text-[var(--ws-accent-hover)]">
                      {promptText}
                    </span>
                    <span
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 font-mono text-xs text-[var(--ws-muted)] group-hover:text-[var(--ws-accent)]"
                    >
                      →
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : (
            <section
              aria-label="Conversation Thread"
              className="space-y-5 pb-6"
            >
              {combinedMessages.map((msg) => {
                const isFounder = msg.role === "founder";
                const isLong =
                  msg.content.length > 420 ||
                  (msg.details && msg.details.length > 2);
                const isExpanded = Boolean(expandedMessages[msg.id]);
                const visibleDetails =
                  msg.details && !isExpanded
                    ? msg.details.slice(0, 2)
                    : msg.details;

                return (
                  <article
                    key={msg.id}
                    className={
                      isFounder
                        ? "ml-auto max-w-[85%] border-r-2 border-[var(--ws-accent)] pr-4 text-right"
                        : "mr-auto max-w-[92%] border-l-2 border-[var(--ws-line-strong)] pl-4"
                    }
                  >
                    <div
                      className={`flex items-center gap-2 ${
                        isFounder ? "justify-end" : "justify-start"
                      }`}
                    >
                      <span className="ws-label">
                        {isFounder ? "Founder" : "CAVIL"}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--ws-muted)]">
                        {formatMessageTime(msg.created_at)}
                      </span>
                    </div>

                    <p
                      className={`mt-1.5 whitespace-pre-wrap text-sm leading-relaxed ${
                        isFounder
                          ? "font-medium text-[var(--ws-ink)]"
                          : "text-[var(--ws-ink)]"
                      }`}
                    >
                      {isLong && !isExpanded && msg.content.length > 420
                        ? `${msg.content.slice(0, 420)}...`
                        : msg.content}
                    </p>

                    {visibleDetails && visibleDetails.length > 0 && (
                      <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-[var(--ws-muted)]">
                        {visibleDetails.map((line, i) => (
                          <li
                            key={`${msg.id}-detail-${i}`}
                            className="ws-neu-inset px-3 py-2 text-[var(--ws-ink)]"
                          >
                            {line}
                          </li>
                        ))}
                      </ul>
                    )}

                    {isLong && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(msg.id)}
                        className="mt-2 font-mono text-[11px] text-[var(--ws-accent)] hover:underline"
                      >
                        {isExpanded
                          ? "Collapse details"
                          : `Show full details${
                              msg.details && msg.details.length > 2
                                ? ` (${msg.details.length} items)`
                                : ""
                            }`}
                      </button>
                    )}

                    {msg.extracted_fields.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {msg.extracted_fields.map((field) => (
                          <span key={field} className="ws-pill text-[11px]">
                            Updated: {formatFieldLabel(field)}
                          </span>
                        ))}
                      </div>
                    )}

                    {!isFounder &&
                      (msg.chips?.length || activeDecisionId) && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {(
                            msg.chips ?? [
                              {
                                label: "Open Decision Brief",
                                href: `/decisions/${activeDecisionId}`,
                              },
                            ]
                          ).map((chip) => (
                            <Link
                              key={`${msg.id}-${chip.href}`}
                              href={chip.href}
                              className="ws-pill text-[11px] text-[var(--ws-accent)] transition-colors hover:bg-white"
                            >
                              {chip.label} →
                            </Link>
                          ))}
                        </div>
                      )}
                  </article>
                );
              })}

              {isSubmitting && (
                <div
                  role="status"
                  aria-live="polite"
                  className="mr-auto max-w-[85%] border-l-2 border-[var(--ws-accent)]/50 pl-4"
                >
                  <span className="ws-label">CAVIL</span>
                  <p className="mt-1 text-xs text-[var(--ws-muted)]">
                    Synthesizing from persisted investigation records...
                  </p>
                </div>
              )}

              <div ref={messagesEndRef} />
            </section>
          )}
        </div>

        {/* Bottom Composer Bar */}
        <div className="sticky bottom-3 z-20 mt-4">
          {submitError && (
            <div
              role="alert"
              className="ws-glass-card mb-2 flex flex-wrap items-center justify-between gap-2 border-[var(--ws-accent)]/40 px-3.5 py-2.5 text-xs"
            >
              <span className="text-[var(--ws-ink)]">{submitError}</span>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => void submitPrompt(lastFailedPrompt)}
                  className="ws-btn-secondary px-2.5 py-1 text-xs"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {validationError && (
            <p role="alert" className="mb-1.5 px-1 text-xs text-[var(--ws-accent)]">
              {validationError}
            </p>
          )}

          <form
            onSubmit={handleFormSubmit}
            className="ws-glass-panel p-3 sm:p-3.5"
          >
            {targetField && (
              <div className="mb-2 flex items-center justify-between rounded-[var(--ws-radius-sm)] bg-[var(--ws-accent-soft)] px-2.5 py-1 text-xs text-[var(--ws-accent-hover)]">
                <span>Replying to field: {formatFieldLabel(targetField)}</span>
                <button
                  type="button"
                  onClick={() => setTargetField(null)}
                  className="font-mono text-[11px] underline"
                >
                  Clear
                </button>
              </div>
            )}

            <label htmlFor="cavil-chat-composer" className="sr-only">
              Message CAVIL
            </label>
            <textarea
              ref={composerRef}
              id="cavil-chat-composer"
              rows={2}
              value={composerInput}
              onChange={(e) => {
                setComposerInput(e.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={handleKeyDown}
              disabled={isSubmitting}
              placeholder={
                activeDecisionId
                  ? "Ask about assumptions, contradictions, unknowns, or clarify your brief..."
                  : "Describe the product or feature bet you want CAVIL to investigate..."
              }
              className="ws-neu-inset w-full resize-none px-3.5 py-2.5 text-sm leading-relaxed text-[var(--ws-ink)] placeholder:text-[var(--ws-muted)] focus:outline-none"
            />

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {activeDecisionId ? (
                  <Link
                    href={`/decisions/${activeDecisionId}/sources`}
                    className="ws-pill text-[11px] text-[var(--ws-muted)] transition-colors hover:text-[var(--ws-ink)]"
                  >
                    + Add CSV / Source URLs
                  </Link>
                ) : (
                  <span className="text-[11px] text-[var(--ws-muted)]">
                    Press Enter to send · Shift+Enter for newline
                  </span>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="ws-btn-primary"
              >
                {isSubmitting
                  ? "Thinking..."
                  : activeDecisionId
                    ? "Send"
                    : "Start Investigation"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </WorkspaceShell>
  );
}
