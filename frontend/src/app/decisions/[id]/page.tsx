import React, { Suspense } from "react";
import type { Metadata } from "next";
import { DecisionBriefWorkspace } from "@/components/brief/DecisionBriefWorkspace";

export const metadata: Metadata = {
  title: "Decision Brief — CAVIL",
  description:
    "Review, clarify, edit, and confirm a CAVIL Decision Brief before hypothesis decomposition.",
};

interface DecisionPageProps {
  params: Promise<{ id: string }>;
}

async function DecisionWorkspaceLoader({ params }: DecisionPageProps) {
  const { id } = await params;
  return <DecisionBriefWorkspace key={id} decisionId={id} />;
}

function DecisionWorkspaceFallback() {
  return (
    <div className="cavil-workspace flex min-h-screen items-center justify-center bg-[var(--ws-bg)] text-[var(--ws-ink)]">
      <p className="ws-label">Loading Decision Brief...</p>
    </div>
  );
}

export default function DecisionPage({ params }: DecisionPageProps) {
  return (
    <Suspense fallback={<DecisionWorkspaceFallback />}>
      <DecisionWorkspaceLoader params={params} />
    </Suspense>
  );
}
