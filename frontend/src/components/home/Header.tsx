"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useMotionValueEvent, useScroll } from "framer-motion";
import { APP_START_HREF, NAV_LINKS } from "./config";
import { SmartLink } from "./shared";

export function Header() {
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useMotionValueEvent(scrollY, "change", (v) => setScrolled(v > 24));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 h-[72px] border-b transition-colors duration-500 ${
        scrolled || open
          ? "border-[var(--border)] bg-[var(--white)]"
          : "border-transparent bg-transparent"
      }`}
    >
      <a
        href="#main"
        className="absolute left-4 top-[-80px] bg-[var(--blue)] px-4 py-2 text-sm font-semibold text-[var(--white)] focus:top-3"
      >
        Skip to content
      </a>
      <div className="mx-auto grid h-full max-w-[1600px] grid-cols-[1fr_auto] items-center px-6 md:px-10 xl:grid-cols-[1fr_auto_1fr]">
        <a
          href="#top"
          aria-label="Cavil, back to top"
          className="display inline-flex items-center gap-2.5 text-[1.6rem] tracking-[0.18em]"
        >
          <Image
            src="/image.png"
            alt=""
            width={34}
            height={28}
            className="shrink-0 object-contain"
          />
          CAVIL
        </a>

        <nav aria-label="Primary" className="hidden xl:block">
          <ul className="flex items-center gap-8">
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  className="text-[0.875rem] font-medium text-[var(--graphite)] underline decoration-transparent decoration-2 underline-offset-[10px] transition-colors duration-300 hover:text-[var(--ink)] hover:decoration-[var(--blue)]"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center justify-end gap-3">
          <SmartLink
            href={APP_START_HREF}
            className="hidden min-h-[44px] items-center bg-[var(--ink)] px-6 text-[0.8125rem] font-semibold text-[var(--white)] transition-colors duration-300 hover:bg-[var(--blue)] sm:inline-flex"
          >
            Start a decision
          </SmartLink>
          <button
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center xl:hidden"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="relative block h-3 w-6" aria-hidden="true">
              <span className={`absolute left-0 h-px w-6 bg-current transition-all duration-300 ${open ? "top-1.5 rotate-45" : "top-0"}`} />
              <span className={`absolute left-0 h-px w-6 bg-current transition-all duration-300 ${open ? "top-1.5 -rotate-45" : "top-3"}`} />
            </span>
          </button>
        </div>
      </div>

      {open && (
        <div
          id="mobile-nav"
          className="absolute inset-x-0 top-full h-[calc(100svh-72px)] overflow-y-auto border-t border-[var(--border)] bg-[var(--white)] px-6 py-10 xl:hidden"
        >
          <nav aria-label="Mobile">
            <ul>
              {NAV_LINKS.map((l) => (
                <li key={l.href} className="border-b border-[var(--border)]">
                  <a href={l.href} onClick={() => setOpen(false)} className="display block py-5 text-[2rem]">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <SmartLink
            href={APP_START_HREF}
            onClick={() => setOpen(false)}
            className="mt-10 inline-flex min-h-[52px] w-full items-center justify-center bg-[var(--blue)] px-6 text-[0.875rem] font-semibold text-[var(--white)]"
          >
            Start a decision
          </SmartLink>
        </div>
      )}
    </header>
  );
}
