"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { EASE, Label, Rise, Shell, WordsIn } from "../shared";

const RELATIONS = [
  { key: "supports", meaning: "The passage is relevant and consistent with the hypothesis.", passage: "Several admin customers ask for a scheduled report they can send to leadership each Monday." },
  { key: "contradicts", meaning: "The passage directly challenges a material part of the hypothesis.", passage: "Our admins export data by hand when they need it and have never asked for a recurring schedule." },
  { key: "qualifies", meaning: "The passage narrows or conditions the hypothesis.", passage: "Scheduled reporting matters mainly to teams that already review usage on a regular cadence." },
  { key: "neutral", meaning: "The passage is related but does not establish the hypothesis either way.", passage: "A competitor's documentation describes a scheduled reporting module." },
  { key: "unverified", meaning: "The source or passage could not be checked reliably.", passage: "A forum post makes a claim about report usage, but the original source cannot be located." },
];

const DIMENSIONS = [
  { key: "Authority", text: "Who produced the source, and what can they actually substantiate?" },
  { key: "Recency", text: "When was the information published or captured?" },
  { key: "Specificity", text: "How directly does it address this hypothesis?" },
  { key: "Segment fit", text: "Does it apply to your target customer or operating context?" },
  { key: "Independence", text: "Is it genuinely separate from the other evidence?" },
  { key: "Behavioural proximity", text: "Does it record observed behaviour, or only stated opinion?" },
];

export function Evidence() {
  const [rel, setRel] = useState(0);
  const [dim, setDim] = useState(0);
  const r = RELATIONS[rel];

  return (
    <section id="evidence" className="bg-[var(--white)] py-28 md:py-44">
      <Shell>
        <Label>Evidence methodology</Label>
        <h2 className="display mt-8 max-w-[16ch] text-[clamp(2.9rem,7.2vw,7.5rem)]">
          <WordsIn text="Relevant is not the same as proven." emphasis={["proven"]} />
        </h2>
        <Rise className="mt-10 max-w-[40rem] text-[1.0625rem] leading-[1.8] text-[var(--graphite)]">
          <p>
            Cavil separates how a passage relates to a hypothesis from how reliable its source
            is, and keeps the two visible. Try the five relationship labels below.
          </p>
        </Rise>

        <div className="mt-20 grid gap-10 md:mt-28 md:grid-cols-12 md:gap-12">
          <div className="md:col-span-4">
            <p className="mb-4 text-[0.8125rem] font-medium text-[var(--graphite)]">
              Illustrative hypothesis: &ldquo;Admins want recurring reports.&rdquo;
            </p>
            <div role="tablist" aria-label="Relationship labels" className="border-t border-[var(--ink)]">
              {RELATIONS.map((x, i) => (
                <button
                  key={x.key}
                  role="tab"
                  type="button"
                  aria-selected={rel === i}
                  aria-controls="relation-panel"
                  id={`relation-tab-${i}`}
                  onClick={() => setRel(i)}
                  className={`flex w-full items-center justify-between border-b border-[var(--border)] py-4 text-left transition-colors ${
                    rel === i ? "text-[var(--blue)]" : "text-[var(--ink)] hover:text-[var(--blue)]"
                  }`}
                >
                  <span className="display text-[1.75rem] italic">{x.key}</span>
                  <span aria-hidden="true" className={`h-2 w-2 ${rel === i ? "bg-[var(--blue)]" : "bg-transparent"}`} />
                </button>
              ))}
            </div>
          </div>

          <div
            id="relation-panel"
            role="tabpanel"
            aria-labelledby={`relation-tab-${rel}`}
            className="min-h-[300px] bg-[var(--mist)] p-8 md:col-span-8 md:p-12"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={r.key}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.4, ease: EASE }}
              >
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.2em] text-[var(--graphite)]">Passage</p>
                <p className="display mt-4 max-w-[30ch] text-[clamp(1.6rem,3vw,2.6rem)] leading-[1.15]">
                  &ldquo;{r.passage}&rdquo;
                </p>
                <p className="mt-8 text-[0.75rem] font-semibold uppercase tracking-[0.2em] text-[var(--graphite)]">
                  Relationship to hypothesis
                </p>
                <p className="mt-2 text-[1.0625rem]">
                  <span className="font-semibold text-[var(--violet)]">{r.key}.</span> {r.meaning}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        <div className="mt-24 md:mt-32">
          <h3 className="display text-[clamp(1.9rem,3.4vw,3rem)]">Six dimensions, kept separate.</h3>
          <p className="mt-3 max-w-[36rem] text-[0.9375rem] leading-[1.75] text-[var(--graphite)]">
            Cavil does not collapse evidence into one opaque score. The language model
            comparison is a relation signal, not a verdict on whether a source is true.
          </p>
          <div className="mt-10 grid gap-10 md:grid-cols-12">
            <div role="tablist" aria-label="Evidence dimensions" className="flex flex-wrap gap-2 md:col-span-7">
              {DIMENSIONS.map((d, i) => (
                <button
                  key={d.key}
                  role="tab"
                  type="button"
                  aria-selected={dim === i}
                  aria-controls="dimension-panel"
                  onClick={() => setDim(i)}
                  className={`min-h-[44px] border px-5 text-[0.875rem] font-semibold transition-colors ${
                    dim === i
                      ? "border-[var(--blue)] bg-[var(--blue)] text-[var(--white)]"
                      : "border-[var(--border)] text-[var(--ink)] hover:border-[var(--blue)]"
                  }`}
                >
                  {d.key}
                </button>
              ))}
            </div>
            <p id="dimension-panel" role="tabpanel" aria-live="polite" className="display text-[1.75rem] leading-[1.2] md:col-span-5">
              {DIMENSIONS[dim].text}
            </p>
          </div>
        </div>
      </Shell>
    </section>
  );
}
