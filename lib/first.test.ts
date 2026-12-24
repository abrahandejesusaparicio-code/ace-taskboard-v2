import assert from "node:assert/strict";
import { test } from "node:test";
import { first } from "./first.ts";

/** Runs it as the page does: from its text, with nothing but what a browser has. */
function open(at: { saved?: Record<string, string>; session?: Record<string, string>; width?: number; path?: string; media?: string[]; android?: boolean } = {}) {
  const store = (v: Record<string, string>) => ({ getItem: (k: string) => v[k] ?? null, setItem: (k: string, x: string) => void (v[k] = x) });
  const style: Record<string, string> = {};
  const page = { dataset: {} as Record<string, string>, lang: "", style: { setProperty: (k: string, v: string) => void (style[k] = v) } };
  const saved = store(at.saved ?? {});
  const globals = {
    document: { documentElement: page },
    window: at.android ? { AceDisk: saved } : {},
    localStorage: at.android ? store({}) : saved,
    sessionStorage: store(at.session ?? {}),
    matchMedia: (q: string) => ({ matches: (at.media ?? []).some((m) => q.includes(m)) }),
    navigator: { language: "es-PA" },
    location: { pathname: at.path ?? "/" },
    innerWidth: at.width ?? 412,
    screen: { width: 412 },
  };
  new Function(...Object.keys(globals), `(${first})()`)(...Object.values(globals));
  return { theme: page.dataset.theme, lang: page.lang, launch: page.dataset.launch, style };
}

test("theme and language are the saved ones, from the first paint", () => {
  assert.deepEqual([open().theme, open().lang], ["light", "es"]);
  assert.equal(open({ saved: { "ace-theme": "dark" } }).theme, "dark");
  assert.equal(open({ saved: { "ace-theme": "dark" }, android: true }).theme, "dark");
  assert.equal(open({ saved: { "ace-theme": "system" }, media: ["color-scheme: dark"] }).theme, "dark");
  assert.equal(open({ saved: { "ace-theme": "system" } }).theme, "light");
  assert.equal(open({ saved: { "pulse.v1.prefs": '{"lang":"en"}' } }).lang, "en");
  assert.equal(open({ saved: { "ace-theme": "dark", "pulse.v1.prefs": "{broken" } }).theme, "dark");
});

test("the logo rolls in once per launch, and never with reduced motion", () => {
  const session = {};
  assert.equal(open({ session }).launch, "in");
  assert.equal(open({ session }).launch, undefined);
  assert.equal(open({ media: ["reduced-motion"] }).launch, undefined);
  assert.equal(open({ path: "/privacy" }).launch, undefined);
  assert.equal(open({ saved: { "pulse.v1.prefs": "{broken" } }).launch, "in");
});

test("the logo starts out of sight and turns exactly as much as it travels", () => {
  for (const width of [320, 412, 800, 1440, 2560, 0]) {
    const { style } = open({ width });
    const [size, travel, turn, roll] = ["size", "travel", "turn", "roll"].map((k) => parseFloat(style[`--launch-${k}`]));
    assert.ok(size >= 76 && size <= 112);
    assert.ok(-travel >= (width || 412) / 2 + size / 2);
    assert.ok(Math.abs(turn * (size / 2) - travel) < 1e-6);
    assert.ok(roll >= 700 && roll <= 1000);
  }
});
