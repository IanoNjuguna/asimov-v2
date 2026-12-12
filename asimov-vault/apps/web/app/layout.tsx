import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Asimov Vault · treasury console",
  description:
    "A non-custodial Cardano treasury that pays an AI agent a rate limited allowance, and cannot be drained by it.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-ink-950 font-sans text-paper antialiased">{children}</body>
    </html>
  );
}
