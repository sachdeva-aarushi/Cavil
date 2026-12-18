"use client";

import Link from "next/link";
import type { ReactNode, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import {
  motion,
  useScroll,
  useTransform,
  type MotionValue,
} from "framer-motion";

export const EASE = [0.22, 1, 0.36, 1] as const;

type ScrollOffset = NonNullable<Parameters<typeof useScroll>[0]>["offset"];

// Resolve browser preferences after hydration so server and first client markup match.
export function useReducedMotionPreference(): boolean | null {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean | null>(null);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setPrefersReducedMotion(query.matches);
    updatePreference();

    if (query.addEventListener) {
      query.addEventListener("change", updatePreference);
      return () => query.removeEventListener("change", updatePreference);
    }

    query.addListener(updatePreference);
    return () => query.removeListener(updatePreference);
  }, []);

  return prefersReducedMotion;
}

/** 0 to 1 progress of `target` through the viewport. */
export function useElementScroll(
  target: RefObject<HTMLElement | null>,
  offset: ScrollOffset,
): MotionValue<number> {
  const { scrollYProgress } = useScroll({
    target: target as RefObject<HTMLElement>,
    offset,
  });
  return scrollYProgress;
}

/* ---------------------------- links and buttons --------------------------- */

type SmartLinkProps = {
  href: string;
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  "aria-label"?: string;
};

export function SmartLink({ href, children, ...rest }: SmartLinkProps) {
  if (href.startsWith("#") || /^https?:\/\//.test(href)) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} {...rest}>
      {children}
    </Link>
  );
}

export function Button({
  href,
  children,
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const base =
    "inline-flex min-h-[52px] items-center justify-center px-8 py-4 text-[0.875rem] font-semibold tracking-[0.01em] transition-colors duration-300";
  const styles =
    variant === "primary"
      ? "bg-[var(--blue)] text-[var(--white)] hover:bg-[var(--ink)]"
      : "border border-[var(--ink)] text-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--white)]";
  return (
    <SmartLink href={href} className={`${base} ${styles} ${className}`}>
      {children}
    </SmartLink>
  );
}

/* -------------------------------- typography ------------------------------ */

export function Label({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={`flex items-center text-[0.75rem] font-semibold uppercase tracking-[0.2em] text-[var(--graphite)] ${className}`}
    >
      <span aria-hidden="true" className="mr-4 inline-block h-px w-8 bg-[var(--blue)]" />
      {children}
    </p>
  );
}

export function Shell({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mx-auto w-full max-w-[1600px] px-6 md:px-10 ${className}`}>
      {children}
    </div>
  );
}

function stripPunctuation(w: string) {
  return w.replace(/[.,;:!?]/g, "").toLowerCase();
}

/** Words rise out of a mask. `emphasis` words render in italic blue. */
export function WordsIn({
  text,
  className = "",
  delay = 0,
  stagger = 0.05,
  immediate = false,
  emphasis = [],
}: {
  text: string;
  className?: string;
  delay?: number;
  stagger?: number;
  immediate?: boolean;
  emphasis?: string[];
}) {
  const reduced = useReducedMotionPreference();
  const words = text.split(" ");
  const em = (w: string) =>
    emphasis.includes(stripPunctuation(w)) ? "italic text-[var(--blue)]" : "";

  if (reduced !== false) {
    return (
      <span className={className}>
        {words.map((w, i) => (
          <span key={`${w}-${i}`} className={em(w)}>
            {w}
            {i < words.length - 1 ? " " : ""}
          </span>
        ))}
      </span>
    );
  }

  const trigger = immediate
    ? { animate: "show" }
    : { whileInView: "show", viewport: { once: true, amount: 0.6 } };

  return (
    <span className={className}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`}>
          <span className="inline-block overflow-hidden pb-[0.14em] align-bottom -mb-[0.14em]">
            <motion.span
              className={`inline-block ${em(word)}`}
              initial="hidden"
              variants={{
                hidden: { y: "115%" },
                show: {
                  y: "0%",
                  transition: { duration: 1, ease: EASE, delay: delay + i * stagger },
                },
              }}
              {...trigger}
            >
              {word}
            </motion.span>
          </span>
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </span>
  );
}

function ScrollWord({
  word,
  index,
  total,
  progress,
  reduced,
}: {
  word: string;
  index: number;
  total: number;
  progress: MotionValue<number>;
  reduced: boolean;
}) {
  const start = (index / total) * 0.85;
  const opacity = useTransform(progress, [start, start + 0.15], [0.18, 1]);
  return (
    <>
      <motion.span style={{ opacity: reduced ? 1 : opacity }} className="inline-block">
        {word}
      </motion.span>{" "}
    </>
  );
}

/** Headline whose words darken as the reader scrolls through it. */
export function ScrollWords({ text, className = "" }: { text: string; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const reduced = useReducedMotionPreference() !== false;
  const progress = useElementScroll(ref, ["start 0.85", "end 0.5"]);
  const words = text.split(" ");
  return (
    <h2 ref={ref} className={className}>
      {words.map((w, i) => (
        <ScrollWord
          key={`${w}-${i}`}
          word={w}
          index={i}
          total={words.length}
          progress={progress}
          reduced={reduced}
        />
      ))}
    </h2>
  );
}

/* --------------------------------- motion --------------------------------- */

export function Rise({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduced = useReducedMotionPreference();
  if (reduced !== false) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.9, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

export function DrawRule({ className = "", delay = 0 }: { className?: string; delay?: number }) {
  const reduced = useReducedMotionPreference();
  return (
    <motion.div
      aria-hidden="true"
      className={`h-px origin-left ${className}`}
      initial={{ scaleX: reduced !== false ? 1 : 0 }}
      whileInView={{ scaleX: 1 }}
      viewport={{ once: true, amount: 1 }}
      transition={{ duration: 1.1, ease: EASE, delay }}
    />
  );
}

/** Returns props that make an SVG stroke draw itself when scrolled into view. */
export function useDraw() {
  const reduced = useReducedMotionPreference();
  return (delay = 0, duration = 1.4) => ({
    initial: { pathLength: reduced !== false ? 1 : 0 },
    whileInView: { pathLength: 1 },
    viewport: { once: true, amount: 0.4 },
    transition: { duration: reduced ? 0 : duration, ease: EASE, delay },
  });
}
