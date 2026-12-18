import React from "react";
import type { Metadata } from "next";
import { InvestigationDirectory } from "@/components/workspace/InvestigationDirectory";

export const metadata: Metadata = {
  title: "Experiments — CAVIL",
  description:
    "Browse compiled experiments and decision records across saved CAVIL investigations.",
};

export default function ExperimentsDirectoryPage() {
  return <InvestigationDirectory mode="experiments" />;
}
