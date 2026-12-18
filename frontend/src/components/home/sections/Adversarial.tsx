"use client";

import { motion } from "framer-motion";
import {
  DrawRule,
  EASE,
  Label,
  Rise,
  Shell,
  useReducedMotionPreference,
  WordsIn,
} from "../shared";

const SUPPORT = [
  "Teams asking for scheduled reports in admin tools",
  "Customers requesting a weekly summary for leadership",
];
const DISCONFIRM = [
  "Teams that stopped using scheduled reports",
  "Manual export described as good enough",
];

function Lane({
  title,
  note,
  queries,
  tone,
  from,
}: {
  title: string;
  note: string;
  queries: string[];
  tone: "blue" | "violet";
  from: number;
}) {
  const reduced = useReducedMotionPreference() !== false;
  const color = tone === "blue" ? "var(--blue)" : "var(--violet)";
  return (
    <motion.div
      initial={{ opacity: reduced ? 1 : 0, x: reduced ? 0 : from }}
      whileInView={{ opacity: 1, x: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 1, ease: EASE }}
      className="bg-[var(--white)] p-8 md:p-12"
    >
      <div className="h-[3px] w-14" style={{ background: color }} aria-hidden="true" />
      <h3 className="display mt-6 text-[2rem] md:text-[2.5rem]">{title}</h3>
      <p className="mt-3 max-w-[24rem] text-[0.9375rem] leading-[1.7] text-[var(--graphite)]">{note}</p>
      <p className="mt-8 text-[0.75rem] font-semibold uppercase tracking-[0.2em] text-[var(--graphite)]">
        Planned queries
      </p>
      <ul className="mt-3">
        {queries.map((q) => (
          <li key={q} className="border-t border-[var(--border)] py-3 text-[0.9375rem]">
            {q}
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

export function Adversarial() {
  return (
    <section id="adversarial" className="bg-[var(--white)] py-28 md:py-44">
      <Shell>
        <Label>Adversarial research</Label>
        <h2 className="display mt-8 max-w-[18ch] text-[clamp(2.9rem,7.2vw,7.5rem)]">
          <WordsIn text="Ask what would prove it wrong." emphasis={["wrong"]} />
        </h2>
        <Rise className="mt-10 max-w-[40rem] text-[1.0625rem] leading-[1.8] text-[var(--graphite)]">
          <p>
            For every hypothesis Cavil writes two separate research plans: one that looks for
            support and one that looks for disconfirmation. Missing counter-evidence is never
            treated as proof. Cavil reports which sources it searched and what remains uncertain.
          </p>
        </Rise>

        <div className="mt-20 md:mt-28">
          <p className="mb-6 text-[0.8125rem] font-medium text-[var(--graphite)]">
            Illustrative plan for H1: &ldquo;Admins want recurring reports, not only one-off exports.&rdquo;
          </p>
          <div className="grid gap-px bg-[var(--border)] md:grid-cols-2">
            <Lane
              title="Support-seeking"
              note="Where would we see the hypothesis holding true?"
              queries={SUPPORT}
              tone="blue"
              from={-40}
            />
            <Lane
              title="Disconfirmation"
              note="Where would we see it fail?"
              queries={DISCONFIRM}
              tone="violet"
              from={40}
            />
          </div>
          <DrawRule className="bg-[var(--ink)]" />
          <p className="pt-6 text-[1rem] text-[var(--graphite)] md:text-center">
            Both paths converge on one step: passages are normalized, deduplicated and assessed
            against the hypothesis.
          </p>
        </div>
      </Shell>
    </section>
  );
}
