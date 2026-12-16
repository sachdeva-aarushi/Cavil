import React, { Suspense } from "react";
import type { Metadata } from "next";
import { ExperimentWorkspace } from "@/components/experiment/ExperimentWorkspace";

export const metadata: Metadata = {
  title: "Experiment Brief — CAVIL",
  description:
    "Review, edit, and explicitly approve a persistent measurable experiment draft.",
};

interface DecisionExperimentPageProps {
  params: Promise<{ id: string }>;
}

async function DecisionExperimentLoader({
  params,
}: DecisionExperimentPageProps) {
  const { id } = await params;
  return <ExperimentWorkspace key={id} decisionId={id} />;
}

function DecisionExperimentFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--cavil-black)] text-[var(--cavil-white)]">
      <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-dark-muted)]">
        Loading Experiment Brief...
      </p>
    </div>
  );
}

export default function DecisionExperimentPage({
  params,
}: DecisionExperimentPageProps) {
  return (
    <Suspense fallback={<DecisionExperimentFallback />}>
      <DecisionExperimentLoader params={params} />
    </Suspense>
  );
}
