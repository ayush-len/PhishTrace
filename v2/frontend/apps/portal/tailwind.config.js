/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}", "../../packages/shared/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ['"Inter Variable"', "Inter", "system-ui", "sans-serif"] },
      colors: {
        brand: { 50: "#eef3ff", 100: "#dbe6ff", 200: "#bcd0ff", 500: "#3b64e0", 600: "#2a4fc4", 700: "#223fa0", 800: "#1e3482", 900: "#1b2c66" },
        paper: "#f6f5f1",
      },
      boxShadow: { card: "0 1px 2px rgba(16,24,40,.04), 0 8px 24px -12px rgba(16,24,40,.12)" },
      keyframes: { rise: { "0%": { opacity: 0, transform: "translateY(6px)" }, "100%": { opacity: 1, transform: "none" } } },
      animation: { rise: "rise .35s ease-out both" },
    },
  },
  plugins: [],
};
