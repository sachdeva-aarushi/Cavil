"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CavilMark } from "@/components/brand/CavilMark";
import { WireframeWave } from "@/components/brand/WireframeWave";

const SUGGESTED_PROMPTS = [
  {
    title: "AI Incident Remediation",
    prompt:
      "Should we build automated AI incident remediation for mid-market DevOps teams, or start with human-approved runbook drafts?",
  },
  {
    title: "Self-Serve Enterprise Audit",
    prompt:
      "Test whether our support tickets and competitor docs justify building self-serve SOC2 export workflows this quarter.",
  },
  {
    title: "Usage-Based Pricing Shift",
    prompt:
      "Challenge the assumption that seat-based accounts want usage-based billing for automated alert triage.",
  },
  {
    title: "Disconfirming Competitor Check",
    prompt:
      "What evidence would disconfirm demand for an in-app incident postmortem generator compared to existing GitHub workflows?",
  },
] as const;

export function ChatShellPlaceholder() {
  const [inputValue, setInputValue] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState<string | null>(null);

  const handleSelectPrompt = (prompt: string) => {
    setInputValue(prompt);
    setSubmittedQuery(null);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    setSubmittedQuery(trimmed);
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--cavil-black)] text-[var(--cavil-white)]">
      {/* Low-opacity ambient wireframe wave */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <WireframeWave variant="ambient" />
      </div>

      {/* Header */}
      <header className="relative z-10 border-b border-[var(--cavil-dark-line)] bg-[var(--cavil-black)]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="text-[var(--cavil-white)] transition-opacity hover:opacity-85"
              aria-label="Back to CAVIL landing page"
            >
              <CavilMark />
            </Link>
            <span className="hidden h-4 w-px bg-[var(--cavil-dark-line)] sm:inline-block" />
            <Link
              href="/"
              className="text-xs font-medium text-[var(--cavil-dark-muted)] transition-colors hover:text-[var(--cavil-white)]"
            >
              Back to Overview
            </Link>
          </div>

          <span
            role="status"
            className="inline-flex items-center gap-2 rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-surface)] px-3 py-1.5 font-mono text-xs text-[var(--cavil-dark-muted)]"
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[var(--cavil-accent)]"
            />
            Design Shell · Workflows Pending
          </span>
        </div>
      </header>

      {/* Main centered shell */}
      <main className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col justify-between px-6 py-12 sm:py-16">
        <div className="my-auto flex flex-col items-center">
          <div className="max-w-2xl text-center">
            <h1 className="font-editorial text-3xl leading-tight text-[var(--cavil-white)] sm:text-5xl">
              What product bet are we testing?
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-[var(--cavil-dark-muted)] sm:text-base">
              Describe a proposed feature, target customer, and intended outcome.
              CAVIL will decompose hypotheses, gather internal and external
              evidence, and propose a human-approved experiment.
            </p>
          </div>

          {/* 4 suggested prompt cards */}
          <section
            aria-label="Suggested investigation prompts"
            className="mt-10 grid w-full gap-3 sm:grid-cols-2"
          >
            {SUGGESTED_PROMPTS.map((item) => (
              <button
                key={item.title}
                type="button"
                onClick={() => handleSelectPrompt(item.prompt)}
                className="group rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-dark-surface-translucent)] p-4 text-left transition-colors hover:border-[var(--cavil-dark-line-strong)] hover:bg-[var(--cavil-dark-hover)]"
              >
                <span className="block text-sm font-medium text-[var(--cavil-white)] group-hover:text-[var(--cavil-white)]">
                  {item.title}
                </span>
                <span className="mt-1.5 block text-xs leading-relaxed text-[var(--cavil-dark-muted)]">
                  {item.prompt}
                </span>
              </button>
            ))}
          </section>

          {/* Honest inline placeholder notice when submitted */}
          {submittedQuery && (
            <div
              role="status"
              aria-live="polite"
              className="mt-6 w-full rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-surface)] p-4 text-sm"
            >
              <p className="font-mono text-xs uppercase tracking-wider text-[var(--cavil-accent)]">
                Placeholder Shell Notice
              </p>
              <p className="mt-1.5 text-[var(--cavil-white)]">
                Decision brief intake and investigation workflows are not wired
                in this visual foundation step. No AI inference or evidence
                retrieval ran for:
              </p>
              <p className="mt-2 border-l-2 border-[var(--cavil-accent)] pl-3 text-xs text-[var(--cavil-dark-muted)]">
                {submittedQuery}
              </p>
            </div>
          )}
        </div>

        {/* Wide input bar */}
        <form
          onSubmit={handleSubmit}
          className="mt-10 w-full"
          aria-label="Decision investigation input"
        >
          <label htmlFor="decision-prompt-input" className="sr-only">
            Describe the product decision or hypothesis to investigate
          </label>
          <div className="flex items-center gap-3 rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-dark-surface-translucent)] p-2 transition-colors focus-within:border-[var(--cavil-white)]/50">
            <input
              id="decision-prompt-input"
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Describe the feature bet, target segment, and key uncertainty..."
              className="w-full bg-transparent px-3 py-2.5 text-sm text-[var(--cavil-white)] placeholder:text-[var(--cavil-dark-muted)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!inputValue.trim()}
              aria-label="Submit decision prompt"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 text-sm font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Start Brief
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
