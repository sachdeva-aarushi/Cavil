"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CavilMark } from "@/components/brand/CavilMark";
import { PastelShaderBackground } from "@/components/brand/PastelShaderBackground";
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

export interface WorkspaceShellProps {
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
      href: activeDecisionId ? `/decisions/${activeDecisionId}` : null,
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
      href: canLinkUnlocked ? `/decisions/${activeDecisionId}/hypotheses` : null,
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

function getSummaryStatusClass(status: DecisionStatus | string): string {
  switch (status) {
    case "confirmed":
      return "border-[var(--ws-accent)]/30 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]";
    case "needs_clarification":
      return "border-[var(--ws-line-strong)] bg-white/80 text-[var(--ws-ink)]";
    case "draft":
    default:
      return "border-[var(--ws-line)] bg-[var(--ws-glass-subtle)] text-[var(--ws-muted)]";
  }
}

function getStatusDotClass(tone: WorkspaceStatusTone): string {
  switch (tone) {
    case "confirmed":
      return "bg-[var(--ws-accent)]";
    case "clarification":
    case "draft":
      return "bg-[#4f6d9a]";
    case "offline":
      return "bg-[var(--ws-muted)]";
    case "loading":
      return "bg-[var(--ws-accent)] animate-pulse";
    case "idle":
    default:
      return "bg-[var(--ws-muted)]/70";
  }
}

function getStageTitle(stage: WorkspaceStageKey): string {
  switch (stage) {
    case "decision_brief":
      return "Decision Brief";
    case "evidence_intake":
      return "Evidence Intake";
    case "hypotheses":
      return "Hypotheses";
    case "evidence_matrix":
      return "Evidence Matrix";
    case "experiment":
      return "Experiment";
    default:
      return "Decision Workspace";
  }
}

function ChatIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M4 5.5C4 4.4 4.9 3.5 6 3.5H14C15.1 3.5 16 4.4 16 5.5V11.5C16 12.6 15.1 13.5 14 13.5H8.5L5 16.5V13.5H6C4.9 13.5 4 12.6 4 11.5V5.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function InvestigationsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect
        x="3.5"
        y="3.5"
        width="13"
        height="13"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M6.5 7.5H13.5M6.5 10.5H13.5M6.5 13.5H10.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function EvidenceIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3.5 6.5H16.5M3.5 10H16.5M3.5 13.5H16.5M8.5 3.5V16.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <rect
        x="3.5"
        y="3.5"
        width="13"
        height="13"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function ExperimentsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M7.5 3.5H12.5M8.5 3.5V7.8L4.8 14.4C4.3 15.3 4.9 16.5 6 16.5H14C15.1 16.5 15.7 15.3 15.2 14.4L11.5 7.8V3.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.8 12.5H13.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function HistoryIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M4.2 10A5.8 5.8 0 1 0 6 5.8L4.2 7.5M4.2 4.2V7.5H7.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10 7V10.2L12.2 11.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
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
  const pathname = usePathname();
  const [railPinned, setRailPinned] = useState(false);
  const [railHovered, setRailHovered] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const railExpanded = railPinned || railHovered;

  const stages = useMemo(
    () => buildWorkflowStages(activeDecisionId, activeStage, researchGate),
    [activeDecisionId, activeStage, researchGate],
  );

  const activeDecision = useMemo(
    () =>
      activeDecisionId
        ? decisions.find((item) => item.decision_id === activeDecisionId) ?? null
        : null,
    [activeDecisionId, decisions],
  );

