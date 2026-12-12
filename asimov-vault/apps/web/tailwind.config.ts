import type { Config } from "tailwindcss";

/**
 * Tokens sampled from the reference the owner pointed at: an ultramarine field,
 * a cream sheet, a near-black sheet. The console already used the ink scale, so
 * both surfaces now draw from one set and read as a single product.
 *
 *   brand.*   the ultramarine field, for the landing page and for accents
 *   ink.*     the near-black sheet family, used by the console
 *   paper     the cream sheet
 *   accent    legible on ink; `brand` is a field, not text on dark
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#0f1110",
          900: "#151716",
          850: "#191b1a",
          800: "#1d1f1e",
          700: "#242726",
          600: "#2e3231",
          500: "#3a3f3d",
        },
        rule: "#232725",
        rule2: "#313633",
        paper: "#f4f3ef",
        cream: "#f4f3ef",
        bone: "#e8e6df",
        mute: "#9a9f9b",
        faint: "#6a706c",
        accent: "#4a55ff",
        accentdim: "#2b34a8",
        brand: "#1621b9",
        branddeep: "#121cb1",
        brandbright: "#2532e0",
      },
      fontFamily: {
        display: ["var(--font-display)", "ui-monospace", "monospace"],
        sans: ["var(--font-sans)", "Inter", "Helvetica Neue", "Arial", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      fontSize: {
        micro: ["10px", { lineHeight: "14px", letterSpacing: "0.14em" }],
        fine: ["11px", { lineHeight: "16px", letterSpacing: "0.06em" }],
      },
      letterSpacing: {
        stamp: "0.18em",
      },
      maxWidth: {
        shell: "1560px",
        sheet: "1180px",
      },
    },
  },
  plugins: [],
};

export default config;
