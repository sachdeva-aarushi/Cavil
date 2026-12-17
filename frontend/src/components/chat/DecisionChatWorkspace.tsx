"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WireframeWave } from "@/components/brand/WireframeWave";
import {
  DecisionBriefPanel,
  type ResearchGateResult,
} from "@/components/brief/DecisionBriefPanel";
import { HypothesisBoard } from "@/components/decision/HypothesisBoard";
import { ResearchRunPanel } from "@/components/decision/ResearchRunPanel";
import {
  WorkspaceShell,
  type WorkspaceStatusPill,
} from "@/components/workspace/WorkspaceShell";
import {
  ApiClientError,
  confirmDecision,
  createDecision,
  deleteDecision,
  getDecision,
  listDecisionInvestigations,
  listDecisions,
  restartDecision,
  sendDecisionMessage,
  triggerInvestigationGate,
  updateDecision,
} from "@/lib/api/decisions";
import {
  listInvestigationResearchRuns,
  startResearchRun,
} from "@/lib/api/research";
import {
  DECISION_TYPE_OPTIONS,
  formatFieldLabel,
  type BriefFieldKey,
  type DecisionDetailResponse,
  type DecisionSummaryItem,
  type DecisionType,
  type InvestigationResponse,
  type UpdateDecisionPayload,
} from "@/types/decision";
import type { ResearchRunResponse } from "@/types/research";

interface DecisionChatWorkspaceProps {
  initialDecisionId?: string | null;
}

