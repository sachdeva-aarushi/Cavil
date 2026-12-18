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
  converseWithDecision,
  converseWithoutDecision,
  deleteDecision,
  getDecision,
  listDecisionInvestigations,
  listDecisions,
} from "@/lib/api/decisions";
import { getEvidenceMatrix } from "@/lib/api/evidence";
import { listExperiments } from "@/lib/api/experiments";
import {
  DECISION_TYPE_OPTIONS,
  formatFieldLabel,
  type BriefFieldKey,
  type ChatConverseExpandableDetails,
  type ChatConverseFinding,
  type ChatConverseResponse,
  type ChatConverseStage,
  type ChatConverseStageLink,
  type DecisionDetailResponse,
  type DecisionSummaryItem,
  type DecisionType,
  type InvestigationResponse,
} from "@/types/decision";
import type { EvidenceMatrixResponse } from "@/types/evidence";
import type { ExperimentSummary } from "@/types/experiment";

interface DecisionChatWorkspaceProps {
  initialDecisionId?: string | null;
}

interface StructuredChatEntry {
  id: string;
  role: "founder" | "cavil" | "system";
  summary: string;
  findings?: ChatConverseFinding[];
  expandable_details?: ChatConverseExpandableDetails | null;
  stage_links?: ChatConverseStageLink[];
  extracted_fields?: BriefFieldKey[];
  created_at: string;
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

function getConverseErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.status === 0 || err.status >= 500) {
      return "AI service temporarily unavailable.";
    }
    return err.message || "AI service temporarily unavailable.";
  }
  return "AI service temporarily unavailable.";
}

function formatMessageTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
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

function computeActiveChatStage(params: {
  activeDecisionId: string | null;
  detail: DecisionDetailResponse | null;
  investigations: InvestigationResponse[];
  matrix: EvidenceMatrixResponse | null;
  experiments: ExperimentSummary[];
}): ChatConverseStage {
  const { activeDecisionId, detail, investigations, matrix, experiments } =
    params;

  if (!activeDecisionId || !detail) {
    return "no_investigation";
  }

  if (experiments.length > 0) {
    return "experiment";
  }

  const hasMatrixData = Boolean(
    matrix &&
      ((matrix.items && matrix.items.length > 0) ||
        (matrix.hypothesis_groups && matrix.hypothesis_groups.length > 0)),
  );
  if (hasMatrixData) {
    return "evidence_matrix";
  }

  const hasHypotheses =
    investigations.length > 0 &&
    (investigations[0]?.hypotheses?.length ?? 0) > 0;
  if (hasHypotheses) {
    return "hypotheses";
  }

  return "decision_brief";
}

function buildStageSuggestedPrompts(
  stage: ChatConverseStage,
  detail: DecisionDetailResponse | null,
): string[] {
  switch (stage) {
    case "no_investigation":
      return [
        "We are a B2B SaaS team deciding whether to build an AI-assisted incident-remediation feature",
        "Help me structure a decision brief for a new feature bet",
        "What context do I need to evaluate a pricing change?",
      ];
    case "decision_brief": {
      const prompts: string[] = [];
      if (detail && detail.missing_fields.length > 0) {
        prompts.push(
          `Help me clarify ${detail.missing_fields[0].label.toLowerCase()} for this decision brief`,
        );
      }
      prompts.push(
        "What assumptions or missing context are still open in my decision brief?",
      );
      prompts.push(
        "What should I clarify before confirming this decision brief?",
      );
      return prompts.slice(0, 3);
    }
    case "hypotheses":
      return [
        "What are the biggest assumptions behind my current hypotheses?",
        "Which hypotheses have the highest impact if false?",
        "Are any critical assumptions missing from our current hypotheses?",
      ];
    case "evidence_matrix":
      return [
        "Which hypotheses have the weakest supporting evidence?",
        "What evidence contradicts our proposed direction?",
        "Which unverified or unresolved evidence items matter most?",
      ];
    case "experiment":
      return [
        "What experiment would help us resolve the biggest uncertainty?",
        "Are the primary metric, baseline, and guardrails well-defined?",
        "What unresolved uncertainties remain before approving this experiment?",
      ];
  }
}

function hasExpandableContent(
  details: ChatConverseExpandableDetails | null | undefined,
): boolean {
  if (!details) return false;
  return Boolean(
    (details.assumptions && details.assumptions.length > 0) ||
      (details.verified_findings && details.verified_findings.length > 0) ||
      (details.missing_info && details.missing_info.length > 0) ||
      (details.limitations && details.limitations.length > 0),
  );
}

