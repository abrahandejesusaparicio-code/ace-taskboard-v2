import type { Config } from "tailwindcss";

// Soft Academic. Every color is a CSS variable (app/globals.css), so both themes share
// the same class names. Tailwind's own palette is left out on purpose: nothing can drift
// back to a color that isn't in the design.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
const pair = (name: string) => ({ DEFAULT: token(name), ink: token(`${name}-ink`) });

const config: Config = {
  // On a phone nothing stays "under the pointer" after a touch.
  future: { hoverOnlyWhenSupported: true },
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
        rise: { from: { opacity: "0", transform: "translateY(10px)" } },
        slide: { from: { opacity: "0", transform: "translateX(48px)" } },
        // The width a new screen comes from: forward from the right, back from the left.
        ahead: { from: { opacity: "0", transform: "translateX(30px)" } },
        back: { from: { opacity: "0", transform: "translateX(-30px)" } },
        up: { from: { transform: "translateY(100%)" } },
        grow: { from: { opacity: "0", transform: "scale(0.94)" } },
        fade: { from: { opacity: "0" } },
        pop: { "0%": { transform: "scale(0.6)" }, "55%": { transform: "scale(1.18)" }, "100%": { transform: "none" } },
        turn: { from: { opacity: "0", transform: "rotate(-90deg) scale(0.4)" } },
        // Charts draw themselves once, from the left.
        fill: { from: { clipPath: "inset(0 100% 0 0 round 6px)" }, to: { clipPath: "inset(0 0 0 0 round 6px)" } },
        draw: { from: { strokeDasharray: "0 100" } },
        ring: { "0%, 100%": { transform: "none" }, "20%": { transform: "rotate(14deg)" }, "45%": { transform: "rotate(-11deg)" }, "70%": { transform: "rotate(6deg)" } },
        unfold: { from: { opacity: "0", gridTemplateRows: "0fr" } },
      },
      animation: {
        rise: "rise 260ms cubic-bezier(0.22,0.8,0.3,1)",
        slide: "slide 300ms cubic-bezier(0.22,0.8,0.3,1)",
        ahead: "ahead 320ms cubic-bezier(0.22,0.8,0.3,1)",
        back: "back 320ms cubic-bezier(0.22,0.8,0.3,1)",
        up: "up 380ms cubic-bezier(0.22,0.8,0.3,1)",
        grow: "grow 260ms cubic-bezier(0.3,1.4,0.5,1)",
        fade: "fade 160ms ease-out",
        pop: "pop 340ms cubic-bezier(0.22,0.8,0.3,1)",
        turn: "turn 420ms cubic-bezier(0.3,1.5,0.5,1)",
        fill: "fill 800ms cubic-bezier(0.22,0.8,0.3,1) 120ms backwards",
        draw: "draw 800ms cubic-bezier(0.22,0.8,0.3,1) 120ms backwards",
        ring: "ring 700ms ease-in-out",
        unfold: "unfold 420ms cubic-bezier(0.22,0.8,0.3,1)",
      },
    },
  },
  plugins: [],
};

export default config;