const SUGGESTED_PROMPTS = [
  {
    title: "AI Incident Remediation",
    decisionType: "feature_rollout" as DecisionType,
    prompt:
      "We are Northstar Deploy, a B2B SaaS incident-management platform. Should we build automated AI incident remediation for mid-market DevOps teams to reduce mean time to resolution by 30%, or start with human-approved runbook drafts? Constraints: 2 engineers for 6 weeks, SOC2 approval audit trail required.",
  },
  {
    title: "Self-Serve Enterprise Audit",
    decisionType: "feature_rollout" as DecisionType,
    prompt:
      "Test whether our support tickets and competitor docs justify building self-serve SOC2 export workflows this quarter for compliance-conscious SaaS buyers.",
  },
  {
    title: "Usage-Based Pricing Shift",
    decisionType: "pricing_packaging" as DecisionType,
    prompt:
      "Challenge the assumption that seat-based mid-market accounts want usage-based billing for automated alert triage.",
  },
  {
    title: "Disconfirming Competitor Check",
    decisionType: "workflow_change" as DecisionType,
    prompt:
      "What evidence would disconfirm demand for an in-app incident postmortem generator compared to existing GitHub workflows?",
  },
] as const;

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
    return { label: "Ready · New Brief", tone: "idle" };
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

  const [newPromptInput, setNewPromptInput] = useState("");
  const [selectedDecisionType, setSelectedDecisionType] =
    useState<DecisionType>("feature_rollout");
  const [intakeValidationError, setIntakeValidationError] = useState<
    string | null
  >(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [replyInput, setReplyInput] = useState("");
  const [targetField, setTargetField] = useState<BriefFieldKey | null>(null);
  const [replyValidationError, setReplyValidationError] = useState<
    string | null
  >(null);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [isTestingGate, setIsTestingGate] = useState(false);
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(
    null,
  );
  const [briefActionError, setBriefActionError] = useState<string | null>(null);
  const [gateResult, setGateResult] = useState<ResearchGateResult | null>(null);
  const [investigation, setInvestigation] =
    useState<InvestigationResponse | null>(null);
  const [investigationLoading, setInvestigationLoading] = useState(false);
  const [investigationError, setInvestigationError] = useState<string | null>(
    null,
  );
  const [researchRun, setResearchRun] = useState<ResearchRunResponse | null>(
    null,
  );
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchStarting, setResearchStarting] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);

  const [mobileTab, setMobileTab] = useState<"chat" | "brief">("chat");

  const intakeInputRef = useRef<HTMLTextAreaElement | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);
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

  const fetchExistingInvestigations = useCallback(async (decisionId: string) => {
    setInvestigationLoading(true);
    setInvestigationError(null);
    try {
      const listRes = await listDecisionInvestigations(decisionId);
      if (listRes.items.length > 0) {
        setInvestigation(listRes.items[0]);
      } else {
        setInvestigation(null);
      }
    } catch {
      // Non-fatal on initial load: user can still trigger interpretation manually.
    } finally {
      setInvestigationLoading(false);
    }
  }, []);

  const fetchDecisionDetail = useCallback(
    async (decisionId: string) => {
      setDetailLoading(true);
      setDetailError(null);
      setBriefActionError(null);
      setGateResult(null);
      setTargetField(null);
      setInvestigation(null);
      setInvestigationError(null);
      setResearchRun(null);
      setResearchError(null);
      try {
        const response = await getDecision(decisionId);
        setActiveDecisionId(response.decision_id);
        setDetail(response);
        if (response.status === "confirmed") {
          void fetchExistingInvestigations(response.decision_id);
        }
      } catch (err) {
        setDetail(null);
        setDetailError(getErrorMessage(err));
      } finally {
        setDetailLoading(false);
      }
    },
    [fetchExistingInvestigations],
  );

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

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!initialDecisionId) return;
    let cancelled = false;

    (async () => {
      try {
        const response = await getDecision(initialDecisionId);
        if (!cancelled) {
          setActiveDecisionId(response.decision_id);
          setDetail(response);
          setDetailError(null);
          if (response.status === "confirmed") {
            void fetchExistingInvestigations(response.decision_id);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setDetail(null);
          setDetailError(getErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setDetailLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialDecisionId, fetchExistingInvestigations]);

  useEffect(() => {
    const investigationId = investigation?.investigation_id;
    if (!investigationId) {
      return;
    }

    let cancelled = false;

    (async () => {
      setResearchLoading(true);
      setResearchError(null);
      try {
        const res = await listInvestigationResearchRuns(investigationId);
        if (!cancelled) {
          setResearchRun(res.items.length > 0 ? res.items[0] : null);
        }
      } catch (err) {
        if (!cancelled) {
          setResearchError(getErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setResearchLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [investigation?.investigation_id]);

  useEffect(() => {
    if (detail?.messages.length) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [detail?.messages.length]);

  const upsertSummaryFromDetail = (nextDetail: DecisionDetailResponse) => {
    const missingRequiredCount = nextDetail.missing_fields.filter(
      (item) => item.severity === "required",
    ).length;

    const summary: DecisionSummaryItem = {
      decision_id: nextDetail.decision_id,
      title: nextDetail.title,
      status: nextDetail.status,
      can_confirm: nextDetail.can_confirm,
      research_unlocked: nextDetail.research_gate.research_unlocked,
      missing_required_count: missingRequiredCount,
      created_at: nextDetail.created_at,
      updated_at: nextDetail.updated_at,
    };

    setDecisions((prev) => {
      const remaining = prev.filter(
        (item) => item.decision_id !== summary.decision_id,
      );
      return [summary, ...remaining];
    });
  };

  const handleSelectSuggestedPrompt = (
    prompt: string,
    decisionType: DecisionType,
  ) => {
    setNewPromptInput(prompt);
    setSelectedDecisionType(decisionType);
    setIntakeValidationError(null);
    setCreateError(null);
    intakeInputRef.current?.focus();
  };

  const submitCreateDecision = async () => {
    const trimmed = newPromptInput.trim();
    if (trimmed.length < 10) {
      setIntakeValidationError(
        "Describe your product bet in at least a short sentence (10+ characters) so CAVIL can extract a Decision Brief.",
      );
      intakeInputRef.current?.focus();
      return;
    }

    setIntakeValidationError(null);
    setCreateError(null);
    setIsCreating(true);

    try {
      const created = await createDecision({
        initial_prompt: trimmed,
        brief: { decision_type: selectedDecisionType },
      });
      setDetail(created);
      setActiveDecisionId(created.decision_id);
      setNewPromptInput("");
      upsertSummaryFromDetail(created);
      router.push(`/decisions/${created.decision_id}`);
    } catch (err) {
      setCreateError(getErrorMessage(err));
    } finally {
      setIsCreating(false);
    }
  };

  const handleCreateSubmit = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    await submitCreateDecision();
  };

  const submitReplyMessage = async () => {
    if (!detail || isSendingReply) return;
    const trimmed = replyInput.trim();
    if (!trimmed) {
      setReplyValidationError("Enter a response or update before sending.");
      replyInputRef.current?.focus();
      return;
    }

    const activeTargetField = targetField;

    setReplyValidationError(null);
    setSendError(null);
    setBriefActionError(null);
    setGateResult(null);
    setIsSendingReply(true);

    try {
      const updated = await sendDecisionMessage(detail.decision_id, {
        content: trimmed,
        target_field: activeTargetField,
      });
      setDetail(updated);
      setReplyInput("");
      setTargetField(null);
      upsertSummaryFromDetail(updated);
    } catch (err) {
      setSendError(getErrorMessage(err));
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleReplySubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitReplyMessage();
  };

  const handleSaveBriefEdit = async (
    payload: UpdateDecisionPayload,
  ): Promise<boolean> => {
    if (!detail) return false;
    setIsSavingEdit(true);
    setBriefActionError(null);
    setGateResult(null);

    try {
      const updated = await updateDecision(detail.decision_id, payload);
      setDetail(updated);
      upsertSummaryFromDetail(updated);
      return true;
    } catch (err) {
      setBriefActionError(getErrorMessage(err));
      return false;
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmBrief = async () => {
    if (!detail) return;
    setIsConfirming(true);
    setBriefActionError(null);
    setGateResult(null);

    try {
      const updated = await confirmDecision(detail.decision_id);
      setDetail(updated);
      upsertSummaryFromDetail(updated);
    } catch (err) {
      setBriefActionError(getErrorMessage(err));
    } finally {
      setIsConfirming(false);
    }
  };

  const handleRestartBrief = async () => {
    if (!detail) return;
    setIsRestarting(true);
    setBriefActionError(null);
    setGateResult(null);
    setInvestigation(null);
    setInvestigationError(null);
    setResearchRun(null);
    setResearchError(null);

    try {
      const updated = await restartDecision(detail.decision_id);
      setDetail(updated);
      setTargetField(null);
      upsertSummaryFromDetail(updated);
    } catch (err) {
      setBriefActionError(getErrorMessage(err));
    } finally {
      setIsRestarting(false);
    }
  };

  const handleTriggerResearchGate = async () => {
    if (!detail) return;
    setIsTestingGate(true);
    setGateResult(null);
    setInvestigationError(null);

    try {
      const res = await triggerInvestigationGate(detail.decision_id);
      setInvestigation(res);
      const isOpen =
        res.research_unlocked ?? detail.research_gate.research_unlocked;
      const summaryMessage =
        res.message ??
        `Generated ${res.hypotheses.length} falsifiable hypotheses (${res.investigation_id}).`;
      setGateResult({
        kind: isOpen ? "ready" : "blocked",
        statusCode: 200,
        message: summaryMessage,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        const gateKind =
          err.status === 501 && err.code === "HYPOTHESIS_ENGINE_PENDING"
            ? "ready"
            : err.status === 409
              ? "blocked"
              : "error";
        setGateResult({
          kind: gateKind,
          statusCode: err.status,
          message: err.message,
        });
        if (gateKind === "error") {
          setInvestigationError(err.message);
        }
      } else {
        const msg = getErrorMessage(err);
        setGateResult({
          kind: "error",
          message: msg,
        });
        setInvestigationError(msg);
      }
    } finally {
      setIsTestingGate(false);
    }
  };

  const handleStartResearch = async () => {
    if (!investigation?.investigation_id || researchStarting) return;
    setResearchStarting(true);
    setResearchError(null);
    try {
      const created = await startResearchRun(investigation.investigation_id, {});
      setResearchRun(created);
    } catch (err) {
      setResearchError(getErrorMessage(err));
    } finally {
      setResearchStarting(false);
    }
  };

  const handleNewInvestigation = () => {
    setActiveDecisionId(null);
    setDetail(null);
    setDetailError(null);
    setCreateError(null);
    setSendError(null);
    setBriefActionError(null);
    setGateResult(null);
    setInvestigation(null);
    setInvestigationError(null);
    setResearchRun(null);
    setResearchError(null);
    setTargetField(null);
    setMobileTab("chat");

    if (initialDecisionId) {
      router.push("/chat");
    } else {
      setTimeout(() => {
        intakeInputRef.current?.focus();
      }, 0);
    }
  };

  const handleSelectDecision = (decisionId: string) => {
    setMobileTab("chat");
    if (decisionId === activeDecisionId && detail) return;
    router.push(`/decisions/${decisionId}`);
  };

  const handleDeleteDecision = async (decisionId: string) => {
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
      setBriefActionError(getErrorMessage(err));
    } finally {
      setDeletingDecisionId(null);
    }
  };

  const handleFocusMissingField = (field: BriefFieldKey) => {
    setTargetField(field);
    setReplyValidationError(null);
    setMobileTab("chat");
    setTimeout(() => {
      replyInputRef.current?.focus();
    }, 0);
  };

  const activeMissingFieldObj = targetField
    ? detail?.missing_fields.find((item) => item.field === targetField) ?? null
    : null;

  const statusPill = deriveStatusPill({
    detail,
    detailLoading,
    decisionsError,
    detailError,
  });

  const missingRequiredCount = detail
    ? detail.missing_fields.filter((m) => m.severity === "required").length
    : 0;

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
      {/* Ambient WireframeWave behind chat canvas */}
      <div className="pointer-events-none fixed inset-0 z-0 opacity-75">
        <WireframeWave variant="ambient" />
      </div>

      {/* State 1: Loading an existing decision */}
      {activeDecisionId && detailLoading && (
        <div
          role="status"
          aria-live="polite"
          className="relative z-10 flex flex-1 items-center justify-center p-6"
        >
          <div className="w-full max-w-md rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface-translucent)] p-6 text-center">
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-accent)]">
              Loading Investigation
            </p>
            <p className="mt-2 font-mono text-sm text-[var(--cavil-white)]">
              {activeDecisionId}
            </p>
            <p className="mt-1 text-xs text-[var(--cavil-dark-muted)]">
              Retrieving conversation history and Decision Brief...
            </p>
          </div>
        </div>
      )}

      {/* State 2: Error loading an existing decision */}
      {activeDecisionId && !detailLoading && detailError && (
        <div className="relative z-10 flex flex-1 items-center justify-center p-6">
          <div
            role="alert"
            className="w-full max-w-lg rounded-[var(--cavil-radius-md)] border border-[var(--cavil-accent)] bg-[var(--cavil-dark-surface-translucent)] p-6"
          >
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-accent)]">
              Investigation Unavailable
            </p>
            <h1 className="font-editorial mt-2 text-2xl text-[var(--cavil-white)]">
              Could not load {activeDecisionId}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--cavil-dark-muted)]">
              {detailError}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void fetchDecisionDetail(activeDecisionId)}
                className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={handleNewInvestigation}
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-dark-hover)]"
              >
                Start New Investigation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* State 3: Empty / New Investigation Intake */}
      {!activeDecisionId && !detailLoading && (
        <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col justify-between px-5 py-10 sm:px-8 sm:py-14">
          <div className="my-auto flex flex-col items-center">
            <div className="max-w-2xl text-center">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--cavil-dark-muted)]">
                Stage 01 · Decision Intake
              </p>
              <h1 className="font-editorial mt-3 text-3xl leading-tight text-[var(--cavil-white)] sm:text-5xl">
                What product bet are we testing?
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-[var(--cavil-dark-muted)] sm:text-base">
                Describe your company context, proposed feature or change,
                target segment, and expected outcome. CAVIL extracts a
                structured Decision Brief and waits for confirmation before
                research begins.
              </p>
            </div>

            {/* 4 Suggested investigation prompt cards */}
            <section
              aria-label="Suggested investigation prompts"
              className="mt-9 grid w-full gap-3 sm:grid-cols-2"
            >
              {SUGGESTED_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() =>
                    handleSelectSuggestedPrompt(item.prompt, item.decisionType)
                  }
                  className="group rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface-translucent)] p-4 text-left transition-colors hover:border-[var(--cavil-dark-line-strong)] hover:bg-[var(--cavil-dark-hover)]"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--cavil-white)]">
                      {item.title}
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-dark-muted)] group-hover:text-[var(--cavil-white)]">
                      Fill prompt
                    </span>
                  </span>
                  <span className="mt-1.5 block text-xs leading-relaxed text-[var(--cavil-dark-muted)]">
                    {item.prompt}
                  </span>
                </button>
              ))}
            </section>
          </div>

          {/* Wide Intake Composer */}
          <form
            onSubmit={handleCreateSubmit}
            className="mt-10 w-full space-y-3"
            aria-label="New decision investigation form"
          >
            {/* Decision Type Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-dark-muted)]">
                  Bet type:
                </span>
                {DECISION_TYPE_OPTIONS.map((opt) => {
                  const selected = selectedDecisionType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setSelectedDecisionType(opt.value)}
                      className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 text-xs transition-colors ${
                        selected
                          ? "border-[var(--cavil-accent)] bg-[var(--cavil-dark-surface)] text-[var(--cavil-white)]"
                          : "border-[var(--cavil-dark-line)] bg-transparent text-[var(--cavil-dark-muted)] hover:border-[var(--cavil-dark-line-strong)] hover:text-[var(--cavil-white)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {intakeValidationError && (
              <p
                role="alert"
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-dark-surface)] px-3 py-2 text-xs text-[var(--cavil-white)]"
              >
                {intakeValidationError}
              </p>
            )}

            {createError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-dark-surface)] px-3.5 py-2.5 text-xs"
              >
                <span className="text-[var(--cavil-white)]">{createError}</span>
                <button
                  type="button"
                  onClick={() => void submitCreateDecision()}
                  disabled={isCreating}
                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] px-2.5 py-1 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-dark-hover)]"
                >
                  Retry
                </button>
              </div>
            )}

            <label htmlFor="decision-prompt-input" className="sr-only">
              Describe the product decision or hypothesis to investigate
            </label>
            <div className="flex flex-col gap-2.5 rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-dark-surface-translucent)] p-2.5 transition-colors focus-within:border-[var(--cavil-white)]/50 sm:flex-row sm:items-end">
              <textarea
                ref={intakeInputRef}
                id="decision-prompt-input"
                rows={3}
                value={newPromptInput}
                onChange={(e) => {
                  setNewPromptInput(e.target.value);
                  if (intakeValidationError) setIntakeValidationError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submitCreateDecision();
                  }
                }}
                disabled={isCreating}
                placeholder="Describe the feature bet, company context, target segment, desired outcome, and constraints..."
                className="w-full resize-none bg-transparent px-2.5 py-1.5 text-sm leading-relaxed text-[var(--cavil-white)] placeholder:text-[var(--cavil-dark-muted)] focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isCreating || !newPromptInput.trim()}
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-5 text-sm font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isCreating ? "Starting Brief..." : "Start Brief"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* State 4: Active Decision Workspace (2-column desktop + mobile tabs) */}
      {detail && !detailLoading && (
        <div className="relative z-10 flex flex-1 flex-col">
          {/* Stage 02 Evidence Intake Navigation Bar when Brief is Confirmed */}
          {detail.status === "confirmed" && (
            <div className="border-b border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface-translucent)] px-4 py-3 lg:px-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-white)]">
                    Stage 02 Unlocked · Evidence Intake
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--cavil-dark-muted)]">
                    Upload internal CSV exports or fetch bounded public URLs
                    for {detail.decision_id}.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/decisions/${detail.decision_id}/sources`}
                    className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
                  >
                    Open Evidence Intake →
                  </Link>
                  <Link
                    href={`/decisions/${detail.decision_id}/evidence`}
                    className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:border-[var(--cavil-white)]/50 hover:bg-[var(--cavil-dark-hover)]"
                  >
                    {researchRun
                      ? "Open Evidence Matrix →"
                      : "Stage 04: Evidence Matrix →"}
                  </Link>
                </div>
              </div>
            </div>
          )}

          {/* Mobile tab switcher */}
          <div className="border-b border-[var(--cavil-dark-line)] bg-[var(--cavil-black)]/90 px-4 py-2.5 lg:hidden">
            <div
              role="tablist"
              aria-label="Workspace views"
              className="grid grid-cols-2 gap-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === "chat"}
                onClick={() => setMobileTab("chat")}
                className={`rounded-[var(--cavil-radius-sm)] border px-3 py-2 text-xs font-medium transition-colors ${
                  mobileTab === "chat"
                    ? "border-[var(--cavil-accent)] bg-[var(--cavil-dark-surface)] text-[var(--cavil-white)]"
                    : "border-[var(--cavil-dark-line)] text-[var(--cavil-dark-muted)]"
                }`}
              >
                Conversation ({detail.messages.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileTab === "brief"}
                onClick={() => setMobileTab("brief")}
                className={`flex items-center justify-center gap-2 rounded-[var(--cavil-radius-sm)] border px-3 py-2 text-xs font-medium transition-colors ${
                  mobileTab === "brief"
                    ? "border-[var(--cavil-accent)] bg-[var(--cavil-dark-surface)] text-[var(--cavil-white)]"
                    : "border-[var(--cavil-dark-line)] text-[var(--cavil-dark-muted)]"
                }`}
              >
                <span>Decision Brief</span>
                <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] px-1.5 py-0.5 font-mono text-[10px]">
                  {detail.status === "confirmed"
                    ? "Confirmed"
                    : `${missingRequiredCount} missing`}
                </span>
              </button>
            </div>
          </div>

          <div className="grid flex-1 gap-5 p-4 lg:grid-cols-12 lg:items-start lg:gap-6 lg:p-6">
            {/* Left 7 cols: Chat Conversation */}
            <section
              aria-label="Decision intake conversation"
              className={`flex flex-col justify-between rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface-translucent)] lg:sticky lg:top-20 lg:col-span-7 lg:h-[calc(100vh-7rem)] ${
                mobileTab === "chat" ? "flex" : "hidden lg:flex"
              }`}
            >
              {/* Conversation Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cavil-dark-line)] px-5 py-3.5">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                    Intake Thread · {detail.decision_id}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-[var(--cavil-white)]">
                    {detail.title}
                  </p>
                </div>

                <span className="font-mono text-[11px] text-[var(--cavil-dark-muted)]">
                  {detail.missing_fields.length === 0
                    ? "All brief fields captured"
                    : `${detail.missing_fields.length} open gap${detail.missing_fields.length === 1 ? "" : "s"}`}
                </span>
              </div>

              {/* Chronological Messages */}
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                {detail.messages.length === 0 ? (
                  <div className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-dark-line)] p-5 text-xs text-[var(--cavil-dark-muted)]">
                    No messages recorded for this brief yet. Send an update
                    below to populate the Decision Brief.
                  </div>
                ) : (
                  detail.messages.map((msg) => {
                    const isFounder = msg.role === "founder";
                    const askedDetails = msg.asked_fields
                      .map((fieldKey) => {
                        const match = detail.missing_fields.find(
                          (m) => m.field === fieldKey,
                        );
                        return match
                          ? match.question
                          : `${formatFieldLabel(fieldKey)} (captured)`;
                      })
                      .filter(Boolean);

                    return (
                      <article
                        key={msg.message_id}
                        className={`rounded-[var(--cavil-radius-sm)] border p-4 ${
                          isFounder
                            ? "border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)]"
                            : "border-[var(--cavil-dark-line)] bg-[var(--cavil-black)]/85"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`font-mono text-[11px] font-medium uppercase tracking-wider ${
                              isFounder
                                ? "text-[var(--cavil-white)]"
                                : "text-[var(--cavil-accent)]"
                            }`}
                          >
                            {isFounder
                              ? "Founder"
                              : msg.role === "system"
                                ? "System"
                                : "CAVIL"}
                          </span>

                          <time
                            dateTime={msg.created_at}
                            className="font-mono text-[11px] text-[var(--cavil-dark-muted)]"
                          >
                            {formatMessageTime(msg.created_at)}
                          </time>
                        </div>

                        <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--cavil-white)]">
                          {msg.content}
                        </p>

                        {/* Extracted fields chips */}
                        {!isFounder &&
                          msg.extracted_fields &&
                          msg.extracted_fields.length > 0 && (
                            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--cavil-dark-line)] pt-2.5">
                              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-dark-muted)]">
                                Extracted:
                              </span>
                              {msg.extracted_fields.map((fieldKey) => (
                                <span
                                  key={fieldKey}
                                  className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--cavil-white)]"
                                >
                                  {fieldKey}
                                </span>
                              ))}
                            </div>
                          )}

                        {/* Materially missing questions */}
                        {!isFounder && askedDetails.length > 0 && (
                          <ul className="mt-3 space-y-1 border-t border-[var(--cavil-dark-line)] pt-2.5 text-xs text-[var(--cavil-dark-muted)]">
                            {askedDetails.map((question, qIdx) => (
                              <li key={qIdx} className="flex gap-2">
                                <span
                                  aria-hidden="true"
                                  className="font-mono text-[var(--cavil-accent)]"
                                >
                                  —
                                </span>
                                <span>{question}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </article>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Targeted Missing-Field Pills + Composer */}
              <div className="border-t border-[var(--cavil-dark-line)] p-4">
                {detail.missing_fields.length > 0 && (
                  <div className="mb-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-dark-muted)]">
                        Target a missing field or reply freely:
                      </span>
                      {targetField && (
                        <button
                          type="button"
                          onClick={() => setTargetField(null)}
                          className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-dark-muted)] underline hover:text-[var(--cavil-white)]"
                        >
                          Clear focus
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {detail.missing_fields.map((item) => {
                        const isSelected = targetField === item.field;
                        return (
                          <button
                            key={item.field}
                            type="button"
                            data-field-id={item.field}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setTargetField(isSelected ? null : item.field);
                              setReplyValidationError(null);
                              replyInputRef.current?.focus();
                            }}
                            className={`rounded-[var(--cavil-radius-sm)] border px-2.5 py-1 text-xs transition-colors ${
                              isSelected
                                ? "border-[var(--cavil-accent)] bg-[var(--cavil-accent)] text-[var(--cavil-white)]"
                                : "border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-black)] text-[var(--cavil-white)] hover:bg-[var(--cavil-dark-hover)]"
                            }`}
                          >
                            + Add {formatFieldLabel(item.field)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {targetField && (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="active-target-field-indicator"
                    data-target-field={targetField}
                    className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-black)] px-3 py-2 text-xs text-[var(--cavil-white)]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--cavil-white)]">
                        Answering: {formatFieldLabel(targetField)}
                      </span>
                      <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--cavil-dark-muted)]">
                        [{targetField}]
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTargetField(null);
                        replyInputRef.current?.focus();
                      }}
                      aria-label={`Clear target field ${formatFieldLabel(targetField)}`}
                      className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-dark-hover)]"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {replyValidationError && (
                  <p
                    role="alert"
                    className="mb-2.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-black)] px-3 py-2 text-xs text-[var(--cavil-white)]"
                  >
                    {replyValidationError}
                  </p>
                )}

                {sendError && (
                  <div
                    role="alert"
                    className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-black)] px-3 py-2 text-xs"
                  >
                    <span className="text-[var(--cavil-white)]">
                      {sendError}
                    </span>
                    <button
                      type="button"
                      onClick={() => void submitReplyMessage()}
                      disabled={isSendingReply}
                      className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] px-2.5 py-1 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-dark-hover)]"
                    >
                      Retry
                    </button>
                  </div>
                )}

                <form
                  onSubmit={handleReplySubmit}
                  aria-label="Send brief clarification"
                  className="flex flex-col gap-2.5 rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-black)]/90 p-2.5 focus-within:border-[var(--cavil-white)]/50 sm:flex-row sm:items-end"
                >
                  <label htmlFor="brief-reply-input" className="sr-only">
                    Reply to CAVIL to update the Decision Brief
                  </label>
                  <textarea
                    ref={replyInputRef}
                    id="brief-reply-input"
                    rows={2}
                    value={replyInput}
                    onChange={(e) => {
                      setReplyInput(e.target.value);
                      if (replyValidationError) setReplyValidationError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void submitReplyMessage();
                      }
                    }}
                    disabled={isSendingReply}
                    placeholder={
                      activeMissingFieldObj
                        ? activeMissingFieldObj.question
                        : "Add missing details, constraints, target segment, or known evidence..."
                    }
                    className="w-full resize-none bg-transparent px-2.5 py-1.5 text-sm leading-relaxed text-[var(--cavil-white)] placeholder:text-[var(--cavil-dark-muted)] focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={isSendingReply || !replyInput.trim()}
                    className="inline-flex h-10 shrink-0 items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40 sm:text-sm"
                  >
                    {isSendingReply ? "Saving..." : "Send Update"}
                  </button>
                </form>
              </div>
            </section>

            {/* Right 5 cols: Editorial Decision Brief Panel */}
            <div
              className={`lg:col-span-5 ${
                mobileTab === "brief" ? "block" : "hidden lg:block"
              }`}
            >
              <DecisionBriefPanel
                detail={detail}
                isSavingEdit={isSavingEdit}
                isConfirming={isConfirming}
                isRestarting={isRestarting}
                isTestingGate={isTestingGate}
                actionError={briefActionError}
                gateResult={gateResult}
                onSaveEdit={handleSaveBriefEdit}
                onConfirmBrief={handleConfirmBrief}
                onRestartBrief={handleRestartBrief}
                onTriggerResearchGate={handleTriggerResearchGate}
                onFocusMissingField={handleFocusMissingField}
              />
            </div>
          </div>

          {(detail.status === "confirmed" ||
            investigation !== null ||
            isTestingGate ||
            investigationLoading ||
            investigationError !== null) && (
            <div id="hypotheses" className="space-y-6 px-4 pb-6 lg:px-6">
              <HypothesisBoard
                investigation={investigation}
                isLoading={isTestingGate || investigationLoading}
                error={investigationError}
                isConfirmed={detail.status === "confirmed"}
                onRunInterpretation={() => void handleTriggerResearchGate()}
                onRetry={() => void handleTriggerResearchGate()}
                researchRunStatus={researchRun?.status ?? null}
              />

              {investigation && (
                <div id="research-run">
                  <ResearchRunPanel
                    investigationId={investigation.investigation_id}
                    hypotheses={investigation.hypotheses}
                    run={researchRun}
                    isLoading={researchLoading}
                    isStarting={researchStarting}
                    error={researchError}
                    onStartResearch={() => void handleStartResearch()}
                    onRetry={() => void handleStartResearch()}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </WorkspaceShell>
  );
}
