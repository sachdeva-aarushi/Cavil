"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CavilMark } from "./CavilMark";

const NAV_LINKS = [
  { label: "The Bet", href: "#the-bet" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Evidence", href: "#evidence" },
  { label: "Guardrails", href: "#guardrails" },
] as const;

export function TopNav() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--cavil-dark-line)] bg-[var(--cavil-black)]/95 backdrop-blur-sm">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4 lg:px-10"
      >
        <Link
          href="/"
          className="text-[var(--cavil-white)] transition-opacity hover:opacity-85"
          aria-label="CAVIL home"
        >
          <CavilMark />
        </Link>

        {/* Desktop links */}
        <ul className="hidden items-center gap-8 md:flex">
          {NAV_LINKS.map((item) => (
            <li key={item.href}>
              <a
                href={item.href}
                className="text-sm font-medium text-[var(--cavil-dark-muted)] transition-colors hover:text-[var(--cavil-white)]"
              >
                {item.label}
              </a>
            </li>
          ))}
        </ul>

        {/* Desktop CTA & mobile toggle */}
        <div className="flex items-center gap-3">
          <Link
            href="/chat"
            className="hidden sm:inline-flex items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2 text-sm font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
          >
            Start Investigation
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-menu"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--cavil-radius-sm)] border border-[var(--cavil-dark-line)] text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-dark-hover)] md:hidden"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              aria-hidden="true"
            >
              {mobileOpen ? (
                <path
                  d="M4 4L14 14M14 4L4 14"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="square"
                />
              ) : (
                <path
                  d="M2.5 5H15.5M2.5 9H15.5M2.5 13H15.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="square"
                />
              )}
            </svg>
          </button>
        </div>
      </nav>

      {/* Mobile menu */}
      {mobileOpen && (
        <div
          id="mobile-nav-menu"
          className="border-t border-[var(--cavil-dark-line)] bg-[var(--cavil-surface)] px-6 py-4 md:hidden"
        >
          <ul className="flex flex-col gap-3">
            {NAV_LINKS.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="block py-1.5 text-sm font-medium text-[var(--cavil-dark-muted)] transition-colors hover:text-[var(--cavil-white)]"
                >
                  {item.label}
                </a>
              </li>
            ))}
            <li className="pt-2">
              <Link
                href="/chat"
                onClick={() => setMobileOpen(false)}
                className="inline-flex w-full items-center justify-center rounded-[var(--cavil-radius-sm)] bg-[var(--cavil-accent)] px-4 py-2.5 text-sm font-medium text-[var(--cavil-white)] transition-colors hover:bg-[var(--cavil-accent-hover)]"
              >
                Start Investigation
              </Link>
            </li>
          </ul>
        </div>
      )}
    </header>
  );
}
