import React, { Suspense } from "react";
import type { Metadata } from "next";
import { EvidenceWorkspace } from "@/components/evidence/EvidenceWorkspace";

export const metadata: Metadata = {
  title: "Evidence Matrix — CAVIL",
  description:
    "Inspect grouped supporting and disconfirming evidence, source quality dimensions, limitations, and record persistent founder adjudications.",
};

interface DecisionEvidencePageProps {
  params: Promise<{ id: string }>;
}

async function DecisionEvidenceLoader({ params }: DecisionEvidencePageProps) {
  const { id } = await params;
  return <EvidenceWorkspace key={id} decisionId={id} />;
}

function DecisionEvidenceFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--cavil-black)] text-[var(--cavil-white)]">
      <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-dark-muted)]">
        Loading Evidence Matrix...
      </p>
    </div>
  );
}

export default function DecisionEvidencePage({
  params,
}: DecisionEvidencePageProps) {
  return (
    <Suspense fallback={<DecisionEvidenceFallback />}>
      <DecisionEvidenceLoader params={params} />
    </Suspense>
  );
}
