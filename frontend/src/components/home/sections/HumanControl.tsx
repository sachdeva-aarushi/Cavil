"use client";

import { DrawRule, Label, Rise, Shell, WordsIn } from "../shared";

const CHECKPOINTS = [
  { n: "One", name: "Confirm the brief", text: "You approve the normalized decision brief before any research begins." },
  { n: "Two", name: "Adjudicate the evidence", text: "Accept, reject, edit or leave evidence unresolved. The original model suggestion and your reviewed state remain distinct." },
  { n: "Three", name: "Approve the experiment", text: "You edit and explicitly approve the metric, baseline, guardrails, duration and decision rule." },
];

const BOUNDARIES = [
  "External retrieval is read-only.",
  "Retrieved pages and uploaded files are treated as untrusted. Instructions inside them never become agent instructions.",
  "Cavil does not deploy features, change repositories, contact customers or spend money.",
  "Missing evidence and incomplete fields are surfaced, never silently invented.",
];

export function HumanControl() {
  return (
    <section id="human-control" className="bg-[var(--white)] py-28 md:py-44">
      <Shell>
        <Label>Human control</Label>
        <h2 className="display mt-8 max-w-[20ch] text-[clamp(2.6rem,6.6vw,7rem)]">
          <WordsIn
            text="Cavil prepares the decision. The founder makes it."
            stagger={0.05}
            emphasis={["founder"]}
          />
        </h2>

        <div className="mt-20 grid md:mt-28 md:grid-cols-3 md:gap-x-0">
          {CHECKPOINTS.map((c, i) => (
            <div key={c.name} className={`md:px-8 ${i === 0 ? "md:pl-0" : "md:border-l md:border-[var(--border)]"}`}>
              <DrawRule className="bg-[var(--ink)] md:hidden" />
              <Rise delay={i * 0.1} className="py-9 md:pt-0">
                <p className="display text-[1.25rem] italic text-[var(--violet)]">Checkpoint {c.n}</p>
                <h3 className="display mt-3 text-[1.9rem] md:text-[2.2rem]">{c.name}</h3>
                <p className="mt-4 max-w-[24rem] text-[0.9375rem] leading-[1.75] text-[var(--graphite)]">{c.text}</p>
              </Rise>
            </div>
          ))}
        </div>

        <div className="mt-24 grid gap-10 border-t border-[var(--ink)] pt-10 md:grid-cols-12">
          <h3 className="display text-[1.9rem] md:col-span-4">System boundaries</h3>
          <ul className="md:col-span-7 md:col-start-6">
            {BOUNDARIES.map((b, i) => (
              <Rise key={b} delay={i * 0.08}>
                <li className="border-b border-[var(--border)] py-4 text-[1rem] leading-[1.6]">{b}</li>
              </Rise>
            ))}
          </ul>
        </div>
      </Shell>
    </section>
  );
}
