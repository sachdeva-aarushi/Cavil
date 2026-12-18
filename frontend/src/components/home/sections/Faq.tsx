"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { EASE, Label, Shell } from "../shared";

const FAQS = [
  { q: "What is Cavil?", a: "Cavil is an autonomous product decision intelligence agent for early-stage startups. It brings your internal signals together with independent public research, tests the assumptions behind a proposed feature and turns the most important unresolved question into a measurable experiment." },
  { q: "Does Cavil decide whether to build?", a: "No. Cavil does not make the final build, launch, kill or pivot decision, and it does not produce a generic startup score. It makes the reasoning inspectable. The founder remains accountable for the decision." },
  { q: "How does it avoid confirmation bias?", a: "For every hypothesis it builds two separate research plans, one that looks for support and one that looks for disconfirmation. Failing to find counter-evidence is reported with the sources searched, not treated as proof." },
  { q: "What data does Cavil use?", a: "A decision brief, your company CSVs (feature requests, support tickets and usage aggregates), public URLs you provide, and selected public technical sources such as GitHub and Hacker News. External retrieval is read-only." },
  { q: "Which AI models does it use?", a: "Qwen3 4B through a local Ollama install handles reasoning and drafting. A locally run DeBERTa NLI model gives a relation signal between a passage and a hypothesis." },
  { q: "Is the NLI result a measure of truth?", a: "No. It indicates how a passage relates to a hypothesis. Authority, recency, specificity, segment fit, independence and the actual excerpt still matter, and consequential evidence stays open for your review." },
  { q: "What does an experiment brief contain?", a: "A cohort, method, primary metric, baseline, guardrails, duration and decision rule. Cavil does not invent baselines, thresholds, sample sizes or decision rules, so missing fields stay visible until you define them." },
  { q: "What if a source is unavailable?", a: "Public sources can return nothing, block requests or be rate-limited. Cavil treats these as workflow states and exposes partial coverage rather than presenting a partial run as complete." },
  { q: "Who is Cavil for?", a: "Early-stage founders and product leads, especially in B2B SaaS, who need to decide whether and how to test a proposed feature or rollout." },
];

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" className="bg-[var(--white)] py-28 md:py-44">
      <Shell className="grid gap-14 md:grid-cols-12 md:gap-10">
        <div className="md:col-span-4">
          <div className="md:sticky md:top-32">
            <Label>Frequently asked questions</Label>
            <h2 className="display mt-8 text-[clamp(2.75rem,5vw,5rem)]">Questions, answered plainly.</h2>
          </div>
        </div>

        <ul className="border-b border-[var(--ink)] md:col-span-7 md:col-start-6">
          {FAQS.map((f, i) => {
            const isOpen = open === i;
            return (
              <li key={f.q} className="border-t border-[var(--ink)]">
                <h3>
                  <button
                    type="button"
                    id={`faq-q-${i}`}
                    aria-expanded={isOpen}
                    aria-controls={`faq-a-${i}`}
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="flex min-h-[72px] w-full items-center justify-between gap-6 py-5 text-left"
                  >
                    <span className="display text-[1.35rem] leading-[1.15] md:text-[1.75rem]">{f.q}</span>
                    <span aria-hidden="true" className="relative block h-4 w-4 shrink-0">
                      <span className="absolute left-0 top-1/2 h-px w-4 bg-[var(--ink)]" />
                      <motion.span
                        className="absolute left-1/2 top-0 h-4 w-px bg-[var(--blue)]"
                        animate={{ scaleY: isOpen ? 0 : 1 }}
                        transition={{ duration: 0.35, ease: EASE }}
                      />
                    </span>
                  </button>
                </h3>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={`faq-a-${i}`}
                      role="region"
                      aria-labelledby={`faq-q-${i}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.5, ease: EASE }}
                      className="overflow-hidden"
                    >
                      <p className="max-w-[40rem] pb-8 text-[1rem] leading-[1.8] text-[var(--graphite)]">{f.a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
        </ul>
      </Shell>
    </section>
  );
}
