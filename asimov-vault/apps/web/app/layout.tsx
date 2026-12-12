import type { Metadata } from "next";
import localFont from "next/font/local";

import "./globals.css";

// Two faces, each with one job. Poppins is the UI: geometric, warm at large
// sizes, and it keeps its shape at 12px, which the old stack did not. JetBrains
// Mono carries keys, hashes and amounts, and its round wide forms sit next to
// Poppins without fighting it.
//
// Served from public/fonts rather than fetched at build time: a build that needs
// Google to answer is a build that fails on a flaky connection, which is exactly
// when someone is trying to ship.
const sans = localFont({
  src: [
    { path: "../public/fonts/poppins-400.woff2", weight: "400", style: "normal" },
    { path: "../public/fonts/poppins-500.woff2", weight: "500", style: "normal" },
    { path: "../public/fonts/poppins-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-sans",
  display: "swap",
});

// The landing page's statement face. Not used by the console.
const display = localFont({
  src: [
    { path: "../public/fonts/pixelify-400.woff2", weight: "400", style: "normal" },
    { path: "../public/fonts/pixelify-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-display",
  display: "swap",
});

const mono = localFont({
  src: [
    { path: "../public/fonts/jetbrains-mono-400.woff2", weight: "400", style: "normal" },
    { path: "../public/fonts/jetbrains-mono-500.woff2", weight: "500", style: "normal" },
    { path: "../public/fonts/jetbrains-mono-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Asimov Vault · a treasury that pays an agent on a schedule",
  description:
    "A non-custodial Cardano treasury that pays an AI agent a rate limited allowance. The agent can spend what has vested, and cannot reach the rest.",
};

export const viewport = {
  themeColor: "#0f1110",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${mono.variable} ${sans.variable}`}>
      <body className="bg-ink-950 font-sans text-paper antialiased">{children}</body>
    </html>
  );
}
