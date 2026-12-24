// What the page does before anything is painted: theme, language and the start of the entry animation.
// app/layout.tsx sends this function to the page as text, so it can't use anything from outside itself.

export function first() {
  const page = document.documentElement;
  try {
    const saved = window.AceDisk || localStorage;
    let theme = saved.getItem("ace-theme");
    if (theme !== "light" && theme !== "dark") theme = theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    page.dataset.theme = theme;
    page.lang = JSON.parse(saved.getItem("pulse.v1.prefs") || "{}").lang || (navigator.language.indexOf("es") === 0 ? "es" : "en");
  } catch (e) {
    page.dataset.theme = page.dataset.theme || "light";
  }

  // The logo rolls in (components/LaunchAnimation.tsx) when the app is opened, not when it reloads its own page.
  try {
    if (location.pathname !== "/" || sessionStorage.getItem("ace-launched") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    sessionStorage.setItem("ace-launched", "1");
    // On a phone, a disk of 76 pixels that rolls for 700 ms. A wide window is a longer road, where that
    // would only be a blur: the disk is bigger and takes a little more. It turns as much as it travels.
    const width = innerWidth || screen.width;
    const size = Math.round(Math.min(112, Math.max(76, width * 0.075)));
    const travel = width / 2 + size / 2 + 2;
    page.style.setProperty("--launch-size", size + "px");
    page.style.setProperty("--launch-travel", -travel + "px");
    page.style.setProperty("--launch-turn", -travel / (size / 2) + "rad");
    page.style.setProperty("--launch-roll", Math.round(Math.min(1000, Math.max(700, 480 + travel * 0.55))) + "ms");
    page.dataset.launch = "in";
  } catch (e) {
    // the app opens without the animation
  }
}
