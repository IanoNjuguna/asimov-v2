import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#080909",
          900: "#0b0c0c",
          850: "#0e1010",
          800: "#121414",
          700: "#191c1c",
          600: "#232727",
          500: "#2f3434",
        },
        rule: "#1e2222",
        rule2: "#2a2f2f",
        paper: "#e8eae7",
        mute: "#8a918e",
        faint: "#5d6360",
        accent: "#5ee0c0",
        accentdim: "#2c6f60",
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Inter",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "JetBrains Mono",
          "Menlo",
          "Consolas",
          "monospace",
        ],
      },
      fontSize: {
        micro: ["10px", { lineHeight: "14px", letterSpacing: "0.14em" }],
        fine: ["11px", { lineHeight: "16px", letterSpacing: "0.06em" }],
      },
      maxWidth: {
        shell: "1560px",
      },
    },
  },
  plugins: [],
};

export default config;
