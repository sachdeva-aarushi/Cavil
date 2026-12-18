"use client";

import { motion } from "framer-motion";
import { Label, Rise, Shell, WordsIn, useDraw } from "../shared";

const HYPOTHESES = [
  "Admins want recurring reports, not only one-off exports.",
  "The need is frequent enough to change weekly behaviour.",
  "Existing tools do not already cover it well enough.",
  "The target segment will adopt it without extra setup.",
];

const STREAMS = [
  { name: "First-party context", text: "Feature requests, support tickets and usage aggregates from your own company data." },
  { name: "Independent research", text: "Official product documentation and public technical and community sources." },
];

function Fan() {
  const draw = useDraw();
  const ends = [48, 144, 240, 336];
  return (
    <svg viewBox="0 0 120 384" preserveAspectRatio="none" className="hidden h-[384px] w-full md:block" aria-hidden="true">
      {ends.map((y, i) => (
        <motion.path
          key={y}
          d={`M0 192 C 60 192, 60 ${y}, 120 ${y}`}
          fill="none"
          stroke={i % 2 ? "#6C5CE7" : "#2F6BEB"}
          strokeWidth="1.4"
          vectorEffect="non-scaling-stroke"
          {...draw(0.2 + i * 0.15)}
        />
      ))}
    </svg>
  );
}

export function Approach() {
  return (
    <section id="approach" className="bg-[var(--mist)] py-28 md:py-44">
      <Shell>
        <Label>The Cavil approach</Label>
        <h2 className="display mt-8 max-w-[16ch] text-[clamp(2.9rem,7.2vw,7.5rem)]">
          <WordsIn text="Treat a feature as a set of testable assumptions." emphasis={["testable"]} />
        </h2>
        <Rise className="mt-10 max-w-[38rem] text-[1.0625rem] leading-[1.8] text-[var(--graphite)]">
          <p>
            Cavil does not answer yes or no. It breaks the proposed feature into atomic,
            falsifiable hypotheses, then investigates each one against two kinds of evidence.
          </p>
        </Rise>

        <div className="mt-20 md:mt-28">
          <p className="mb-6 text-[0.8125rem] font-medium text-[var(--graphite)]">
            Illustrative decision. Written to show the method.
          </p>
          <div className="grid items-center gap-10 md:grid-cols-[minmax(0,22rem)_7.5rem_1fr] md:gap-0">
            <Rise className="border border-[var(--ink)] bg-[var(--white)] p-8">
              <p className="text-[0.75rem] font-semibold uppercase tracking-[0.2em] text-[var(--graphite)]">
                The bet
              </p>
              <p className="display mt-4 text-[1.9rem] leading-[1.1]">
                Build scheduled reports for account admins.
              </p>
            </Rise>

            <Fan />

            <ol className="md:grid md:h-[384px] md:grid-rows-4">
              {HYPOTHESES.map((h, i) => (
                <Rise key={h} delay={0.2 + i * 0.12} className="flex items-center border-t border-[var(--border)] py-5 md:py-0">
                  <span className="display mr-5 text-[1.5rem] italic text-[var(--violet)]" aria-hidden="true">
                    H{i + 1}
                  </span>
                  <p className="max-w-[28rem] text-[1.0625rem] leading-[1.5]">{h}</p>
                </Rise>
              ))}
            </ol>
          </div>
        </div>

        <div className="mt-24 grid gap-x-16 md:grid-cols-2">
          {STREAMS.map((s, i) => (
            <Rise key={s.name} delay={i * 0.1} className="border-t border-[var(--ink)] py-8">
              <h3 className="display text-[1.9rem]">{s.name}</h3>
              <p className="mt-3 max-w-[28rem] text-[0.9375rem] leading-[1.75] text-[var(--graphite)]">{s.text}</p>
            </Rise>
          ))}
        </div>
      </Shell>
    </section>
  );
}