function countExpandableItems(
  details: ChatConverseExpandableDetails | null | undefined,
): number {
  if (!details) return 0;
  return (
    (details.assumptions?.length ?? 0) +
    (details.verified_findings?.length ?? 0) +
    (details.missing_info?.length ?? 0) +
    (details.limitations?.length ?? 0)
  );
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

  const [investigations, setInvestigations] = useState<InvestigationResponse[]>(
    [],
  );
  const [matrix, setMatrix] = useState<EvidenceMatrixResponse | null>(null);
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([]);

  const [composerInput, setComposerInput] = useState("");
  const [selectedDecisionType, setSelectedDecisionType] =
    useState<DecisionType>("feature_rollout");
  const [targetField, setTargetField] = useState<BriefFieldKey | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const [sessionEntries, setSessionEntries] = useState<StructuredChatEntry[]>(
    [],
  );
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

  const loadDecisionStageContext = useCallback(async (decisionId: string) => {
    const [invRes, matrixRes, expRes] = await Promise.allSettled([
      listDecisionInvestigations(decisionId),
      getEvidenceMatrix(decisionId),
      listExperiments(decisionId),
    ]);
    setInvestigations(invRes.status === "fulfilled" ? invRes.value.items : []);
    setMatrix(matrixRes.status === "fulfilled" ? matrixRes.value : null);
    setExperiments(expRes.status === "fulfilled" ? expRes.value.items : []);
  }, []);

  const fetchDecisionDetail = useCallback(
    async (decisionId: string) => {
      setDetailLoading(true);
      setDetailError(null);
      try {
        const data = await getDecision(decisionId);
        setDetail(data);
        setSessionEntries(
          data.messages.map((msg) => ({
            id: msg.message_id,
            role: msg.role,
            summary: msg.content,
            extracted_fields: msg.extracted_fields,
            created_at: msg.created_at,
          })),
        );
        void loadDecisionStageContext(decisionId);
      } catch (err) {
        setDetailError(getErrorMessage(err));
      } finally {
        setDetailLoading(false);
      }
    },
    [loadDecisionStageContext],
  );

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
    async function loadInitial(id: string) {
      try {
        const data = await getDecision(id);
        if (!cancelled) {
          setDetail(data);
          setDetailError(null);
          setSessionEntries(
            data.messages.map((msg) => ({
              id: msg.message_id,
              role: msg.role,
              summary: msg.content,
              extracted_fields: msg.extracted_fields,
              created_at: msg.created_at,
            })),
          );
          void loadDecisionStageContext(id);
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
      void loadInitial(activeDecisionId);
    }

    return () => {
      cancelled = true;
    };
  }, [activeDecisionId, loadDecisionStageContext]);

  useEffect(() => {
    if (sessionEntries.length > 0 || isSubmitting) {
      messagesEndRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [sessionEntries.length, isSubmitting]);

  const handleNewInvestigation = useCallback(() => {
    setActiveDecisionId(null);
    setDetail(null);
    setInvestigations([]);
    setMatrix(null);
    setExperiments([]);
    setSessionEntries([]);
    setComposerInput("");
    setTargetField(null);
    setSubmitError(null);
    setLastFailedPrompt(null);
    setValidationError(null);
    router.push("/chat");
  }, [router]);

  const handleSelectDecision = useCallback(
    (decisionId: string) => {
      setActiveDecisionId(decisionId);
      setDetailLoading(true);
      setDetailError(null);
      setSessionEntries([]);
      setTargetField(null);
      setSubmitError(null);
      setLastFailedPrompt(null);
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

      const userTurnId = `user-${Date.now()}`;
      const userEntry: StructuredChatEntry = {
        id: userTurnId,
        role: "founder",
        summary: trimmed,
        created_at: new Date().toISOString(),
      };

      setSessionEntries((prev) => [...prev, userEntry]);
      setComposerInput("");

      try {
        let response: ChatConverseResponse;

        if (!activeDecisionId || !detail) {
          response = await converseWithoutDecision(
            trimmed,
            selectedDecisionType,
          );

          const resolvedDecision = response.decision ?? null;
          const resolvedId =
            resolvedDecision?.decision_id ?? response.decision_id ?? null;

          if (resolvedDecision) {
            setDetail(resolvedDecision);
          } else if (resolvedId) {
            try {
              const fetched = await getDecision(resolvedId);
              setDetail(fetched);
            } catch {
              // Keep chat flow resilient if detail fetch fails
            }
          }

          if (resolvedId) {
            setActiveDecisionId(resolvedId);
            void fetchDecisionList();
            void loadDecisionStageContext(resolvedId);
            router.replace(`/chat?id=${encodeURIComponent(resolvedId)}`);
          }
        } else {
          response = await converseWithDecision(
            activeDecisionId,
            trimmed,
            targetField,
          );
          setTargetField(null);

          if (response.decision) {
            setDetail(response.decision);
            void fetchDecisionList();
          } else if (response.brief_updated) {
            try {
              const refreshed = await getDecision(activeDecisionId);
              setDetail(refreshed);
              void fetchDecisionList();
            } catch {
              // Ignore secondary refresh failure
            }
          }
        }

        const cavilEntry: StructuredChatEntry = {
          id: `cavil-${Date.now()}`,
          role: "cavil",
          summary: response.summary,
          findings: response.findings,
          expandable_details: response.expandable_details,
          stage_links: response.stage_links,
          extracted_fields: response.extracted_fields,
          created_at: response.created_at ?? new Date().toISOString(),
        };

        setSessionEntries((prev) => [...prev, cavilEntry]);
      } catch (err) {
        setSessionEntries((prev) =>
          prev.filter((entry) => entry.id !== userTurnId),
        );
        setComposerInput(trimmed);
        setSubmitError(getConverseErrorMessage(err));
        setLastFailedPrompt(trimmed);
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      activeDecisionId,
      detail,
      fetchDecisionList,
      loadDecisionStageContext,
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

  const activeChatStage = useMemo(
    () =>
      computeActiveChatStage({
        activeDecisionId,
        detail,
        investigations,
        matrix,
        experiments,
      }),
    [activeDecisionId, detail, investigations, matrix, experiments],
  );

  const suggestedPrompts = useMemo(
    () => buildStageSuggestedPrompts(activeChatStage, detail),
    [activeChatStage, detail],
  );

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

  const showWelcome = !detailLoading && sessionEntries.length === 0;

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
      <div
        className={`relative mx-auto flex w-full max-w-3xl flex-col justify-between pb-2 pt-2 ${
          activeDecisionId
            ? "h-[calc(100vh-10.5rem)]"
            : "h-[calc(100vh-7.5rem)]"
        }`}
      >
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
        <div className="relative z-10 mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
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

        {/* Independently Scrollable Message List Container */}
        <div className="relative z-10 min-h-0 flex-1 overflow-y-auto pr-1">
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
              className="flex flex-col items-center px-2 py-6 text-center sm:py-10"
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

              <div className="mt-7 grid w-full gap-2.5 text-left sm:grid-cols-2">
                {suggestedPrompts.map((promptText, index) => (
                  <button
                    key={promptText}
                    type="button"
                    onClick={() => handleSuggestedPromptClick(promptText)}
                    className={`ws-glass-card group flex items-start justify-between gap-3 p-3.5 text-left transition-all hover:border-[var(--ws-accent)]/40 hover:bg-white/90 ${
                      suggestedPrompts.length % 2 === 1 &&
                      index === suggestedPrompts.length - 1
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
              className="space-y-5 pb-4"
            >
              {sessionEntries.map((msg) => {
                const isFounder = msg.role === "founder";
                const expandableCount = countExpandableItems(
                  msg.expandable_details,
                );
                const hasDetails = hasExpandableContent(msg.expandable_details);
                const isExpanded = Boolean(expandedMessages[msg.id]);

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

                    {/* Concise Summary */}
                    <p
                      className={`mt-1.5 whitespace-pre-wrap text-sm leading-relaxed ${
                        isFounder
                          ? "font-medium text-[var(--ws-ink)]"
                          : "text-[var(--ws-ink)]"
                      }`}
                    >
                      {msg.summary}
                    </p>

                    {/* Structured Findings List */}
                    {!isFounder && msg.findings && msg.findings.length > 0 && (
                      <ul className="mt-3 space-y-2">
                        {msg.findings.map((finding, idx) => (
                          <li
                            key={`${msg.id}-finding-${idx}`}
                            className="ws-neu-inset space-y-1.5 px-3 py-2.5 text-xs text-[var(--ws-ink)]"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              {finding.title && (
                                <span className="font-medium text-[var(--ws-ink)]">
                                  {finding.title}
                                </span>
                              )}
                              {finding.source_name && (
                                <span className="ws-pill text-[10px]">
                                  {finding.source_name}
                                </span>
                              )}
                              {finding.relation && (
                                <span className="ws-pill text-[10px] uppercase">
                                  {finding.relation}
                                </span>
                              )}
                              {finding.status && (
                                <span className="ws-pill text-[10px]">
                                  {finding.status}
                                </span>
                              )}
                            </div>

                            <p className="leading-relaxed text-[var(--ws-ink)]">
                              {finding.text}
                            </p>

                            {(finding.locator ||
                              isSafeHttpUrl(finding.canonical_url)) && (
                              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--ws-muted)]">
                                {finding.locator && (
                                  <span>Locator: {finding.locator}</span>
                                )}
                                {isSafeHttpUrl(finding.canonical_url) && (
                                  <a
                                    href={finding.canonical_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[var(--ws-accent)] underline hover:text-[var(--ws-accent-hover)]"
                                  >
                                    View source ↗
                                  </a>
                                )}
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Collapsible Expandable Details */}
                    {!isFounder && hasDetails && (
                      <div className="mt-2.5">
                        <button
                          type="button"
                          onClick={() => toggleExpand(msg.id)}
                          aria-expanded={isExpanded}
                          className="font-mono text-[11px] text-[var(--ws-accent)] hover:underline"
                        >
                          {isExpanded
                            ? "Hide details"
                            : `Show assumptions, missing info & limitations (${expandableCount})`}
                        </button>

                        {isExpanded && msg.expandable_details && (
                          <div className="mt-2 space-y-2 rounded-[var(--ws-radius-sm)] border border-[var(--ws-line)] bg-white/70 p-3 text-xs">
                            {msg.expandable_details.verified_findings &&
                              msg.expandable_details.verified_findings.length >
                                0 && (
                                <div>
                                  <p className="ws-label text-[10px]">
                                    Verified Findings
                                  </p>
                                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--ws-ink)]">
                                    {msg.expandable_details.verified_findings.map(
                                      (item, i) => (
                                        <li key={`${msg.id}-vf-${i}`}>{item}</li>
                                      ),
                                    )}
                                  </ul>
                                </div>
                              )}

                            {msg.expandable_details.assumptions &&
                              msg.expandable_details.assumptions.length > 0 && (
                                <div>
                                  <p className="ws-label text-[10px]">
                                    Assumptions
                                  </p>
                                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--ws-ink)]">
                                    {msg.expandable_details.assumptions.map(
                                      (item, i) => (
                                        <li key={`${msg.id}-as-${i}`}>{item}</li>
                                      ),
                                    )}
                                  </ul>
                                </div>
                              )}

                            {msg.expandable_details.missing_info &&
                              msg.expandable_details.missing_info.length > 0 && (
                                <div>
                                  <p className="ws-label text-[10px]">
                                    Missing Info
                                  </p>
                                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--ws-muted)]">
                                    {msg.expandable_details.missing_info.map(
                                      (item, i) => (
                                        <li key={`${msg.id}-mi-${i}`}>{item}</li>
                                      ),
                                    )}
                                  </ul>
                                </div>
                              )}

                            {msg.expandable_details.limitations &&
                              msg.expandable_details.limitations.length > 0 && (
                                <div>
                                  <p className="ws-label text-[10px]">
                                    Limitations
                                  </p>
                                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--ws-muted)]">
                                    {msg.expandable_details.limitations.map(
                                      (item, i) => (
                                        <li key={`${msg.id}-lim-${i}`}>
                                          {item}
                                        </li>
                                      ),
                                    )}
                                  </ul>
                                </div>
                              )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Extracted Brief Fields */}
                    {msg.extracted_fields &&
                      msg.extracted_fields.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {msg.extracted_fields.map((field) => (
                            <span key={field} className="ws-pill text-[11px]">
                              Updated: {formatFieldLabel(field)}
                            </span>
                          ))}
                        </div>
                      )}

                    {/* Stage Links */}
                    {!isFounder &&
                      ((msg.stage_links && msg.stage_links.length > 0) ||
                        activeDecisionId) && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {(msg.stage_links && msg.stage_links.length > 0
                            ? msg.stage_links
                            : activeDecisionId
                              ? [
                                  {
                                    label: "Open Decision Brief",
                                    href: `/decisions/${activeDecisionId}`,
                                  },
                                ]
                              : []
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
                    Analysis in progress...
                  </p>
                </div>
              )}

              <div ref={messagesEndRef} />
            </section>
          )}
        </div>

        {/* Bottom Composer Bar */}
        <div className="mt-3 shrink-0">
          {!showWelcome && suggestedPrompts.length > 0 && (
            <div
              aria-label="Stage suggested prompts"
              className="mb-2 flex flex-wrap gap-1.5"
            >
              {suggestedPrompts.map((promptText) => (
                <button
                  key={promptText}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSuggestedPromptClick(promptText)}
                  className="ws-pill text-left text-[11px] text-[var(--ws-ink)] transition-colors hover:border-[var(--ws-accent)]/40 hover:bg-white disabled:opacity-50"
                >
                  {promptText}
                </button>
              ))}
            </div>
          )}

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
            <p
              role="alert"
              className="mb-1.5 px-1 text-xs text-[var(--ws-accent)]"
            >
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
                  ? "Analysis in progress..."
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
