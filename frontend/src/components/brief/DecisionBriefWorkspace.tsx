"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DecisionBriefPanel,
  type ResearchGateResult,
} from "@/components/brief/DecisionBriefPanel";
import {
  WorkspaceShell,
  type WorkspaceStatusPill,
} from "@/components/workspace/WorkspaceShell";
import {
  ApiClientError,
  confirmDecision,
  deleteDecision,
  getDecision,
  listDecisions,
  restartDecision,
  sendDecisionMessage,
  triggerInvestigationGate,
  updateDecision,
} from "@/lib/api/decisions";
import {
  formatFieldLabel,
  type BriefFieldKey,
  type DecisionDetailResponse,
  type DecisionSummaryItem,
  type UpdateDecisionPayload,
} from "@/types/decision";

interface DecisionBriefWorkspaceProps {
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

function deriveStatusPill(params: {
  detail: DecisionDetailResponse | null;
  detailLoading: boolean;
  decisionsError: string | null;
  detailError: string | null;
}): WorkspaceStatusPill {
  const { detail, detailLoading, decisionsError, detailError } = params;
  if (detailLoading) return { label: "Loading Brief...", tone: "loading" };
  if (decisionsError && !detail)
    return { label: "API Unavailable", tone: "offline" };
  if (detailError && !detail) return { label: "Reconnecting", tone: "offline" };
  if (!detail) return { label: "Decision Brief", tone: "idle" };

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

export function DecisionBriefWorkspace({
  decisionId,
}: DecisionBriefWorkspaceProps) {
  const router = useRouter();

  const [decisions, setDecisions] = useState<DecisionSummaryItem[]>([]);
  const [decisionsLoading, setDecisionsLoading] = useState<boolean>(true);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(
    null,
  );

  const [detail, setDetail] = useState<DecisionDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(true);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [isTestingGate, setIsTestingGate] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [gateResult, setGateResult] = useState<ResearchGateResult | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [replyInput, setReplyInput] = useState("");
  const [targetField, setTargetField] = useState<BriefFieldKey | null>(null);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);

  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);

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

  const fetchDetail = useCallback(async () => {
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
  }, [decisionId]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [listRes, detailRes] = await Promise.allSettled([
        listDecisions(),
        getDecision(decisionId),
      ]);
      if (cancelled) return;
      if (listRes.status === "fulfilled") {
        setDecisions(listRes.value.items);
        setDecisionsError(null);
      } else {
        setDecisionsError(getErrorMessage(listRes.reason));
      }
      setDecisionsLoading(false);

      if (detailRes.status === "fulfilled") {
        setDetail(detailRes.value);
        setDetailError(null);
      } else {
        setDetailError(getErrorMessage(detailRes.reason));
      }
      setDetailLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [decisionId]);

