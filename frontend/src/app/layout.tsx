import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CAVIL — Challenge the bet before you build.",
  description:
    "Autonomous pre-commitment product decision intelligence. Combine internal company evidence with adversarial external research, claim-level verification, and human-approved experiments.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[var(--cavil-black)] text-[var(--cavil-white)] selection:bg-[var(--cavil-accent)] selection:text-[var(--cavil-white)]">
        {children}
      </body>
    </html>
  );
}
