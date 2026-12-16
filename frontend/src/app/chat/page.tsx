import React from "react";
import type { Metadata } from "next";
import { ChatShellPlaceholder } from "@/components/chat/ChatShellPlaceholder";

export const metadata: Metadata = {
  title: "Chat Shell — CAVIL",
  description:
    "Pre-commitment product decision investigation shell for CAVIL.",
};

export default function ChatPage() {
  return <ChatShellPlaceholder />;
}
