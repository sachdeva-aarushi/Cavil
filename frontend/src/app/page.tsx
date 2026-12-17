import React from "react";
import Link from "next/link";
import { TopNav } from "@/components/brand/TopNav";
import { WireframeWave } from "@/components/brand/WireframeWave";
import { CavilMark } from "@/components/brand/CavilMark";

const WORKFLOW_STAGES = [
  {
    step: "01",
    title: "Decision Brief",
    description:
      "Frame the proposed product bet, target segment, intended outcome, and constraints. CAVIL surfaces missing context and waits for explicit confirmation before any research begins.",
  },
  {
    step: "02",
    title: "Adversarial Research",
    description:
      "Decompose the bet into 3 to 7 falsifiable hypotheses. Separate support-seeking and disconfirmation plans retrieve bounded internal CSV signals and public source passages.",
  },
  {
    step: "03",
    title: "Claim Verification",
    description:
      "Canonicalize sources, deduplicate repeated announcements, and classify each passage as supports, contradicts, qualifies, neutral, or unverified for human review.",
  },
  {
    step: "04",
    title: "Human-Approved Experiment",
    description:
      "Compile the smallest measurable pilot for the highest-risk unresolved assumption, complete with baseline plan, guardrails, and decision rules—never executed without approval.",
  },
] as const;

const RELATION_LABELS = [
  {
    label: "supports",
    meaning: "Passage is relevant and consistent with the stated hypothesis.",
  },
  {
    label: "contradicts",
    meaning: "Passage directly challenges a material premise of the bet.",
  },
  {
    label: "qualifies",
    meaning: "Passage narrows scope, segment fit, or operating conditions.",
  },
  {
    label: "neutral",
    meaning: "Related context that neither confirms nor refutes the claim.",
  },
  {
    label: "unverified",
    meaning: "Source or passage could not be checked reliably within bounds.",
  },
] as const;

