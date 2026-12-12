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
        rule: "#262b29",
        rule2: "#353b38",
        paper: "#f6f5f1",
        cream: "#f4f3ef",
        bone: "#e8e6df",
        // Text on the ink sheet, measured against #0f1110: mute 11.1:1,
        // faint 6.2:1, accentlite 6.4:1. The old faint was 3.9:1 at 10px.
        mute: "#c2c7c2",
        faint: "#919893",
        accent: "#4a55ff",
        accentlite: "#9aa1ff",
        accentdim: "#3a44c4",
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
        micro: ["11px", { lineHeight: "15px", letterSpacing: "0.1em" }],
        fine: ["12px", { lineHeight: "17px", letterSpacing: "0.04em" }],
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