  const handleSaveEdit = async (
    payload: UpdateDecisionPayload,
  ): Promise<boolean> => {
    setIsSavingEdit(true);
    setActionError(null);
    try {
      const updated = await updateDecision(decisionId, payload);
      setDetail(updated);
      void fetchDecisionList();
      return true;
    } catch (err) {
      setActionError(getErrorMessage(err));
      return false;
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmBrief = async () => {
    setIsConfirming(true);
    setActionError(null);
    try {
      const updated = await confirmDecision(decisionId, {});
      setDetail(updated);
      void fetchDecisionList();
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setIsConfirming(false);
    }
  };

  const handleRestartBrief = async () => {
    setIsRestarting(true);
    setActionError(null);
    setGateResult(null);
    try {
      const updated = await restartDecision(decisionId, {
        mode: "reset_current",
      });
      setDetail(updated);
      void fetchDecisionList();
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setIsRestarting(false);
    }
  };

  const handleTriggerResearchGate = async () => {
    setIsTestingGate(true);
    setGateResult(null);
    try {
      const res = await triggerInvestigationGate(decisionId);
      setGateResult({
        kind: "ready",
        statusCode: 200,
        message:
          res.message ||
          `Investigation ${res.investigation_id} is unlocked and ready.`,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setGateResult({
          kind: err.status === 409 ? "blocked" : "error",
          statusCode: err.status,
          message: err.message,
        });
      } else {
        setGateResult({
          kind: "error",
          message: getErrorMessage(err),
        });
      }
    } finally {
      setIsTestingGate(false);
    }
  };

  const handleFocusMissingField = (field: BriefFieldKey) => {
    setTargetField(field);
    setDrawerOpen(true);
    window.setTimeout(() => {
      replyInputRef.current?.focus();
    }, 60);
  };

  const handleSendReply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = replyInput.trim();
    if (!trimmed) {
      setReplyError("Enter a clarification message first.");
      return;
    }

    setReplyError(null);
    setIsSendingReply(true);
    try {
      const updated = await sendDecisionMessage(decisionId, {
        content: trimmed,
        target_field: targetField,
      });
      setDetail(updated);
      setReplyInput("");
      setTargetField(null);
      void fetchDecisionList();
    } catch (err) {
      setReplyError(getErrorMessage(err));
    } finally {
      setIsSendingReply(false);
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
      setActionError(getErrorMessage(err));
    } finally {
      setDeletingDecisionId(null);
    }
  };

  const statusPill = deriveStatusPill({
    detail,
    detailLoading,
    decisionsError,
    detailError,
  });

  return (
    <WorkspaceShell
      activeDecisionId={decisionId}
      activeStage="decision_brief"
      statusPill={statusPill}
      researchGate={detail?.research_gate ?? null}
      decisions={decisions}
      decisionsLoading={decisionsLoading}
      decisionsError={decisionsError}
      deletingDecisionId={deletingDecisionId}
      onRetryDecisions={() => void fetchDecisionList()}
      onNewInvestigation={() => router.push("/chat")}
      onSelectDecision={(id) => router.push(`/decisions/${id}`)}
      onDeleteDecision={handleDeleteDecision}
    >
      <div className="mx-auto max-w-5xl space-y-5 pb-10">
        {detailLoading ? (
          <div className="ws-glass-card flex items-center justify-center p-12">
            <p className="ws-label">Loading Decision Brief...</p>
          </div>
        ) : detailError && !detail ? (
          <div
            role="alert"
            className="ws-glass-card space-y-3 p-6 text-sm text-[var(--ws-ink)]"
          >
            <p className="ws-label text-[var(--ws-accent)]">
              Unable to load Decision Brief
            </p>
            <p className="text-xs text-[var(--ws-muted)]">{detailError}</p>
            <button
              type="button"
              onClick={() => void fetchDetail()}
              className="ws-btn-secondary"
            >
              Retry
            </button>
          </div>
        ) : detail ? (
          <>
            <DecisionBriefPanel
              detail={detail}
              isSavingEdit={isSavingEdit}
              isConfirming={isConfirming}
              isRestarting={isRestarting}
              isTestingGate={isTestingGate}
              actionError={actionError}
              gateResult={gateResult}
              onSaveEdit={handleSaveEdit}
              onConfirmBrief={handleConfirmBrief}
              onRestartBrief={handleRestartBrief}
              onTriggerResearchGate={handleTriggerResearchGate}
              onFocusMissingField={handleFocusMissingField}
            />

            {/* Collapsible Intake Conversation Drawer */}
            <section
              aria-label="Intake Conversation"
              className="ws-glass-card overflow-hidden"
            >
              <button
                type="button"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-white/60"
              >
                <div>
                  <span className="ws-label">Intake Conversation</span>
                  <p className="mt-0.5 text-xs text-[var(--ws-muted)]">
                    {detail.messages.length} persisted{" "}
                    {detail.messages.length === 1 ? "message" : "messages"} ·
                    Review or clarify brief fields
                  </p>
                </div>
                <span className="ws-pill text-xs">
                  {drawerOpen ? "Hide" : "Expand"}
                </span>
              </button>

              {drawerOpen && (
                <div className="border-t border-[var(--ws-line)] p-5 space-y-4">
                  {detail.messages.length === 0 ? (
                    <p className="text-xs text-[var(--ws-muted)]">
                      No intake messages recorded yet.
                    </p>
                  ) : (
                    <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
                      {detail.messages.map((msg) => (
                        <div
                          key={msg.message_id}
                          className={`rounded-[var(--ws-radius-sm)] border p-3 text-xs ${
                            msg.role === "founder"
                              ? "border-[var(--ws-accent)]/30 bg-[var(--ws-accent-soft)]/50"
                              : "border-[var(--ws-line)] bg-white/65"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="ws-label">
                              {msg.role === "founder" ? "Founder" : "CAVIL"}
                            </span>
                            {msg.extracted_fields.length > 0 && (
                              <span className="font-mono text-[10px] text-[var(--ws-muted)]">
                                Extracted:{" "}
                                {msg.extracted_fields
                                  .map(formatFieldLabel)
                                  .join(", ")}
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[var(--ws-ink)]">
                            {msg.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleSendReply} className="space-y-2.5">
                    {targetField && (
                      <div className="flex items-center justify-between rounded-[var(--ws-radius-sm)] bg-[var(--ws-accent-soft)] px-3 py-1.5 text-xs text-[var(--ws-accent-hover)]">
                        <span>
                          Clarifying field: {formatFieldLabel(targetField)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setTargetField(null)}
                          className="font-mono text-[11px] underline"
                        >
                          Clear
                        </button>
                      </div>
                    )}

                    {replyError && (
                      <p
                        role="alert"
                        className="text-xs text-[var(--ws-accent)]"
                      >
                        {replyError}
                      </p>
                    )}

                    <label htmlFor="brief-drawer-reply" className="sr-only">
                      Clarify brief in intake chat
                    </label>
                    <textarea
                      ref={replyInputRef}
                      id="brief-drawer-reply"
                      rows={2}
                      value={replyInput}
                      onChange={(e) => {
                        setReplyInput(e.target.value);
                        if (replyError) setReplyError(null);
                      }}
                      disabled={isSendingReply}
                      placeholder="Add context or clarify a missing brief field..."
                      className="ws-neu-inset w-full resize-none px-3.5 py-2 text-xs leading-relaxed text-[var(--ws-ink)] placeholder:text-[var(--ws-muted)] focus:outline-none"
                    />

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={isSendingReply}
                        className="ws-btn-primary"
                      >
                        {isSendingReply ? "Sending..." : "Send Clarification"}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </WorkspaceShell>
  );
}