  const filteredDecisions = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return decisions;
    return decisions.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.decision_id.toLowerCase().includes(q),
    );
  }, [decisions, historyQuery]);

  useEffect(() => {
    if (!historyOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setHistoryOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [historyOpen]);

  const handleSelectItem = (decisionId: string) => {
    setHistoryOpen(false);
    setConfirmDeleteId(null);
    onSelectDecision(decisionId);
  };

  const handleNewClick = () => {
    setHistoryOpen(false);
    setConfirmDeleteId(null);
    onNewInvestigation();
  };

  const navItems = [
    {
      key: "chat",
      label: "Talk to CAVIL",
      href: "/chat",
      active: pathname === "/chat",
      icon: <ChatIcon />,
    },
    {
      key: "investigations",
      label: "Investigations",
      href: activeDecisionId ? `/decisions/${activeDecisionId}` : "/investigations",
      active:
        pathname === "/investigations" ||
        (Boolean(activeDecisionId) &&
          (pathname === `/decisions/${activeDecisionId}` ||
            pathname?.startsWith(`/decisions/${activeDecisionId}/sources`) ||
            pathname?.startsWith(`/decisions/${activeDecisionId}/hypotheses`))),
      icon: <InvestigationsIcon />,
    },
    {
      key: "evidence",
      label: "Evidence Library",
      href: activeDecisionId
        ? `/decisions/${activeDecisionId}/evidence`
        : "/evidence",
      active:
        pathname === "/evidence" || Boolean(pathname?.endsWith("/evidence")),
      icon: <EvidenceIcon />,
    },
    {
      key: "experiments",
      label: "Experiments",
      href: activeDecisionId
        ? `/decisions/${activeDecisionId}/experiment`
        : "/experiments",
      active:
        pathname === "/experiments" || Boolean(pathname?.endsWith("/experiment")),
      icon: <ExperimentsIcon />,
    },
  ];

  const topTitle = activeDecision?.title || getStageTitle(activeStage);

  return (
    <div className="cavil-workspace flex min-h-screen flex-col overflow-x-clip">
      {/* Subtle shader background behind workspace content */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
      >
        <PastelShaderBackground variant="ambient" />
      </div>

      {/* Compact Floating Top Bar */}
      <header className="sticky top-0 z-30 bg-[#f4f6fa]/95 px-3 pb-2 pt-3 backdrop-blur-xl sm:px-5 sm:pt-4">
        <div className="ws-glass-panel mx-auto flex max-w-[1520px] items-center justify-between gap-3 px-3.5 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="shrink-0 text-[var(--ws-ink)] transition-opacity hover:opacity-80"
              aria-label="CAVIL home"
            >
              <CavilMark />
            </Link>

            <span
              aria-hidden="true"
              className="hidden h-4 w-px bg-[var(--ws-line-strong)] sm:inline-block"
            />

            <div className="hidden min-w-0 flex-col sm:flex">
              <span className="truncate text-xs font-medium text-[var(--ws-ink)]">
                {topTitle}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <span
              role="status"
              aria-live="polite"
              aria-label={statusPill.label}
              className="ws-pill max-w-[120px] sm:max-w-none"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${getStatusDotClass(statusPill.tone)}`}
              />
              <span className="truncate whitespace-nowrap text-[11px] sm:text-xs">
                {statusPill.label}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              aria-label="Open investigation history"
              aria-expanded={historyOpen}
              className="ws-btn-secondary px-2.5 py-1.5 text-xs sm:px-3"
            >
              <HistoryIcon />
              <span className="hidden md:inline">History</span>
              {decisions.length > 0 && (
                <span className="rounded-full bg-[var(--ws-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--ws-accent-hover)]">
                  {decisions.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleNewClick}
              aria-label="Start a new investigation"
              title="New Investigation"
              className="ws-btn-primary px-3 py-1.5 text-xs sm:px-3.5"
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
                  strokeLinecap="round"
                />
              </svg>
              <span className="hidden sm:inline">New Investigation</span>
            </button>
          </div>
        </div>

        {/* Lightweight Contextual Horizontal Stage Stepper */}
        {activeDecisionId && (
          <nav
            aria-label="Investigation stages"
            className="mx-auto mt-2.5 max-w-[1520px] overflow-x-auto pb-1"
          >
            <ol className="ws-glass-card inline-flex min-w-full items-center gap-1.5 px-2.5 py-1.5 sm:min-w-0">
              {stages.map((stage, index) => {
                const isLocked = !stage.unlocked;
                const isActive = stage.isActive;
                const baseChipClass = isActive
                  ? "bg-[var(--ws-accent)] text-white shadow-sm"
                  : isLocked
                    ? "bg-transparent text-[var(--ws-muted)]/70 cursor-not-allowed"
                    : "bg-white/60 text-[var(--ws-ink)] hover:bg-white hover:text-[var(--ws-accent-hover)]";

                const chipContent = (
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <span
                      className={`font-mono text-[10px] ${
                        isActive ? "text-white/85" : "text-[var(--ws-muted)]"
                      }`}
                    >
                      {stage.step}
                    </span>
                    <span className="text-xs font-medium">{stage.label}</span>
                    {isLocked && (
                      <span
                        title={stage.blocked_reason ?? "Confirm brief to unlock"}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--ws-line)] bg-white/60 px-1.5 py-0.5 text-[10px] text-[var(--ws-muted)]"
                      >
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 16 16"
                          fill="none"
                          aria-hidden="true"
                        >
                          <rect
                            x="3.5"
                            y="7"
                            width="9"
                            height="6.5"
                            rx="1.5"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                          <path
                            d="M5.5 7V5.2A2.5 2.5 0 0 1 10.5 5.2V7"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                        </svg>
                        <span className="sr-only">
                          {stage.blocked_reason ?? "Confirm brief to unlock"}
                        </span>
                      </span>
                    )}
                  </span>
                );

                return (
                  <React.Fragment key={stage.stage_key}>
                    <li className="shrink-0">
                      {stage.href && !isLocked ? (
                        <Link
                          href={stage.href}
                          aria-current={isActive ? "step" : undefined}
                          className={`inline-flex items-center rounded-[var(--ws-radius-sm)] px-2.5 py-1.5 transition-colors ${baseChipClass}`}
                        >
                          {chipContent}
                        </Link>
                      ) : (
                        <span
                          aria-disabled={isLocked ? "true" : undefined}
                          title={
                            isLocked
                              ? (stage.blocked_reason ?? "Confirm brief to unlock")
                              : stage.label
                          }
                          className={`inline-flex items-center rounded-[var(--ws-radius-sm)] px-2.5 py-1.5 ${baseChipClass}`}
                        >
                          {chipContent}
                        </span>
                      )}
                    </li>
                    {index < stages.length - 1 && (
                      <li
                        aria-hidden="true"
                        className="h-3.5 w-px shrink-0 bg-[var(--ws-line)]"
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </ol>
          </nav>
        )}
      </header>

      {/* Workspace Body with Floating Navigation Rail */}
      <div className="relative z-10 mx-auto flex w-full max-w-[1520px] flex-1 gap-4 px-3 pb-24 pt-3 sm:px-5 lg:pb-8">
        {/* Desktop Compact Floating Navigation Rail (64px -> 224px) */}
        <aside
          aria-label="Primary workspace navigation"
          onMouseEnter={() => setRailHovered(true)}
          onMouseLeave={() => setRailHovered(false)}
          className="hidden shrink-0 lg:block"
        >
          <div
            className={`ws-glass-panel sticky z-20 flex flex-col justify-between p-2 transition-[width] duration-200 ease-out ${
              activeDecisionId ? "top-36" : "top-24"
            } ${railExpanded ? "w-56" : "w-16"}`}
          >
            <nav aria-label="Workspace sections" className="space-y-1">
              {navItems.map((item) => (
                <Link
                  key={item.key}
                  href={item.href}
                  title={!railExpanded ? item.label : undefined}
                  aria-current={item.active ? "page" : undefined}
                  className={`flex h-11 items-center gap-3 rounded-[var(--ws-radius-sm)] px-3 transition-colors ${
                    item.active
                      ? "bg-[var(--ws-accent)] text-white shadow-sm"
                      : "text-[var(--ws-muted)] hover:bg-white/80 hover:text-[var(--ws-ink)]"
                  }`}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span
                    className={`truncate text-xs font-medium transition-opacity duration-150 ${
                      railExpanded ? "opacity-100" : "sr-only opacity-0"
                    }`}
                  >
                    {item.label}
                  </span>
                </Link>
              ))}

              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                title={!railExpanded ? "History" : undefined}
                aria-expanded={historyOpen}
                className={`flex h-11 w-full items-center gap-3 rounded-[var(--ws-radius-sm)] px-3 text-left transition-colors ${
                  historyOpen
                    ? "bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]"
                    : "text-[var(--ws-muted)] hover:bg-white/80 hover:text-[var(--ws-ink)]"
                }`}
              >
                <span className="shrink-0">
                  <HistoryIcon />
                </span>
                <span
                  className={`truncate text-xs font-medium transition-opacity duration-150 ${
                    railExpanded ? "opacity-100" : "sr-only opacity-0"
                  }`}
                >
                  History
                </span>
              </button>
            </nav>

            <div className="mt-3 border-t border-[var(--ws-line)] pt-2">
              <button
                type="button"
                onClick={() => setRailPinned((prev) => !prev)}
                aria-pressed={railPinned}
                aria-label={railPinned ? "Collapse navigation rail" : "Pin navigation rail open"}
                title={railPinned ? "Collapse rail" : "Pin rail open"}
                className="flex h-9 w-full items-center gap-3 rounded-[var(--ws-radius-sm)] px-3 text-[var(--ws-muted)] transition-colors hover:bg-white/80 hover:text-[var(--ws-ink)]"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  className={`shrink-0 transition-transform duration-200 ${
                    railExpanded ? "rotate-180" : ""
                  }`}
                >
                  <path
                    d="M6 3.5L10.5 8L6 12.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span
                  className={`truncate text-[11px] font-medium ${
                    railExpanded ? "opacity-100" : "sr-only opacity-0"
                  }`}
                >
                  {railPinned ? "Collapse" : "Pin Sidebar"}
                </span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="relative flex min-w-0 flex-1 flex-col">
          {children}
        </main>
      </div>

      {/* Mobile Floating Bottom Navigation */}
      <nav
        aria-label="Mobile workspace navigation"
        className="fixed bottom-3 left-3 right-3 z-30 lg:hidden"
      >
        <div className="ws-glass-panel mx-auto flex max-w-md items-center justify-around px-2 py-1.5">
          {navItems.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 rounded-[var(--ws-radius-sm)] px-2.5 py-1.5 text-[10px] font-medium transition-colors ${
                item.active
                  ? "bg-[var(--ws-accent)] text-white"
                  : "text-[var(--ws-muted)] hover:text-[var(--ws-ink)]"
              }`}
            >
              {item.icon}
              <span className="max-w-[64px] truncate">{item.label.split(" ")[0]}</span>
            </Link>
          ))}
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            aria-expanded={historyOpen}
            className="flex flex-col items-center gap-0.5 rounded-[var(--ws-radius-sm)] px-2.5 py-1.5 text-[10px] font-medium text-[var(--ws-muted)] transition-colors hover:text-[var(--ws-ink)]"
          >
            <HistoryIcon />
            <span>History</span>
          </button>
        </div>
      </nav>

      {/* Searchable History Drawer */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-drawer-title"
        >
          <div
            onClick={() => setHistoryOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 bg-[#161b26]/20 backdrop-blur-[2px]"
          />

          <aside className="ws-glass-panel relative z-10 m-3 flex h-[calc(100vh-1.5rem)] w-full max-w-md flex-col overflow-hidden p-5">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--ws-line)] pb-4">
              <div>
                <p className="ws-label">Saved Decisions</p>
                <h2
                  id="history-drawer-title"
                  className="ws-display mt-1 text-xl font-normal"
                >
                  Investigation History
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history drawer"
                className="ws-btn-secondary h-9 w-9 p-0"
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
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>

            {/* Search Input */}
            <div className="mt-4">
              <label htmlFor="workspace-history-search" className="sr-only">
                Search saved investigations
              </label>
              <div className="ws-neu-inset flex items-center gap-2 px-3 py-2">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                  className="shrink-0 text-[var(--ws-muted)]"
                >
                  <circle
                    cx="9"
                    cy="9"
                    r="5.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M13.2 13.2L16.5 16.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
                <input
                  id="workspace-history-search"
                  type="search"
                  value={historyQuery}
                  onChange={(event) => setHistoryQuery(event.target.value)}
                  placeholder="Search by title or ID..."
                  className="w-full bg-transparent text-xs text-[var(--ws-ink)] placeholder:text-[var(--ws-muted)] focus:outline-none"
                />
              </div>
            </div>

            {/* Decision List */}
            <div className="mt-4 flex-1 space-y-2.5 overflow-y-auto pr-1">
              {decisionsLoading && (
                <div className="ws-glass-card p-4 text-xs text-[var(--ws-muted)]">
                  Loading saved investigations...
                </div>
              )}

              {!decisionsLoading && decisionsError && (
                <div className="ws-glass-card space-y-3 p-4">
                  <p className="text-xs text-[var(--ws-ink)]">{decisionsError}</p>
                  <button
                    type="button"
                    onClick={onRetryDecisions}
                    className="ws-btn-secondary px-3 py-1.5 text-xs"
                  >
                    Retry
                  </button>
                </div>
              )}

              {!decisionsLoading && !decisionsError && decisions.length === 0 && (
                <div className="ws-glass-card p-5 text-center">
                  <p className="text-xs font-medium text-[var(--ws-ink)]">
                    No saved investigations yet
                  </p>
                  <p className="mt-1 text-xs text-[var(--ws-muted)]">
                    Start a new investigation to capture a decision brief and track evidence.
                  </p>
                </div>
              )}

              {!decisionsLoading &&
                !decisionsError &&
                decisions.length > 0 &&
                filteredDecisions.length === 0 && (
                  <div className="ws-glass-card p-4 text-xs text-[var(--ws-muted)]">
                    No investigations match &ldquo;{historyQuery}&rdquo;.
                  </div>
                )}

              {!decisionsLoading &&
                !decisionsError &&
                filteredDecisions.map((item) => {
                  const isCurrent = item.decision_id === activeDecisionId;
                  const isConfirming = confirmDeleteId === item.decision_id;
                  const isDeleting = deletingDecisionId === item.decision_id;

                  return (
                    <div
                      key={item.decision_id}
                      className={`ws-glass-card p-3.5 transition-colors ${
                        isCurrent
                          ? "border-[var(--ws-accent)]/45 bg-white/95"
                          : "hover:bg-white/90"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleSelectItem(item.decision_id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-[var(--ws-ink)]">
                            {item.title || "Untitled Investigation"}
                          </p>
                          <p className="mt-1 font-mono text-[10px] text-[var(--ws-muted)]">
                            {item.decision_id}
                          </p>
                        </button>

                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${getSummaryStatusClass(
                            item.status,
                          )}`}
                        >
                          {getSummaryStatusLabel(item.status)}
                        </span>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--ws-line)] pt-2.5">
                        <button
                          type="button"
                          onClick={() => handleSelectItem(item.decision_id)}
                          className="text-[11px] font-medium text-[var(--ws-accent)] hover:text-[var(--ws-accent-hover)]"
                        >
                          {isCurrent ? "Current investigation" : "Open investigation"}
                        </button>

                        {!isConfirming ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.decision_id)}
                            disabled={isDeleting}
                            className="text-[11px] text-[var(--ws-muted)] hover:text-[var(--ws-ink)] disabled:opacity-50"
                          >
                            Delete
                          </button>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void onDeleteDecision(item.decision_id);
                              }}
                              disabled={isDeleting}
                              className="text-[11px] font-semibold text-[var(--ws-accent-hover)] hover:underline disabled:opacity-50"
                            >
                              {isDeleting ? "Deleting..." : "Confirm"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={isDeleting}
                              className="text-[11px] text-[var(--ws-muted)] hover:text-[var(--ws-ink)]"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
