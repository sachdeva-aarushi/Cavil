"use client";

import { motion } from "framer-motion";
import { EASE, Label, Rise, Shell, useReducedMotionPreference, WordsIn } from "../shared";

const FIELDS = [
  { name: "Cohort", text: "Which customers the test applies to.", status: "Drafted" },
  { name: "Method", text: "How the assumption will be tested.", status: "Drafted" },
  { name: "Primary metric", text: "The single measure the decision rests on.", status: "Drafted" },
  { name: "Baseline", text: "Where that metric stands today.", status: "Needs your input" },
  { name: "Guardrails", text: "What must not get worse while testing.", status: "Drafted" },
  { name: "Duration", text: "How long the test runs.", status: "Drafted" },
  { name: "Decision rule", text: "What result leads to which decision.", status: "Needs your input" },
];

export function Experiment() {
  const reduced = useReducedMotionPreference() !== false;
  return (
    <section id="experiment" className="bg-[var(--mist)] py-28 md:py-44">
      <Shell>
        <div className="grid gap-16 md:grid-cols-12 md:gap-10">
          <div className="md:col-span-5">
            <Label>Experiment compiler</Label>
            <h2 className="display mt-8 text-[clamp(2.9rem,6.4vw,6.5rem)]">
              <WordsIn text="Turn the biggest unknown into the smallest test." emphasis={["smallest"]} />
            </h2>
            <Rise className="mt-10 max-w-[30rem] space-y-5 text-[1.0625rem] leading-[1.8] text-[var(--graphite)]">
              <p>
                Cavil drafts an experiment around the most consequential unresolved assumption,
                so the next step is a measurement instead of a debate.
              </p>
              <p>
                It never invents a baseline, a success threshold, a sample size or a decision
                rule. Whatever is missing stays visible until you define it.
              </p>
            </Rise>
          </div>

          <div className="md:col-span-6 md:col-start-7">
            <motion.div
              className="border border-[var(--ink)] bg-[var(--white)] p-6 md:p-10"
              initial={{ opacity: reduced ? 1 : 0, y: reduced ? 0 : 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 1, ease: EASE }}
            >
              <div className="flex items-baseline justify-between gap-4 border-b border-[var(--ink)] pb-4">
                <p className="display text-[1.75rem]">Experiment brief</p>
                <p className="text-[0.75rem] font-medium text-[var(--graphite)]">Illustrative layout</p>
              </div>
              <ul>
                {FIELDS.map((f, i) => {
                  const open = f.status !== "Drafted";
                  return (
                    <motion.li
                      key={f.name}
                      className="grid grid-cols-[1fr_auto] items-center gap-4 border-b border-[var(--border)] py-4"
                      initial={{ opacity: reduced ? 1 : 0 }}
                      whileInView={{ opacity: 1 }}
                      viewport={{ once: true, amount: 0.8 }}
                      transition={{ duration: 0.6, delay: 0.15 + i * 0.1 }}
                    >
                      <div>
                        <p className="text-[0.9375rem] font-semibold">{f.name}</p>
                        <p className="text-[0.8125rem] leading-snug text-[var(--graphite)]">{f.text}</p>
                      </div>
                      <span
                        className={`whitespace-nowrap px-3 py-1 text-[0.75rem] font-semibold ${
                          open
                            ? "border border-[var(--violet)] bg-[var(--white)] text-[var(--violet)]"
                            : "bg-[var(--sky)] text-[var(--ink)]"
                        }`}
                      >
                        {f.status}
                      </span>
                    </motion.li>
                  );
                })}
              </ul>
              <p className="mt-6 text-[0.875rem] font-semibold">Founder approval required before the experiment is treated as approved.</p>
            </motion.div>
          </div>
        </div>
      </Shell>
    </section>
  );
}
