"use client";

import { DrawRule, Label, Rise, ScrollWords, Shell } from "../shared";

const PROBLEMS = [
  {
    name: "Fragmented context",
    text: "Customer requests, support tickets, usage and competitor documentation each describe only part of the situation. Founders reconcile them by hand.",
  },
  {
    name: "Confirmation bias",
    text: "Research tends to look for reasons a feature might work. Weak or contradictory signals stay undiscovered.",
  },
  {
    name: "Unclear evidence",
    text: "A relevant source is not proof. A feature request does not establish broad demand, and a competitor's page does not establish adoption.",
  },
  {
    name: "Premature commitment",
    text: "Teams move from an appealing idea to implementation before defining the assumption, the metric, the guardrails or the smallest test.",
  },
];

export function Problem() {
  return (
    <section id="problem" className="bg-[var(--white)] py-28 md:py-44">
      <Shell>
        <Label>The problem</Label>
        <ScrollWords
          text="A feature decision is never backed by one clean dataset."
          className="display mt-8 max-w-[16ch] text-[clamp(2.9rem,8vw,8.5rem)]"
        />

        <div className="mt-20 grid gap-16 md:mt-32 md:grid-cols-12 md:gap-10">
          <Rise className="max-w-[30rem] text-[1.0625rem] leading-[1.8] text-[var(--graphite)] md:col-span-4">
            <p>
              The evidence is scattered, and every source is partial. Generic AI summaries do
              not fix that. Founders need to see which assumptions are being tested, what each
              source actually says, what remains uncertain and what would change the decision.
            </p>
          </Rise>

          <ol className="md:col-span-7 md:col-start-6">
            {PROBLEMS.map((p, i) => (
              <li key={p.name}>
                <DrawRule className="bg-[var(--ink)]" delay={i * 0.08} />
                <Rise delay={0.1} className="grid gap-4 py-9 md:grid-cols-[5rem_1fr] md:py-11">
                  <span className="display text-[2.5rem] italic text-[var(--blue)]" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <h3 className="display text-[1.9rem] md:text-[2.4rem]">{p.name}</h3>
                    <p className="mt-3 max-w-[32rem] text-[0.9375rem] leading-[1.75] text-[var(--graphite)]">
                      {p.text}
                    </p>
                  </div>
                </Rise>
              </li>
            ))}
            <li aria-hidden="true">
              <DrawRule className="bg-[var(--ink)]" delay={0.4} />
            </li>
          </ol>
        </div>
      </Shell>
    </section>
  );
}
