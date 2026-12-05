/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#0F766E",
          hover: "#115E59",
          soft: "#F0FDFA",
          muted: "#CCFBF1",
          ink: "#134E4A",
        },
        surface: {
          bg: "#F6F7F9",
          card: "#FFFFFF",
          subtle: "#F9FAFB",
          line: "#E5E7EB",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
};
