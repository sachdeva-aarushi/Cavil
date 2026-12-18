"use client";

import { Label, Rise, Shell, WordsIn } from "../shared";

const MODELS = [
  {
    name: "Qwen3 4B",
    role: "Reasoning",
    text: "Served locally through Ollama. Interprets the brief, identifies assumptions, drafts research queries, explains evidence in context and drafts the experiment.",
  },
  {
    name: "DeBERTa NLI",
    role: "Relation signal",
    text: "Runs locally. Gives a focused signal on whether a passage appears to support, contradict or sit neutral to a hypothesis. It is not a truth score.",
  },
];

export function LocalModels() {
  return (
    <section id="local-models" className="bg-[var(--sky)] py-28 md:py-44">
      <Shell>
        <Label>Open-weight AI</Label>
        <h2 className="display mt-8 max-w-[16ch] text-[clamp(2.9rem,7.2vw,7.5rem)]">
          <WordsIn text="Two open models. Both run locally." emphasis={["locally"]} />
        </h2>
        <Rise className="mt-10 max-w-[40rem] text-[1.0625rem] leading-[1.8] text-[var(--graphite)]">
          <p>
            Cavil separates open-ended reasoning from passage-level comparison. The core workflow
            does not need a paid hosted LLM API, and deterministic backend code controls workflow
            state, validation, limits and failure handling.
          </p>
        </Rise>

        <div className="mt-20 grid md:mt-28 md:grid-cols-2 md:gap-x-16">
          {MODELS.map((m, i) => (
            <Rise key={m.name} delay={i * 0.12} className="border-t border-[var(--ink)] py-8">
              <p className="text-[0.75rem] font-semibold uppercase tracking-[0.2em] text-[var(--graphite)]">{m.role}</p>
              <h3 className="display mt-3 text-[clamp(2.4rem,4.4vw,4rem)]">{m.name}</h3>
              <p className="mt-4 max-w-[28rem] text-[0.9375rem] leading-[1.75] text-[var(--graphite)]">{m.text}</p>
            </Rise>
          ))}
        </div>
      </Shell>
    </section>
  );
}
