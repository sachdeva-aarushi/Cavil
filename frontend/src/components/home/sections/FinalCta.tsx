"use client";

import { APP_START_HREF } from "../config";
import { Button, DrawRule, Rise, Shell, WordsIn } from "../shared";
import { StaticGrid } from "../StaticGrid";

const LINES = ["Make the assumptions visible.", "Examine the evidence.", "Test before committing."];

export function FinalCta() {
  return (
    <section id="start" className="relative isolate overflow-hidden bg-[var(--mist)] py-28 md:py-44">
      <div aria-hidden="true" className="absolute inset-0 -z-10 opacity-60">
        <StaticGrid />
      </div>
      <Shell>
        <h2 className="display max-w-[14ch] text-[clamp(3rem,9.4vw,10rem)]">
          <WordsIn text="Challenge the bet before you build." stagger={0.06} emphasis={["bet"]} />
        </h2>

        <div className="mt-16 grid gap-12 md:grid-cols-12">
          <Rise className="max-w-[30rem] text-[1.0625rem] leading-[1.8] text-[var(--graphite)] md:col-span-5">
            <p>
              Bring a product decision. Leave with tested assumptions, source-linked evidence
              and an experiment you approved.
            </p>
          </Rise>
          <Rise delay={0.1} className="flex flex-col gap-3 sm:flex-row md:col-span-6 md:col-start-7 md:justify-end">
            <Button href={APP_START_HREF}>Start a decision</Button>
            <Button href="#workflow" variant="secondary">
              See how it works
            </Button>
          </Rise>
        </div>

        <div className="mt-28 md:mt-40">
          {LINES.map((l, i) => (
            <div key={l}>
              <DrawRule className={i === 1 ? "bg-[var(--blue)]" : "bg-[var(--sky-2)]"} delay={i * 0.12} />
              <p
                className="display py-6 text-[clamp(1.75rem,4.6vw,4.75rem)] italic text-[var(--graphite)] md:py-8"
                style={{ marginLeft: `${i * 8}%` }}
              >
                {l}
              </p>
            </div>
          ))}
          <DrawRule className="bg-[var(--sky-2)]" delay={0.4} />
        </div>
      </Shell>
    </section>
  );
}
