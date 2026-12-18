/**
 * Homepage configuration.
 *
 * APP_START_HREF is where every "Start a decision" button goes. It must point at
 * the existing Cavil workspace entry (where a founder enters a product decision).
 * Set the real route here, or define NEXT_PUBLIC_APP_START_HREF in .env.local.
 */
export const APP_START_HREF: string =
  process.env.NEXT_PUBLIC_APP_START_HREF?.trim() || "/chat";

export const NAV_LINKS = [
  { label: "The Problem", href: "#problem" },
  { label: "Approach", href: "#approach" },
  { label: "Workflow", href: "#workflow" },
  { label: "Evidence", href: "#evidence" },
  { label: "Human Control", href: "#human-control" },
  { label: "FAQ", href: "#faq" },
] as const;
