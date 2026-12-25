import type { Config } from "tailwindcss";

// Soft Academic. Every color is a CSS variable (app/globals.css), so both themes share
// the same class names. Tailwind's own palette is left out on purpose: nothing can drift
// back to a color that isn't in the design.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
const pair = (name: string) => ({ DEFAULT: token(name), ink: token(`${name}-ink`) });

const config: Config = {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}", "./private/**/*.tsx"],
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      canvas: token("canvas"),
      surface: token("surface"),
      sunken: token("sunken"),
      ink: token("ink"),
      soft: token("soft"),
      muted: token("muted"),
      line: token("line"),
      sage: pair("sage"),
      blue: pair("blue"),
      lavender: pair("lavender"),
      peach: pair("peach"),
      terracotta: pair("terracotta"),
      earned: token("earned"),
      awaiting: token("awaiting"),
      sim: token("sim"),
    },
    extend: {
      fontFamily: { sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"] },
      borderRadius: { card: "22px", ctl: "12px" },
      boxShadow: {
        card: "0 1px 2px rgb(var(--shadow) / 0.04), 0 10px 30px -18px rgb(var(--shadow) / 0.18)",
        lift: "0 2px 6px rgb(var(--shadow) / 0.06), 0 22px 48px -20px rgb(var(--shadow) / 0.32)",
      },
      transitionTimingFunction: { calm: "cubic-bezier(0.22, 0.8, 0.3, 1)" },
      keyframes: {
        rise: { from: { opacity: "0", transform: "translateY(8px)" } },
        slide: { from: { opacity: "0", transform: "translateX(24px)" } },
        fade: { from: { opacity: "0" } },
        unfold: { from: { opacity: "0", gridTemplateRows: "0fr" } },
      },
      animation: { rise: "rise 220ms cubic-bezier(0.22,0.8,0.3,1)", slide: "slide 240ms cubic-bezier(0.22,0.8,0.3,1)", fade: "fade 160ms ease-out", unfold: "unfold 420ms cubic-bezier(0.22,0.8,0.3,1)" },
    },
  },
  plugins: [],
};

export default config;
