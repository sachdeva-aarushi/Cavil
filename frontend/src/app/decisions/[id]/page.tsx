import React, { Suspense } from "react";
import type { Metadata } from "next";
import { DecisionChatWorkspace } from "@/components/chat/DecisionChatWorkspace";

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
  return <DecisionChatWorkspace key={id} initialDecisionId={id} />;
}

function DecisionWorkspaceFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--cavil-black)] text-[var(--cavil-white)]">
      <p className="font-mono text-xs uppercase tracking-widest text-[var(--cavil-dark-muted)]">
        Loading Decision Brief...
      </p>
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
