import React from "react";
import type { Metadata } from "next";
import { InvestigationDirectory } from "@/components/workspace/InvestigationDirectory";

export const metadata: Metadata = {
  title: "Investigations — CAVIL",
  description: "Browse saved CAVIL decision investigations and briefs.",
};

export default function InvestigationsPage() {
  return <InvestigationDirectory mode="investigations" />;
}
