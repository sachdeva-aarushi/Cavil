"use client";

import React, { useState } from "react";
import {
  BRIEF_FIELD_DEFINITIONS,
  DECISION_TYPE_OPTIONS,
  formatDecisionTypeLabel,
  type BriefFieldKey,
  type DecisionDetailResponse,
  type DecisionStatus,
  type DecisionType,
  type MissingFieldItem,
  type UpdateDecisionPayload,
} from "@/types/decision";

export interface ResearchGateResult {
  kind: "blocked" | "ready" | "error";
  statusCode?: number;
  message: string;
}

interface DecisionBriefPanelProps {
  detail: DecisionDetailResponse;
  isSavingEdit: boolean;
  isConfirming: boolean;
  isRestarting: boolean;
  isTestingGate: boolean;
  actionError: string | null;
  gateResult: ResearchGateResult | null;
  onSaveEdit: (payload: UpdateDecisionPayload) => Promise<boolean>;
  onConfirmBrief: () => Promise<void>;
  onRestartBrief: () => Promise<void>;
  onTriggerResearchGate: () => Promise<void>;
  onFocusMissingField?: (field: BriefFieldKey) => void;
}

function getBriefStatusBadge(status: DecisionStatus | string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "confirmed":
      return {
        label: "Brief Confirmed",
        className:
          "border-[var(--cavil-ink)] bg-[var(--cavil-ink)] text-[var(--cavil-white)]",
      };
    case "needs_clarification":
      return {
        label: "Needs Clarification",
        className:
          "border-[var(--cavil-accent)] bg-[var(--cavil-white)] text-[var(--cavil-accent)]",
      };
    case "draft":
    default:
      return {
        label: "Draft · Intake",
        className:
          "border-[var(--cavil-line)] bg-[var(--cavil-white)] text-[var(--cavil-ink)]",
      };
  }
}

