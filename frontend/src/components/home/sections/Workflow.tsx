"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useInView } from "framer-motion";
import { EASE, Label, Shell } from "../shared";

const STEPS = [
  { name: "Decision intake", text: "Structure the proposed feature, target segment, intended outcome and constraints into an editable brief.", human: "You confirm the brief before research begins." },
  { name: "Hypothesis decomposition", text: "Create a small set of falsifiable assumptions, each with its evidence requirements and disconfirming conditions.", human: "" },
  { name: "Research planning", text: "Write separate support and disconfirmation queries for every hypothesis.", human: "" },
  { name: "Evidence retrieval", text: "Read your company CSVs and selected public sources within bounded limits, keeping sources, excerpts and timestamps.", human: "" },
  { name: "Evidence assessment", text: "Deduplicate passages and suggest how each relates to its hypothesis, with limitations.", human: "" },
  { name: "Human adjudication", text: "Accept, reject, edit or mark evidence unresolved. Your decision is stored apart from the model suggestion.", human: "You adjudicate the evidence." },
  { name: "Experiment compilation", text: "Draft the smallest useful test around the most consequential unresolved assumption.", human: "" },
  { name: "Approval and export", text: "Validate completeness and prepare the reviewed decision record.", human: "You approve the experiment." },
];

function Step({ index, active, onActive }: { index: number; active: boolean; onActive: (i: number) => void }) {
  const ref = useRef<HTMLLIElement>(null);
  const inView = useInView(ref, { margin: "-45% 0px -45% 0px" });
  useEffect(() => {
    if (inView) onActive(index);
  }, [inView, index, onActive]);
  const s = STEPS[index];
  return (
    <li ref={ref} className="flex min-h-[60vh] items-center md:min-h-[80vh]">
      <div className={`transition-opacity duration-700 ${active ? "opacity-100" : "opacity-25"}`}>
        <p className="text-[0.8125rem] font-semibold text-[var(--blue)]">Stage {index + 1}</p>
        <h3 className="display mt-3 text-[clamp(2.2rem,4.6vw,4.5rem)]">{s.name}</h3>
        <p className="mt-5 max-w-[30rem] text-[1.0625rem] leading-[1.75] text-[var(--graphite)]">{s.text}</p>
        {s.human && (
          <p className="mt-6 inline-block border-l-2 border-[var(--violet)] bg-[var(--white)] py-2 pl-4 pr-5 text-[0.9375rem] font-semibold">
            {s.human}
          </p>
        )}
      </div>
    </li>
  );
}

export function Workflow() {
  const [active, setActive] = useState(0);
  const current = STEPS[active];

  return (
    <section id="workflow" className="bg-[var(--sky)]">
      <Shell className="md:grid md:grid-cols-12 md:gap-10">
        <div className="py-24 md:sticky md:top-0 md:col-span-5 md:flex md:h-screen md:flex-col md:justify-center md:self-start md:py-0">
          <Label>End-to-end workflow</Label>
          <h2 className="display mt-8 max-w-[12ch] text-[clamp(2.75rem,5.4vw,5.5rem)]">
            Investigation by the agent. <span className="italic text-[var(--blue)]">Decisions by you.</span>
          </h2>
          <div className="mt-12 hidden md:block" aria-hidden="true">
            <div className="h-px w-full bg-[var(--sky-2)]">
              <motion.div
                className="h-px origin-left bg-[var(--blue)]"
                animate={{ scaleX: (active + 1) / STEPS.length }}
                transition={{ duration: 0.8, ease: EASE }}
              />
            </div>
            <div className="relative mt-5 h-[3.25rem] overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.p
                  key={current.name}
                  className="display absolute inset-0 text-[2rem] italic text-[var(--graphite)]"
                  initial={{ y: "100%" }}
                  animate={{ y: "0%" }}
                  exit={{ y: "-100%" }}
                  transition={{ duration: 0.5, ease: EASE }}
                >
                  {current.name}
                </motion.p>
              </AnimatePresence>
            </div>
          </div>
        </div>

        <ol className="pb-24 md:col-span-6 md:col-start-7 md:pb-[10vh]" aria-label="Cavil workflow">
          {STEPS.map((_, i) => (
            <Step key={i} index={i} active={active === i} onActive={setActive} />
          ))}
        </ol>
      </Shell>
    </section>
  );
}