const GUARDRAILS = [
  {
    title: "No opaque viability scores",
    detail:
      "CAVIL never collapses conflicting evidence into a 0–100 startup or PMF score. Authority, recency, specificity, and segment fit stay separate.",
  },
  {
    title: "Explicit human adjudication",
    detail:
      "Founders can accept, reject, edit, or mark evidence unresolved. Original model suggestions and human overrides are preserved side by side.",
  },
  {
    title: "Bounded, read-only execution",
    detail:
      "External adapters are strictly read-only with per-source request caps and timeouts. CAVIL never deploys code, writes to CRMs, or makes build/kill calls.",
  },
] as const;

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--cavil-black)] text-[var(--cavil-white)]">
      <TopNav />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative flex min-h-[calc(100vh-4.5rem)] flex-col justify-between overflow-hidden border-b border-[var(--cavil-dark-line)] px-6 py-14 lg:px-10 lg:py-20">
          <div className="pointer-events-none absolute inset-0 z-0">
            <WireframeWave variant="hero" />
          </div>

          <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-between gap-12">
            <div className="max-w-5xl pt-4 sm:pt-8">
              <p className="mb-5 font-mono text-xs uppercase tracking-[0.22em] text-[var(--cavil-dark-muted)]">
                Pre-Commitment Product Decision Intelligence
              </p>
              <h1 className="font-editorial text-5xl leading-[0.98] font-normal text-[var(--cavil-white)] sm:text-7xl lg:text-[5.5rem]">
                Challenge the bet before you build.
              </h1>
            </div>

            <div className="flex flex-col items-start justify-between gap-8 pb-2 md:flex-row md:items-end">
              <p className="max-w-xl rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-black)] py-1 pr-3 text-base leading-relaxed text-[var(--cavil-dark-muted)] sm:text-lg">
                CAVIL investigates consequential product bets by combining
                internal customer data with adversarial external research,
                claim-level verification, and human-approved experiments.
              </p>

              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                <Link
                  href="/chat"
                  className="inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-6 py-3.5 text-sm font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
                >
                  Start Investigation
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line-strong)] bg-[var(--cavil-black)]/80 px-6 py-3.5 text-sm font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-dark-hover)]"
                >
                  Read the Workflow
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Section 1: The Bet */}
        <section
          id="the-bet"
          className="border-b border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-6 py-20 text-[var(--cavil-ink)] lg:px-10 lg:py-24"
        >
          <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--cavil-muted)]">
                01 · The Bet
              </p>
              <h2 className="font-editorial mt-3 text-3xl leading-tight sm:text-4xl">
                Confirmation bias is expensive in code.
              </h2>
            </div>

            <div className="space-y-5 text-base leading-relaxed text-[var(--cavil-ink)]/85 lg:col-span-8 lg:text-lg">
              <p>
                Early-stage teams rarely lack ideas or feature requests. What
                they lack before committing engineering sprints is a structured
                way to test whether customer tickets, usage patterns, and public
                competitor reality actually support the bet.
              </p>
              <p>
                CAVIL does not generate generic business plans or rubber-stamp a
                roadmap. It treats a proposed feature as a set of falsifiable
                assumptions, searches for what would make the bet fail, and
                places every source excerpt in front of the founder.
              </p>
            </div>
          </div>
        </section>

        {/* Section 2: How It Works */}
        <section
          id="how-it-works"
          className="border-b border-[var(--cavil-dark-line)] bg-[var(--cavil-surface)] px-6 py-20 text-[var(--cavil-white)] lg:px-10 lg:py-24"
        >
          <div className="mx-auto max-w-7xl">
            <div className="mb-12 max-w-2xl">
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--cavil-dark-muted)]">
                02 · How It Works
              </p>
              <h2 className="font-editorial mt-3 text-3xl leading-tight sm:text-4xl">
                One bounded workflow from brief to pilot.
              </h2>
            </div>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STAGES.map((stage) => (
                <article
                  key={stage.step}
                  className="flex flex-col justify-between rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] p-6"
                >
                  <div>
                    <span className="font-mono text-xs tracking-widest text-[var(--cavil-accent)]">
                      STAGE {stage.step}
                    </span>
                    <h3 className="mt-3 text-lg font-medium text-[var(--cavil-white)]">
                      {stage.title}
                    </h3>
                    <p className="mt-3 text-sm leading-relaxed text-[var(--cavil-dark-muted)]">
                      {stage.description}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Section 3: Evidence */}
        <section
          id="evidence"
          className="border-b border-[var(--cavil-line)] bg-[var(--cavil-white)] px-6 py-20 text-[var(--cavil-ink)] lg:px-10 lg:py-24"
        >
          <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--cavil-muted)]">
                03 · Evidence Integrity
              </p>
              <h2 className="font-editorial mt-3 text-3xl leading-tight sm:text-4xl">
                Every claim traces back to a passage or an explicit gap.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-[var(--cavil-muted)]">
                Internal CSV rows retain dataset name and row identifiers.
                External passages retain canonical URLs and locators. Missing
                evidence is reported as missing—never filled in.
              </p>
            </div>

            <div className="lg:col-span-7">
              <div className="divide-y divide-[var(--cavil-line)] border-y border-[var(--cavil-line)]">
                {RELATION_LABELS.map((item) => (
                  <div
                    key={item.label}
                    className="grid gap-2 py-4 sm:grid-cols-12 sm:items-baseline"
                  >
                    <div className="sm:col-span-4">
                      <code className="inline-block rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-line)] bg-[var(--cavil-paper)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--cavil-ink)]">
                        {item.label}
                      </code>
                    </div>
                    <p className="text-sm leading-relaxed text-[var(--cavil-ink)]/85 sm:col-span-8">
                      {item.meaning}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Guardrails */}
        <section
          id="guardrails"
          className="border-b border-[var(--cavil-dark-line)] bg-[var(--cavil-black)] px-6 py-20 text-[var(--cavil-white)] lg:px-10 lg:py-24"
        >
          <div className="mx-auto max-w-7xl">
            <div className="mb-12 flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <div className="max-w-2xl">
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--cavil-dark-muted)]">
                  04 · Guardrails
                </p>
                <h2 className="font-editorial mt-3 text-3xl leading-tight sm:text-4xl">
                  Human judgment by design.
                </h2>
              </div>
              <Link
                href="/chat"
                className="inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-5 py-3 text-sm font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
              >
                Start Investigation
              </Link>
            </div>

            <div className="grid gap-6 md:grid-cols-3">
              {GUARDRAILS.map((item) => (
                <div
                  key={item.title}
                  className="rounded-[var(--cavil-radius-md)] border border-[var(--cavil-dark-line)] bg-[var(--cavil-surface)] p-6"
                >
                  <h3 className="text-base font-medium text-[var(--cavil-white)]">
                    {item.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-[var(--cavil-dark-muted)]">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[var(--cavil-black)] px-6 py-8 text-[var(--cavil-dark-muted)] lg:px-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <span className="text-[var(--cavil-white)]">
              <CavilMark />
            </span>
            <span className="text-xs">
              Challenge the bet before you build.
            </span>
          </div>
          <p className="font-mono text-xs">
            Pre-commitment product decision intelligence
          </p>
        </div>
      </footer>
    </div>
  );
}
