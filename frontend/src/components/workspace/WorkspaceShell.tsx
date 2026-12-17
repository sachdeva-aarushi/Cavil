"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CavilMark } from "@/components/brand/CavilMark";
import type {
  DecisionStatus,
  DecisionSummaryItem,
  WorkflowStageGate,
} from "@/types/decision";

export type WorkspaceStatusTone =
  | "idle"
  | "draft"
  | "clarification"
  | "confirmed"
  | "loading"
  | "offline";

export interface WorkspaceStatusPill {
  label: string;
  tone: WorkspaceStatusTone;
}

export type WorkspaceStageKey =
  | "decision_brief"
  | "evidence_intake"
  | "hypotheses"
  | "evidence_matrix"
  | "experiment";

interface WorkspaceShellProps {
  activeDecisionId?: string | null;
  activeStage?: WorkspaceStageKey;
  statusPill: WorkspaceStatusPill;
  researchGate?: WorkflowStageGate | null;
  decisions: DecisionSummaryItem[];
  decisionsLoading: boolean;
  decisionsError: string | null;
  deletingDecisionId?: string | null;
  onRetryDecisions: () => void;
  onNewInvestigation: () => void;
  onSelectDecision: (decisionId: string) => void;
  onDeleteDecision: (decisionId: string) => Promise<void> | void;
  children: React.ReactNode;
}

interface StageDisplayItem {
  stage_key: WorkspaceStageKey;
  step: string;
  label: string;
  unlocked: boolean;
  isActive: boolean;
  href: string | null;
  statusLabel: string;
  blocked_reason: string | null;
}

function buildWorkflowStages(
  activeDecisionId: string | null | undefined,
  activeStage: WorkspaceStageKey,
  researchGate?: WorkflowStageGate | null,
): StageDisplayItem[] {
  const unlocked = Boolean(researchGate?.research_unlocked);
  const canLinkUnlocked = Boolean(activeDecisionId && unlocked);
  const lockReason = "Confirm brief to unlock";

  return [
    {
      stage_key: "decision_brief",
      step: "01",
      label: "Decision Brief",
      unlocked: true,
      isActive: activeStage === "decision_brief",
      href: canLinkUnlocked ? `/decisions/${activeDecisionId}` : null,
      statusLabel: activeStage === "decision_brief" ? "Active" : "Unlocked",
      blocked_reason: null,
    },
    {
      stage_key: "evidence_intake",
      step: "02",
      label: "Evidence Intake",
      unlocked,
      isActive: activeStage === "evidence_intake",
      href: canLinkUnlocked ? `/decisions/${activeDecisionId}/sources` : null,
      statusLabel:
        activeStage === "evidence_intake"
          ? "Active"
          : unlocked
            ? "Unlocked"
            : "Locked",
      blocked_reason: unlocked ? null : lockReason,
    },
    {
      stage_key: "hypotheses",
      step: "03",
      label: "Hypotheses",
      unlocked,
      isActive: activeStage === "hypotheses",
      href: canLinkUnlocked ? `/decisions/${activeDecisionId}#hypotheses` : null,
      statusLabel:
        activeStage === "hypotheses"
          ? "Active"
          : unlocked
            ? "Unlocked"
            : "Locked",
      blocked_reason: unlocked ? null : lockReason,
    },
    {
      stage_key: "evidence_matrix",
      step: "04",
      label: "Evidence Matrix",
      unlocked,
      isActive: activeStage === "evidence_matrix",
      href: canLinkUnlocked ? `/decisions/${activeDecisionId}/evidence` : null,
      statusLabel:
        activeStage === "evidence_matrix"
          ? "Active"
          : unlocked
            ? "Unlocked"
            : "Locked",
      blocked_reason: unlocked ? null : lockReason,
    },
    {
      stage_key: "experiment",
      step: "05",
      label: "Experiment",
      unlocked,
      isActive: activeStage === "experiment",
      href: canLinkUnlocked ? `/decisions/${activeDecisionId}/experiment` : null,
      statusLabel:
        activeStage === "experiment"
          ? "Active"
          : unlocked
            ? "Unlocked"
            : "Locked",
      blocked_reason: unlocked ? null : lockReason,
    },
  ];
}

