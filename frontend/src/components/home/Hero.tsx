"use client";

import { motion, useScroll, useTransform } from "framer-motion";
import { APP_START_HREF } from "./config";
import { Button, EASE, Shell, WordsIn } from "./shared";
import { HeroBackdrop } from "./HeroBackdrop";

const TAGS = ["Open-weight AI", "Adversarial research", "Human-approved experiments"];

export function Hero() {
  const { scrollY } = useScroll();
  const progress = useTransform(scrollY, [0, 900], [0, 1]);
  const textY = useTransform(progress, [0, 1], [0, -120]);
  const textOpacity = useTransform(progress, [0, 0.8], [1, 0]);

  return (
    <section
      id="top"
      className="relative isolate h-[100svh] min-h-[680px] overflow-hidden bg-[var(--white)] text-[var(--ink)]"
    >
      <HeroBackdrop progress={progress} />

      <motion.div style={{ y: textY, opacity: textOpacity }} className="relative z-10 h-full">
        <Shell className="flex h-full flex-col justify-between pb-10 pt-32 md:pb-14">
          <h1 className="display max-w-[12ch] text-[clamp(3.6rem,11.4vw,12rem)]">
            <WordsIn
              text="Challenge the bet before you build."
              immediate
              delay={0.25}
              stagger={0.09}
              emphasis={["bet"]}
            />
          </h1>

          <div>
            <div className="grid items-end gap-10 md:grid-cols-12">
              <motion.p
                className="max-w-[34rem] text-[1.0625rem] leading-[1.75] text-[var(--graphite)] md:col-span-6"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 1, ease: EASE, delay: 1.2 }}
              >
                Cavil is evidence-driven product decision intelligence for early-stage
                startups. It tests the assumptions behind a proposed feature, looks for
                evidence against it as well as for it, and turns the biggest open question
                into an experiment you approve.
              </motion.p>
              <motion.div
                className="flex flex-col gap-3 sm:flex-row md:col-span-5 md:col-start-8 md:justify-end"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 1, ease: EASE, delay: 1.4 }}
              >
                <Button href={APP_START_HREF}>Start a decision</Button>
                <Button href="#workflow" variant="secondary">
                  See how it works
                </Button>
              </motion.div>
            </div>

            <motion.ul
              className="mt-10 flex flex-wrap gap-x-10 gap-y-2 border-t border-[var(--border)] pt-5 text-[0.8125rem] font-medium text-[var(--graphite)]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 1, delay: 1.7 }}
            >
              {TAGS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </motion.ul>
          </div>
        </Shell>
      </motion.div>
    </section>
  );
}
