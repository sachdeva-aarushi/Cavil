import React, { Suspense } from "react";
import type { Metadata } from "next";
import { DecisionChatWorkspace } from "@/components/chat/DecisionChatWorkspace";

export const metadata: Metadata = {
  title: "Decision Workspace — CAVIL",
  description:
    "Pre-commitment product decision intake and brief confirmation workspace for CAVIL.",
};

interface ChatPageProps {
  searchParams: Promise<{ id?: string }>;
}

async function ChatWorkspaceLoader({ searchParams }: ChatPageProps) {
  const resolved = await searchParams;
  const decisionId =
    typeof resolved.id === "string" && resolved.id.trim()
      ? resolved.id.trim()
      : null;

  return (
    <DecisionChatWorkspace
      key={decisionId ?? "new-investigation"}
      initialDecisionId={decisionId}
    />
  );
}

function ChatWorkspaceFallback() {
  return (
    <div className="cavil-workspace flex min-h-screen items-center justify-center bg-[var(--ws-bg)] text-[var(--ws-ink)]">
      <p className="ws-label">Initializing CAVIL Workspace...</p>
    </div>
  );
}

export default function ChatPage({ searchParams }: ChatPageProps) {
  return (
    <Suspense fallback={<ChatWorkspaceFallback />}>
      <ChatWorkspaceLoader searchParams={searchParams} />
    </Suspense>
  );
}
