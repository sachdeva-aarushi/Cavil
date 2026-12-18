"use client";

import { APP_START_HREF } from "./config";
import { Shell, SmartLink } from "./shared";

const EXPLORE = [
  { label: "The Problem", href: "#problem" },
  { label: "Approach", href: "#approach" },
  { label: "Workflow", href: "#workflow" },
  { label: "Evidence", href: "#evidence" },
];
const MORE = [
  { label: "Human Control", href: "#human-control" },
  { label: "Local Models", href: "#local-models" },
  { label: "FAQ", href: "#faq" },
  { label: "Start a decision", href: APP_START_HREF },
];

function Column({ title, links }: { title: string; links: { label: string; href: string }[] }) {
  return (
    <nav aria-label={title}>
      <h3 className="text-[0.75rem] font-semibold uppercase tracking-[0.2em] text-[var(--graphite)]">{title}</h3>
      <ul className="mt-6 space-y-3">
        {links.map((l) => (
          <li key={l.label}>
            <SmartLink
              href={l.href}
              className="text-[0.9375rem] underline decoration-transparent decoration-2 underline-offset-[6px] transition-colors hover:decoration-[var(--blue)]"
            >
              {l.label}
            </SmartLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="overflow-hidden bg-[var(--mist)] text-[var(--ink)]">
      <Shell className="pt-20 md:pt-28">
        <div className="grid gap-14 md:grid-cols-12">
          <div className="md:col-span-5">
            <p className="display text-[1.9rem] tracking-[0.18em]">CAVIL</p>
            <p className="mt-6 max-w-[30rem] text-[0.9375rem] leading-[1.7] text-[var(--graphite)]">
              Evidence-driven product decision intelligence for early-stage startups. Cavil
              makes the reasoning inspectable. The founder stays accountable for the decision.
            </p>
          </div>
          <div className="md:col-span-3 md:col-start-7">
            <Column title="Explore" links={EXPLORE} />
          </div>
          <div className="md:col-span-3">
            <Column title="More" links={MORE} />
          </div>
        </div>
        <div className="mt-20 flex flex-col justify-between gap-3 border-t border-[var(--border)] py-6 text-[0.8125rem] text-[var(--graphite)] sm:flex-row">
          <p>Make the assumptions visible. Examine the evidence. Test before committing.</p>
        </div>
      </Shell>
      <p
        aria-hidden="true"
        className="display -mb-[0.18em] select-none text-center text-[clamp(6rem,26vw,28rem)] leading-[0.8] tracking-[0.04em] text-[var(--sky)]"
      >
        CAVIL
      </p>
    </footer>
  );
}