function formatTimestamp(isoString: string | null): string {
  if (!isoString) return "";
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return isoString;
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DecisionBriefPanel({
  detail,
  isSavingEdit,
  isConfirming,
  isRestarting,
  isTestingGate,
  actionError,
  gateResult,
  onSaveEdit,
  onConfirmBrief,
  onRestartBrief,
  onTriggerResearchGate,
  onFocusMissingField,
}: DecisionBriefPanelProps) {
  const {
    decision_id: decisionId,
    title,
    status,
    brief,
    missing_fields: missingFields,
    can_confirm: canConfirm,
    confirmed_at: confirmedAt,
  } = detail;

  const [isEditing, setIsEditing] = useState(false);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [draftTitle, setDraftTitle] = useState(title);
  const [draftType, setDraftType] = useState<DecisionType>(brief.decision_type);
  const [draftFields, setDraftFields] = useState<Record<BriefFieldKey, string>>({
    company_context: brief.company_context ?? "",
    proposed_decision: brief.proposed_decision ?? "",
    target_segment: brief.target_segment ?? "",
    desired_outcome: brief.desired_outcome ?? "",
    constraints: brief.constraints ?? "",
    known_evidence: brief.known_evidence ?? "",
  });

  const isConfirmed = status === "confirmed";
  const isBusy = isSavingEdit || isConfirming || isRestarting;
  const statusBadge = getBriefStatusBadge(status);

  const missingMap = new Map<BriefFieldKey, MissingFieldItem>();
  for (const item of missingFields) {
    missingMap.set(item.field, item);
  }

  const requiredMissing = missingFields.filter(
    (item) => item.severity === "required",
  );

  const openEditMode = () => {
    setDraftTitle(title);
    setDraftType(brief.decision_type);
    setDraftFields({
      company_context: brief.company_context ?? "",
      proposed_decision: brief.proposed_decision ?? "",
      target_segment: brief.target_segment ?? "",
      desired_outcome: brief.desired_outcome ?? "",
      constraints: brief.constraints ?? "",
      known_evidence: brief.known_evidence ?? "",
    });
    setEditError(null);
    setConfirmRestartOpen(false);
    setIsEditing(true);
  };

  const handleEditSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = draftTitle.trim();
    if (!trimmedTitle) {
      setEditError("Brief title is required.");
      return;
    }

    setEditError(null);
    const payload: UpdateDecisionPayload = {
      title: trimmedTitle,
      brief: {
        decision_type: draftType,
        company_context: draftFields.company_context.trim() || null,
        proposed_decision: draftFields.proposed_decision.trim() || null,
        target_segment: draftFields.target_segment.trim() || null,
        desired_outcome: draftFields.desired_outcome.trim() || null,
        constraints: draftFields.constraints.trim() || null,
        known_evidence: draftFields.known_evidence.trim() || null,
      },
    };

    const saved = await onSaveEdit(payload);
    if (saved) {
      setIsEditing(false);
    }
  };

  const handleConfirmRestart = async () => {
    await onRestartBrief();
    setConfirmRestartOpen(false);
    setIsEditing(false);
  };

  return (
    <section
      aria-label="Decision Brief"
      className="flex flex-col rounded-[var(--cavil-radius-md)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] text-[var(--cavil-ink)]"
    >
      {/* Editorial Brief Header */}
      <div className="border-b border-[var(--cavil-line)] bg-[var(--cavil-white)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-medium text-[var(--cavil-muted)]">
              {decisionId}
            </span>
            <span
              className={`inline-flex items-center rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${statusBadge.className}`}
            >
              {statusBadge.label}
            </span>
          </div>

          <span className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2 py-0.5 font-mono text-[11px] text-[var(--cavil-ink)]">
            {formatDecisionTypeLabel(brief.decision_type)}
          </span>
        </div>

        <h2 className="font-editorial mt-3 text-xl leading-snug text-[var(--cavil-ink)] sm:text-2xl">
          {title}
        </h2>

        {/* Top-level Brief Controls */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!isEditing && (
            <button
              type="button"
              onClick={openEditMode}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-ink)] transition-colors hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M11.5 2.5L13.5 4.5L5.5 12.5H3.5V10.5L11.5 2.5Z"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeLinejoin="miter"
                />
              </svg>
              Edit Brief
            </button>
          )}

          {!confirmRestartOpen ? (
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setConfirmRestartOpen(true);
              }}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-1.5 text-xs font-medium text-[var(--cavil-muted)] transition-colors hover:bg-[var(--cavil-light-hover)] hover:text-[var(--cavil-ink)] disabled:opacity-50"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M2.5 8A5.5 5.5 0 1 1 4.1 11.9M2.5 13.5V10.5H5.5"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeLinecap="square"
                />
              </svg>
              Restart Brief
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-paper)] px-2.5 py-1.5 text-xs">
              <span className="font-medium text-[var(--cavil-ink)]">
                Clear extracted brief fields and restart?
              </span>
              <button
                type="button"
                onClick={handleConfirmRestart}
                disabled={isRestarting}
                className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-2.5 py-1 font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
              >
                {isRestarting ? "Restarting..." : "Confirm Restart"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestartOpen(false)}
                disabled={isRestarting}
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-2.5 py-1 text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)]"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {/* Confirmed state timestamp & re-confirmation notice */}
        {isConfirmed && (
          <div className="mt-4 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[var(--cavil-ink)]">
                Brief Confirmed
              </span>
              {confirmedAt && (
                <span className="font-mono text-[11px] text-[var(--cavil-muted)]">
                  {formatTimestamp(confirmedAt)}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--cavil-muted)]">
              Editing any field below will revert this brief to draft status and
              require re-confirmation.
            </p>
          </div>
        )}
      </div>

      {/* Inline error display */}
      {(actionError || editError) && (
        <div
          role="alert"
          className="mx-5 mt-4 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] p-3 text-xs text-[var(--cavil-ink)]"
        >
          <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-accent)]">
            Brief Action Error
          </p>
          <p className="mt-1 leading-relaxed">{editError || actionError}</p>
        </div>
      )}

      {/* Brief Content: Edit Mode vs Read Mode */}
      <div className="flex-1 space-y-4 p-5">
        {isEditing ? (
          <form onSubmit={handleEditSubmit} className="space-y-4">
            {isConfirmed && (
              <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-accent)] bg-[var(--cavil-white)] px-3 py-2 text-xs text-[var(--cavil-ink)]">
                Note: Saving edits on a confirmed brief will reset confirmation
                status and require re-confirmation.
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="brief-edit-title"
                className="block text-xs font-medium text-[var(--cavil-ink)]"
              >
                Investigation Title
              </label>
              <input
                id="brief-edit-title"
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-2 text-sm text-[var(--cavil-ink)] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="brief-edit-type"
                className="block text-xs font-medium text-[var(--cavil-ink)]"
              >
                Decision Type
              </label>
              <select
                id="brief-edit-type"
                value={draftType}
                onChange={(e) => setDraftType(e.target.value as DecisionType)}
                className="w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-2 text-sm text-[var(--cavil-ink)] focus:outline-none"
              >
                {DECISION_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            {BRIEF_FIELD_DEFINITIONS.map((fieldDef) => (
              <div key={fieldDef.key} className="space-y-1.5">
                <label
                  htmlFor={`brief-edit-${fieldDef.key}`}
                  className="flex items-center justify-between text-xs font-medium text-[var(--cavil-ink)]"
                >
                  <span>{fieldDef.label}</span>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--cavil-muted)]">
                    {fieldDef.requiredByDefault ? "Required" : "Recommended"}
                  </span>
                </label>
                <textarea
                  id={`brief-edit-${fieldDef.key}`}
                  rows={3}
                  value={draftFields[fieldDef.key]}
                  onChange={(e) =>
                    setDraftFields((prev) => ({
                      ...prev,
                      [fieldDef.key]: e.target.value,
                    }))
                  }
                  placeholder={fieldDef.placeholder}
                  className="w-full rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3 py-2 text-xs leading-relaxed text-[var(--cavil-ink)] placeholder:text-[var(--cavil-muted)] focus:outline-none"
                />
              </div>
            ))}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setEditError(null);
                }}
                disabled={isSavingEdit}
                className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] px-3.5 py-2 text-xs font-medium text-[var(--cavil-ink)] hover:bg-[var(--cavil-light-hover)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)] disabled:opacity-50"
              >
                {isSavingEdit ? "Saving..." : "Save Draft"}
              </button>
            </div>
          </form>
        ) : (
          <dl className="space-y-3">
            {BRIEF_FIELD_DEFINITIONS.map((fieldDef) => {
              const rawValue = brief[fieldDef.key];
              const value =
                typeof rawValue === "string" && rawValue.trim()
                  ? rawValue.trim()
                  : null;
              const missingItem = missingMap.get(fieldDef.key);
              const isRequiredGap = missingItem?.severity === "required";

              return (
                <div
                  key={fieldDef.key}
                  className={`rounded-[var(--cavil-radius-sm)] border bg-[var(--cavil-white)] p-3.5 ${
                    isRequiredGap
                      ? "border-[var(--cavil-accent)]"
                      : "border-[var(--cavil-line)]"
                  }`}
                >
                  <dt className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-muted)]">
                      {fieldDef.label}
                    </span>

                    {!value && missingItem && (
                      <span
                        className={`rounded-[var(--cavil-radius-sm)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                          isRequiredGap
                            ? "border-[var(--cavil-accent)] text-[var(--cavil-accent)]"
                            : "border-[var(--cavil-line)] text-[var(--cavil-muted)]"
                        }`}
                      >
                        {isRequiredGap
                          ? "Required before confirmation"
                          : "Recommended context"}
                      </span>
                    )}
                  </dt>

                  <dd className="mt-2 text-xs leading-relaxed text-[var(--cavil-ink)]">
                    {value ? (
                      <p className="whitespace-pre-wrap">{value}</p>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[var(--cavil-muted)]">
                          {missingItem?.question || "Not captured yet."}
                        </p>
                        {onFocusMissingField && (
                          <button
                            type="button"
                            data-field-id={fieldDef.key}
                            aria-label={`Answer ${fieldDef.label} in chat`}
                            onClick={() => onFocusMissingField(fieldDef.key)}
                            className="inline-flex items-center gap-1 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2.5 py-1 text-[11px] font-medium text-[var(--cavil-ink)] transition-colors hover:bg-[var(--cavil-light-hover)]"
                          >
                            Answer in chat
                          </button>
                        )}
                      </div>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}

        {/* Confirm Brief Gate */}
        {!isEditing && (
          <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-white)] p-4">
            {!isConfirmed ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[var(--cavil-ink)]">
                      Human Confirmation Gate
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--cavil-muted)]">
                      Confirming locks the brief baseline before hypothesis
                      decomposition.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={onConfirmBrief}
                    disabled={!canConfirm || isBusy}
                    className="inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-xs font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isConfirming ? "Confirming..." : "Confirm Brief"}
                  </button>
                </div>

                {!canConfirm && (
                  <p className="border-t border-[var(--cavil-line)] pt-2.5 text-[11px] leading-relaxed text-[var(--cavil-muted)]">
                    <span className="font-medium text-[var(--cavil-ink)]">
                      Confirmation disabled:
                    </span>{" "}
                    {requiredMissing.length > 0
                      ? `Missing required fields — ${requiredMissing
                          .map((m) => m.label)
                          .join(", ")}.`
                      : "Complete all required brief fields before confirming."}
                  </p>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[var(--cavil-ink)]">
                    Brief Confirmed
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--cavil-muted)]">
                    {confirmedAt
                      ? `Confirmed ${formatTimestamp(confirmedAt)}`
                      : "Confirmation recorded"}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] px-2.5 py-1 font-mono text-[11px] text-[var(--cavil-ink)]">
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 4.5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="square"
                    />
                  </svg>
                  Confirmed
                </span>
              </div>
            )}
          </div>
        )}

        {/* Research & Hypothesis Stage Gate Card */}
        <div className="rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-ink)] bg-[var(--cavil-black)] p-4 text-[var(--cavil-white)]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--cavil-dark-muted)]">
                Research &amp; Hypothesis Stage
              </p>
              <p className="mt-1.5 text-xs font-medium text-[var(--cavil-white)]">
                {isConfirmed
                  ? "Brief Confirmed · Ready for Hypothesis Decomposition"
                  : "Blocked until Decision Brief is confirmed"}
              </p>
            </div>

            <button
              type="button"
              onClick={onTriggerResearchGate}
              disabled={isTestingGate}
              className={`inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] px-3.5 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                isConfirmed
                  ? "bg-[var(--cavil-accent)] text-[var(--cavil-white)] hover:bg-[var(--cavil-accent-hover)]"
                  : "border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] text-[var(--cavil-white)] hover:bg-[var(--cavil-dark-hover)]"
              }`}
            >
              {isTestingGate
                ? "Checking Gate..."
                : isConfirmed
                  ? "Begin Research"
                  : "Test Research Gate"}
            </button>
          </div>

          {gateResult && (
            <div
              role="status"
              aria-live="polite"
              className={`mt-3 rounded-[var(--cavil-radius-sm)] border p-3 text-xs ${
                gateResult.kind === "ready"
                  ? "border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] text-[var(--cavil-white)]"
                  : "border-[var(--cavil-accent)] bg-[var(--cavil-surface)] text-[var(--cavil-white)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-wider text-[var(--cavil-dark-muted)]">
                <span>
                  {gateResult.kind === "ready"
                    ? "Gate Open"
                    : gateResult.kind === "blocked"
                      ? "Gate Blocked"
                      : "Gate Error"}
                </span>
                {gateResult.statusCode !== undefined && (
                  <span>HTTP {gateResult.statusCode}</span>
                )}
              </div>
              <p className="mt-1.5 leading-relaxed text-[var(--cavil-white)]">
                {gateResult.message}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
