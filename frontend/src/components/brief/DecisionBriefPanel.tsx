"use client";

import React, { useState } from "react";
import Link from "next/link";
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
          "border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]",
      };
    case "needs_clarification":
      return {
        label: "Needs Clarification",
        className:
          "border-[var(--ws-line-strong)] bg-white/90 text-[var(--ws-ink)]",
      };
    case "draft":
    default:
      return {
        label: "Draft · Intake",
        className:
          "border-[var(--ws-line)] bg-[var(--ws-glass-subtle)] text-[var(--ws-muted)]",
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
      className="ws-glass-panel flex flex-col overflow-hidden text-[var(--ws-ink)]"
    >
      {/* Editorial Brief Header */}
      <div className="border-b border-[var(--ws-line)] bg-white/55 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-medium text-[var(--ws-muted)]">
              {decisionId}
            </span>
            <span
              className={`inline-flex items-center rounded-[var(--ws-radius-pill)] border px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider ${statusBadge.className}`}
            >
              {statusBadge.label}
            </span>
          </div>

          <span className="ws-pill font-mono text-[11px] text-[var(--ws-ink)]">
            {formatDecisionTypeLabel(brief.decision_type)}
          </span>
        </div>

        <h1 className="ws-display mt-3 text-2xl leading-snug sm:text-3xl">
          {title}
        </h1>

        {/* Top-level Brief Controls */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!isEditing && (
            <button
              type="button"
              onClick={openEditMode}
              disabled={isBusy}
              className="ws-btn-secondary"
            >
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
              className="ws-btn-secondary text-[var(--ws-muted)]"
            >
              Restart Brief
            </button>
          ) : (
            <div className="ws-glass-card flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs">
              <span className="font-medium text-[var(--ws-ink)]">
                Clear extracted brief fields and restart?
              </span>
              <button
                type="button"
                onClick={handleConfirmRestart}
                disabled={isRestarting}
                className="ws-btn-primary px-3 py-1 text-xs"
              >
                {isRestarting ? "Restarting..." : "Confirm Restart"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestartOpen(false)}
                disabled={isRestarting}
                className="ws-btn-secondary px-3 py-1 text-xs"
              >
                Cancel
              </button>
            </div>
          )}

          <Link
            href={`/decisions/${decisionId}/sources`}
            className="ws-btn-secondary ml-auto"
          >
            Evidence Intake →
          </Link>
        </div>

        {/* Confirmed state timestamp & re-confirmation notice */}
        {isConfirmed && (
          <div className="ws-neu-inset mt-4 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[var(--ws-accent-hover)]">
                Brief Confirmed
              </span>
              {confirmedAt && (
                <span className="font-mono text-[11px] text-[var(--ws-muted)]">
                  {formatTimestamp(confirmedAt)}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--ws-muted)]">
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
          className="mx-5 mt-4 rounded-[var(--ws-radius-sm)] border border-[var(--ws-accent)]/40 bg-[var(--ws-accent-soft)] p-3.5 text-xs text-[var(--ws-ink)] sm:mx-6"
        >
          <p className="ws-label text-[var(--ws-accent-hover)]">
            Brief Action Error
          </p>
          <p className="mt-1 leading-relaxed">{editError || actionError}</p>
        </div>
      )}

      {/* Brief Content: Edit Mode vs Read Mode */}
      <div className="flex-1 space-y-5 p-5 sm:p-6">
        {isEditing ? (
          <form onSubmit={handleEditSubmit} className="space-y-4">
            {isConfirmed && (
              <div className="rounded-[var(--ws-radius-sm)] border border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--ws-ink)]">
                Note: Saving edits on a confirmed brief will reset confirmation
                status and require re-confirmation.
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="brief-edit-title"
                className="block text-xs font-medium text-[var(--ws-ink)]"
              >
                Investigation Title
              </label>
              <input
                id="brief-edit-title"
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="ws-neu-inset w-full px-3.5 py-2 text-sm text-[var(--ws-ink)] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="brief-edit-type"
                className="block text-xs font-medium text-[var(--ws-ink)]"
              >
                Decision Type
              </label>
              <select
                id="brief-edit-type"
                value={draftType}
                onChange={(e) => setDraftType(e.target.value as DecisionType)}
                className="ws-neu-inset w-full px-3.5 py-2 text-sm text-[var(--ws-ink)] focus:outline-none"
              >
                {DECISION_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {BRIEF_FIELD_DEFINITIONS.map((fieldDef) => (
                <div key={fieldDef.key} className="space-y-1.5">
                  <label
                    htmlFor={`brief-edit-${fieldDef.key}`}
                    className="flex items-center justify-between text-xs font-medium text-[var(--ws-ink)]"
                  >
                    <span>{fieldDef.label}</span>
                    <span className="ws-label text-[10px]">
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
                    className="ws-neu-inset w-full px-3 py-2 text-xs leading-relaxed text-[var(--ws-ink)] placeholder:text-[var(--ws-muted)] focus:outline-none"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setEditError(null);
                }}
                disabled={isSavingEdit}
                className="ws-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="ws-btn-primary"
              >
                {isSavingEdit ? "Saving..." : "Save Draft"}
              </button>
            </div>
          </form>
        ) : (
          <dl className="grid gap-3.5 md:grid-cols-2">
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
                  className={`ws-glass-card p-4 ${
                    isRequiredGap ? "border-[var(--ws-accent)]/40" : ""
                  }`}
                >
                  <dt className="flex flex-wrap items-center justify-between gap-2">
                    <span className="ws-label">{fieldDef.label}</span>

                    {!value && missingItem && (
                      <span
                        className={`rounded-[var(--ws-radius-pill)] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                          isRequiredGap
                            ? "border-[var(--ws-accent)]/40 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]"
                            : "border-[var(--ws-line)] bg-white/70 text-[var(--ws-muted)]"
                        }`}
                      >
                        {isRequiredGap
                          ? "Required"
                          : "Recommended"}
                      </span>
                    )}
                  </dt>

                  <dd className="mt-2.5 text-xs leading-relaxed text-[var(--ws-ink)]">
                    {value ? (
                      <p className="whitespace-pre-wrap">{value}</p>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[var(--ws-muted)]">
                          {missingItem?.question || "Not captured yet."}
                        </p>
                        {onFocusMissingField && (
                          <button
                            type="button"
                            data-field-id={fieldDef.key}
                            aria-label={`Answer ${fieldDef.label} in intake drawer`}
                            onClick={() => onFocusMissingField(fieldDef.key)}
                            className="ws-btn-secondary px-2.5 py-1 text-[11px]"
                          >
                            Clarify in Intake Chat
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

        {/* Confirm Brief Gate & Generate Hypotheses CTA */}
        {!isEditing && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="ws-glass-card p-4 sm:p-5">
              {!isConfirmed ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="ws-label">Human Confirmation Gate</p>
                      <p className="mt-1 text-xs text-[var(--ws-muted)]">
                        Confirming locks the brief baseline before hypothesis
                        decomposition.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={onConfirmBrief}
                      disabled={!canConfirm || isBusy}
                      className="ws-btn-primary"
                    >
                      {isConfirming ? "Confirming..." : "Confirm Brief"}
                    </button>
                  </div>

                  {!canConfirm && (
                    <p className="border-t border-[var(--ws-line)] pt-2.5 text-[11px] leading-relaxed text-[var(--ws-muted)]">
                      <span className="font-medium text-[var(--ws-ink)]">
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
                    <p className="ws-label">Human Confirmation Gate</p>
                    <p className="mt-1 text-xs font-medium text-[var(--ws-ink)]">
                      Brief Confirmed
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--ws-muted)]">
                      {confirmedAt
                        ? `Confirmed ${formatTimestamp(confirmedAt)}`
                        : "Confirmation recorded"}
                    </p>
                  </div>
                  <span className="ws-pill border-[var(--ws-accent)]/35 bg-[var(--ws-accent-soft)] text-[var(--ws-accent-hover)]">
                    Confirmed
                  </span>
                </div>
              )}
            </div>

            {/* Hypothesis Stage Gate Card (Light Glassmorphic) */}
            <div className="ws-glass-card flex flex-col justify-between p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="ws-label">Next Stage · Hypotheses</p>
                  <p className="mt-1.5 text-xs font-medium text-[var(--ws-ink)]">
                    {isConfirmed
                      ? "Brief Confirmed · Ready for Hypothesis Decomposition"
                      : "Blocked until Decision Brief is confirmed"}
                  </p>
                </div>

                {isConfirmed ? (
                  <Link
                    href={`/decisions/${decisionId}/hypotheses`}
                    className="ws-btn-primary"
                  >
                    Generate Hypotheses →
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={onTriggerResearchGate}
                    disabled={isTestingGate}
                    className="ws-btn-secondary"
                  >
                    {isTestingGate ? "Checking Gate..." : "Check Stage Gate"}
                  </button>
                )}
              </div>

              {gateResult && (
                <div
                  role="status"
                  aria-live="polite"
                  className="ws-neu-inset mt-3 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-wider text-[var(--ws-muted)]">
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
                  <p className="mt-1.5 leading-relaxed text-[var(--ws-ink)]">
                    {gateResult.message}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
