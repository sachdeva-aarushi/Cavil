import React, { Suspense } from "react";
import type { Metadata } from "next";
import { HypothesesWorkspace } from "@/components/decision/HypothesesWorkspace";

export const metadata: Metadata = {
  title: "Hypotheses & Research — CAVIL",
  description:
    "Decompose confirmed decisions into falsifiable hypotheses and run bounded supporting and disconfirming research.",
};

interface HypothesesPageProps {
  params: Promise<{ id: string }>;
}

async function HypothesesLoader({ params }: HypothesesPageProps) {
  const { id } = await params;
  return <HypothesesWorkspace key={id} decisionId={id} />;
}

function HypothesesFallback() {
  return (
    <div className="cavil-workspace flex min-h-screen items-center justify-center bg-[var(--ws-bg)] text-[var(--ws-ink)]">
      <p className="ws-label">Loading Hypotheses &amp; Research...</p>
    </div>
  );
}

export default function HypothesesPage({ params }: HypothesesPageProps) {
  return (
    <Suspense fallback={<HypothesesFallback />}>
      <HypothesesLoader params={params} />
    </Suspense>
  );
}
