import React from "react";
import type { Metadata } from "next";
import { InvestigationDirectory } from "@/components/workspace/InvestigationDirectory";

export const metadata: Metadata = {
  title: "Evidence Library — CAVIL",
  description:
    "Browse Evidence Matrices across saved CAVIL decision investigations.",
};

export default function EvidenceDirectoryPage() {
  return <InvestigationDirectory mode="evidence" />;
}