function getSummaryStatusLabel(status: DecisionStatus | string): string {
  switch (status) {
    case "confirmed":
      return "Confirmed";
    case "needs_clarification":
      return "Needs Info";
    case "draft":
    default:
      return "Draft";
  }
}

function getStatusDotClass(tone: WorkspaceStatusTone): string {
  switch (tone) {
    case "confirmed":
      return "bg-[var(--cavil-white)]";
    case "clarification":
    case "draft":
      return "bg-[var(--cavil-accent)]";
    case "offline":
      return "bg-[var(--cavil-dark-muted)]";
    case "loading":
      return "bg-[var(--cavil-accent)] animate-pulse";
    case "idle":
    default:
      return "bg-[var(--cavil-dark-muted)]";
  }
}

export function WorkspaceShell({
  activeDecisionId = null,
  activeStage = "decision_brief",
  statusPill,
  researchGate = null,
  decisions,
  decisionsLoading,
  decisionsError,
  deletingDecisionId = null,
  onRetryDecisions,
  onNewInvestigation,
  onSelectDecision,
  onDeleteDecision,
  children,
}: WorkspaceShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const stages = buildWorkflowStages(
    activeDecisionId,
    activeStage,
    researchGate,
  );

  useEffect(() => {
    if (!sidebarOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sidebarOpen]);

  const handleSelectItem = (decisionId: string) => {
    setSidebarOpen(false);
    setConfirmDeleteId(null);
    onSelectDecision(decisionId);
  };

  const handleNewClick = () => {
    setSidebarOpen(false);
    setConfirmDeleteId(null);
    onNewInvestigation();
  };

  const renderSidebarBody = () => (
    <div className="flex h-full flex-col justify-between overflow-y-auto px-4 py-5">
      <div className="space-y-7">
        {/* Section 1: Workflow Stages */}
        <section aria-label="Workflow stages">
          <p className="px-2 font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-dark-muted)]">
            Workflow Stages
          </p>
          <ol className="mt-3 space-y-1.5">
            {stages.map((stage) => {
              const isActive = stage.isActive;
              const isLocked = !stage.unlocked;

              const itemClass = `rounded-[var(--cavil-radius-sm)] border transition-colors ${
                isActive
                  ? "border-[var(--cavil-accent)] bg-[var(--cavil-dark-surface)] text-[var(--cavil-white)]"
                  : isLocked
                    ? "border-[var(--cavil-dark-line)]/70 bg-transparent text-[var(--cavil-dark-muted)]"
                    : "border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-dark-surface)] text-[var(--cavil-white)] hover:border-[var(--cavil-white)]/45 hover:bg-[var(--cavil-dark-hover)]"
              }`;

              const innerContent = (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-medium">
                      <span
                        className={`font-mono text-[11px] ${
                          isActive
                            ? "text-[var(--cavil-accent)]"
                            : "text-[var(--cavil-dark-muted)]"
                        }`}
                      >
                        {stage.step}
                      </span>
                      <span>{stage.label}</span>
                    </span>

                    {isLocked ? (
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 16 16"
                        fill="none"
                        aria-hidden="true"
                        className="shrink-0 text-[var(--cavil-dark-muted)]"
                      >
                        <rect
                          x="3"
                          y="7"
                          width="10"
                          height="7"
                          rx="1"
                          stroke="currentColor"
                          strokeWidth="1.25"
                        />
                        <path
                          d="M5.25 7V5.25C5.25 3.73 6.48 2.5 8 2.5C9.52 2.5 10.75 3.73 10.75 5.25V7"
                          stroke="currentColor"
                          strokeWidth="1.25"
                        />
                      </svg>
                    ) : (
                      <span
                        className={`font-mono text-[10px] uppercase tracking-wider ${
                          isActive
                            ? "text-[var(--cavil-accent)]"
                            : "text-[var(--cavil-dark-muted)]"
                        }`}
                      >
                        {stage.statusLabel}
                      </span>
                    )}
                  </div>

                  {isLocked && (
                    <p className="mt-1 pl-6 text-[11px] leading-snug text-[var(--cavil-dark-muted)]/85">
                      {stage.blocked_reason || "Confirm brief to unlock"}
                    </p>
                  )}
                </>
              );

              return (
                <li key={stage.stage_key} className={itemClass}>
                  {stage.href && !isLocked ? (
                    <Link
                      href={stage.href}
                      onClick={() => setSidebarOpen(false)}
                      aria-current={isActive ? "page" : undefined}
                      className="block px-3 py-2.5"
                    >
                      {innerContent}
                    </Link>
                  ) : (
                    <div
                      aria-current={isActive ? "page" : undefined}
                      className="px-3 py-2.5"
                    >
                      {innerContent}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {/* Section 2: Saved Investigations */}
        <section aria-label="Saved investigations">
          <div className="flex items-center justify-between px-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--cavil-dark-muted)]">
              Saved Investigations
            </p>
            {!decisionsLoading && !decisionsError && (
              <span className="font-mono text-[11px] text-[var(--cavil-dark-muted)]">
                {decisions.length}
              </span>
            )}
          </div>

          <div className="mt-3">
            {decisionsLoading && decisions.length === 0 ? (
              <div
                role="status"
                aria-label="Loading saved investigations"
                className="space-y-2"
              >
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 animate-pulse rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface)]"
                  />
                ))}
              </div>
            ) : decisionsError ? (
              <div
                role="alert"
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-dark-surface)] p-3 text-xs"
              >
                <p className="font-medium text-[var(--cavil-white)]">
                  Unable to load saved briefs
                </p>
                <p className="mt-1 leading-relaxed text-[var(--cavil-dark-muted)]">
                  {decisionsError}
                </p>
                <button
                  type="button"
                  onClick={onRetryDecisions}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] px-2.5 py-1 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-dark-hover)]"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M13.5 8A5.5 5.5 0 1 1 11.9 4.1M13.5 2.5V5.5H10.5"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinecap="square"
                    />
                  </svg>
                  Retry
                </button>
              </div>
            ) : decisions.length === 0 ? (
              <div className="rounded-[var(--cavil-radius-sm)] border border-dashed border-[var(--cavil-dark-line)] p-4 text-xs text-[var(--cavil-dark-muted)]">
                <p className="font-medium text-[var(--cavil-white)]">
                  No saved briefs yet
                </p>
                <p className="mt-1 leading-relaxed">
                  Start an investigation in the workspace to capture and persist
                  your first Decision Brief.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {decisions.map((item) => {
                  const isSelected = item.decision_id === activeDecisionId;
                  const isConfirmingDelete =
                    confirmDeleteId === item.decision_id;
                  const isDeleting = deletingDecisionId === item.decision_id;

                  return (
                    <li
                      key={item.decision_id}
                      className={`rounded-[var(--cavil-radius-sm)] border transition-colors ${
                        isSelected
                          ? "border-[var(--cavil-accent)] bg-[var(--cavil-dark-surface)]"
                          : "border-[var(--cavil-dark-line)] bg-transparent hover:border-[var(--cavil-dark-line-strong)] hover:bg-[var(--cavil-dark-hover)]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 p-2.5">
                        <button
                          type="button"
                          onClick={() => handleSelectItem(item.decision_id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="block truncate text-xs font-medium text-[var(--cavil-white)]">
                            {item.title}
                          </span>
                          <span className="mt-1.5 flex items-center gap-2">
                            <span className="font-mono text-[11px] text-[var(--cavil-dark-muted)]">
                              {item.decision_id}
                            </span>
                            <span
                              className={`rounded-[var(--cavil-radius-sm)] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                                item.status === "confirmed"
                                  ? "border-[var(--cavil-white)]/40 text-[var(--cavil-white)]"
                                  : item.status === "needs_clarification"
                                    ? "border-[var(--cavil-accent)] text-[var(--cavil-accent)]"
                                    : "border-[var(--cavil-dark-line-strong)] text-[var(--cavil-dark-muted)]"
                              }`}
                            >
                              {getSummaryStatusLabel(item.status)}
                            </span>
                          </span>
                        </button>

                        {!isConfirmingDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.decision_id)}
                            disabled={isDeleting}
                            aria-label={`Delete ${item.title}`}
                            title="Delete investigation"
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--cavil-radius-sm)] text-[var(--cavil-dark-muted)] transition-colors hover:bg-[var(--cavil-dark-hover)] hover:text-[var(--cavil-white)] disabled:opacity-40"
                          >
                            <svg
                              width="13"
                              height="13"
                              viewBox="0 0 16 16"
                              fill="none"
                              aria-hidden="true"
                            >
                              <path
                                d="M3 4.5H13M6.25 4.5V3H9.75V4.5M5 4.5L5.5 13H10.5L11 4.5"
                                stroke="currentColor"
                                strokeWidth="1.25"
                                strokeLinecap="square"
                              />
                            </svg>
                          </button>
                        )}
                      </div>

                      {isConfirmingDelete && (
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--cavil-dark-line)] px-2.5 py-2 text-[11px]">
                          <span className="text-[var(--cavil-dark-muted)]">
                            {item.status === "confirmed"
                              ? "Delete brief?"
                              : "Discard draft?"}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={isDeleting}
                              className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] px-2 py-0.5 text-[var(--cavil-dark-muted)] hover:text-[var(--cavil-white)]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteDecision(item.decision_id);
                                setConfirmDeleteId(null);
                              }}
                              disabled={isDeleting}
                              className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-2 py-0.5 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
                            >
                              {isDeleting ? "Deleting..." : "Confirm"}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>

      <div className="mt-6 border-t border-[var(--cavil-dark-line)] pt-4">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs text-[var(--cavil-dark-muted)] transition-colors hover:text-[var(--cavil-white)]"
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M10 3.5L5.5 8L10 12.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="square"
            />
          </svg>
          Overview
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[var(--cavil-black)] text-[var(--cavil-white)]">
      {/* Top workspace bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--cavil-dark-line)] bg-[var(--cavil-black)]/95 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-expanded={sidebarOpen}
              aria-controls="workspace-sidebar"
              aria-label={
                sidebarOpen
                  ? "Close investigation sidebar"
                  : "Open investigation sidebar"
              }
              className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-dark-hover)] lg:hidden"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                {sidebarOpen ? (
                  <path
                    d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="square"
                  />
                ) : (
                  <path
                    d="M2.5 4.5H13.5M2.5 8H13.5M2.5 11.5H13.5"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="square"
                  />
                )}
              </svg>
            </button>

            <Link
              href="/"
              className="text-[var(--cavil-white)] transition-opacity hover:opacity-85"
              aria-label="CAVIL home"
            >
              <CavilMark />
            </Link>

            <span
              aria-hidden="true"
              className="hidden h-4 w-px bg-[var(--cavil-dark-line)] sm:inline-block"
            />
            <span className="hidden font-mono text-xs text-[var(--cavil-dark-muted)] sm:inline-block">
              Decision Workspace
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <span
              role="status"
              aria-live="polite"
              aria-label={statusPill.label}
              className="inline-flex max-w-[108px] items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--cavil-white)] sm:max-w-none sm:px-3 sm:text-xs"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${getStatusDotClass(statusPill.tone)}`}
              />
              <span className="truncate whitespace-nowrap">{statusPill.label}</span>
            </span>

            <button
              type="button"
              onClick={handleNewClick}
              aria-label="Start a new investigation"
              title="New Investigation"
              className="inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] sm:min-w-0 sm:px-3.5 sm:py-2"
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M8 3V13M3 8H13"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="square"
                />
              </svg>
              <span className="hidden sm:inline">New Investigation</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace body */}
      <div className="relative flex flex-1">
        {/* Desktop persistent sidebar */}
        <aside
          aria-label="Investigation navigation"
          className="hidden w-72 shrink-0 border-r border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] lg:block"
        >
          <div className="sticky top-[57px] h-[calc(100vh-57px)]">
            {renderSidebarBody()}
          </div>
        </aside>

        {/* Mobile sidebar drawer */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
              className="fixed inset-0 bg-black/70"
            />
            <aside
              id="workspace-sidebar"
              aria-label="Investigation navigation"
              className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-[var(--cavil-dark-line)] bg-[var(--cavil-black)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--cavil-dark-line)] px-4 py-3">
                <span className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-dark-muted)]">
                  Workspace
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Close sidebar"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] text-[var(--cavil-white)] hover:bg-[var(--cavil-dark-hover)]"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="square"
                    />
                  </svg>
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">
                {renderSidebarBody()}
              </div>
            </aside>
          </div>
        )}

        {/* Main content area */}
        <main className="relative flex min-w-0 flex-1 flex-col">
          {children}
        </main>
      </div>
    </div>
  );
}
