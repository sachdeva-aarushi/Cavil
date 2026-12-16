import React, { Suspense } from "react";
import type { Metadata } from "next";
import { EvidenceIngestionWorkspace } from "@/components/sources/EvidenceIngestionWorkspace";

export const metadata: Metadata = {
  title: "Evidence Intake — CAVIL",
  description:
    "Ingest internal CSV datasets and bounded public source URLs for a confirmed CAVIL Decision Brief.",
};

interface DecisionSourcesPageProps {
  params: Promise<{ id: string }>;
}

async function DecisionSourcesLoader({ params }: DecisionSourcesPageProps) {
  const { id } = await params;
  return <EvidenceIngestionWorkspace key={id} decisionId={id} />;
}

function DecisionSourcesFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--cavil-black)] text-[var(--cavil-white)]">
      <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-dark-muted)]">
        Loading Evidence Intake...
      </p>
    </div>
  );
}

export default function DecisionSourcesPage({
  params,
}: DecisionSourcesPageProps) {
  return (
    <Suspense fallback={<DecisionSourcesFallback />}>
      <DecisionSourcesLoader params={params} />
    </Suspense>
  );
}
