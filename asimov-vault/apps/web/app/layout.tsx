import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter, Pixelify_Sans } from "next/font/google";

import "./globals.css";

// Three faces, each with one job: the pixel display face for statements, the
// mono for labels and chain data, the grotesque for prose.
const display = Pixelify_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

const sans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Asimov Vault · a treasury that pays an agent on a schedule",
  description:
    "A non-custodial Cardano treasury that pays an AI agent a rate limited allowance. The agent can spend what has vested, and cannot reach the rest.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${mono.variable} ${sans.variable}`}>
      <body className="bg-ink-950 font-sans text-paper antialiased">{children}</body>
    </html>
  );
}
