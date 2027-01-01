/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}", "../../packages/shared/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', "Inter", "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      colors: { ink: { 950: "#070b14", 900: "#0b111d", 850: "#0f1727", 800: "#141d30", 700: "#1d2940", 600: "#2a3a57" } },
      keyframes: {
        slideIn: { "0%": { opacity: 0, transform: "translateY(-6px)" }, "100%": { opacity: 1, transform: "none" } },
        flash: { "0%": { backgroundColor: "rgba(244,63,94,.28)" }, "100%": { backgroundColor: "transparent" } },
        drawer: { "0%": { transform: "translateX(24px)", opacity: 0 }, "100%": { transform: "none", opacity: 1 } },
      },
      animation: { slideIn: "slideIn .25s ease-out both", flash: "flash 1.6s ease-out", drawer: ".22s ease-out drawer both" },
    },
  },
  plugins: [],
};
