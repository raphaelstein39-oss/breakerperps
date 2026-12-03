import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Moss Light tokens (design/Breaker-Claude-Design-Handoff.md) and the contrast
// rules of SPEC.md section 8: text on the dark area at least 4.5:1 against the
// colour directly behind it, input borders at least 3:1. The tokens are read
// from styles.css itself, not from a copy.

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const sources = ["main.ts", "stress-view.ts", "compare-view.ts", "rule-view.ts", "demo-activity.ts"].flatMap((f) => {
  try {
    return [readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")];
  } catch {
    return [];
  }
});

const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
const tokens = new Map([...root.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1]!, m[2]!.toUpperCase()]));
const tok = (name: string) => {
  const v = tokens.get(name);
  if (!v) throw new Error(`token --${name} missing`);
  return v;
};

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

test("the handoff's colours are tokens in styles.css", () => {
  expect(Object.fromEntries(["workspace", "surface", "nav", "text", "text-2", "line", "primary", "on-primary", "dark-0", "dark-1", "dark-2", "with", "trigger", "liq", "without", "critical", "critical-bg"].map((k) => [k, tok(k)]))).toEqual({
    workspace: "#F0F2E9",
    surface: "#F9FAF5",
    nav: "#EDF0E6",
    text: "#17231B",
    "text-2": "#4B5C4C",
    line: "#C7CFC0",
    primary: "#223225",
    "on-primary": "#F0F3E7",
    "dark-0": "#17291E",
    "dark-1": "#2C4433",
    "dark-2": "#415D44",
    with: "#DDF3AE",
    trigger: "#EFCFAF",
    liq: "#FFB6A1",
    without: "#F3B29B",
    "critical": "#863D25",
    "critical-bg": "#F7E8D8",
  });
});

test("text on the dark area: at least 4.5:1 against its lightest stop (#415D44)", () => {
  // Measured 3 December: the handoff's salmon tones fail as text there, so text uses its own tints.
  expect(contrast(tok("liq"), tok("dark-2"))).toBeLessThan(4.5);
  expect(contrast(tok("without"), tok("dark-2"))).toBeLessThan(4.5);
  for (const t of ["on-dark", "on-dark-2", "with", "trigger", "liq-text", "without-text"]) expect([t, contrast(tok(t), tok("dark-2")) >= 4.5]).toEqual([t, true]);
  // Lines and markers are graphics: 3:1.
  for (const t of ["liq", "without", "trigger", "with"]) expect([t, contrast(tok(t), tok("dark-2")) >= 3]).toEqual([t, true]);
});

test("text on light surfaces at least 4.5:1", () => {
  for (const bg of ["workspace", "surface", "nav"]) for (const fg of ["text", "text-2"]) expect([fg, bg, contrast(tok(fg), tok(bg)) >= 4.5]).toEqual([fg, bg, true]);
  expect(contrast(tok("critical"), tok("critical-bg"))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(tok("on-primary"), tok("primary"))).toBeGreaterThanOrEqual(4.5);
});

test("input borders at least 3:1; the decorative line colour is not used for them", () => {
  expect(contrast(tok("line"), tok("surface"))).toBeLessThan(3);
  for (const bg of ["surface", "workspace"]) expect(contrast(tok("input-line"), tok(bg))).toBeGreaterThanOrEqual(3);
  const inputRules = [...css.matchAll(/([^{}]*\b(?:input|select)\b[^{}]*)\{([^}]*)\}/g)].filter((m) => /border(-color)?\s*:/.test(m[2]!));
  expect(inputRules.length).toBeGreaterThan(0);
  // Every border colour an input or select gets (normal or error state) is a token with at least 3:1.
  for (const m of inputRules) {
    const used = [...m[2]!.matchAll(/border(?:-color)?\s*:[^;]*var\(--([\w-]+)\)/g)].map((x) => x[1]!);
    expect([m[1]!.trim(), used.length > 0]).toEqual([m[1]!.trim(), true]);
    for (const t of used) for (const bg of ["surface", "workspace"]) expect([m[1]!.trim(), t, bg, contrast(tok(t), tok(bg)) >= 3]).toEqual([m[1]!.trim(), t, bg, true]);
  }
});

test("colours come only from tokens: no hex outside :root, none in the page code", () => {
  const outside = css.replace(/:root\s*\{[^}]*\}/, "");
  expect(outside.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  expect(sources.length).toBeGreaterThan(0);
  for (const src of sources) expect(src.match(/["'(:\s]#[0-9a-fA-F]{6}\b/g) ?? []).toEqual([]);
});

test("no orange: the old theme's colours are gone and no token is a saturated orange", () => {
  const old = ["#ff925e", "#ff7844", "#cc6339", "#a34a29", "#c9683b", "#bc572f", "#ffa274", "#e2af80", "#faecde", "#fff0e8", "#a23f20", "#ff995e", "#ff975f"];
  for (const h of old) {
    expect([h, css.toLowerCase().includes(h)]).toEqual([h, false]);
    for (const src of sources) expect([h, src.toLowerCase().includes(h)]).toEqual([h, false]);
  }
  for (const [name, hex] of tokens) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    const h = max === min ? 0 : max === r ? (60 * ((g - b) / (max - min)) + 360) % 360 : max === g ? 60 * ((b - r) / (max - min)) + 120 : 60 * ((r - g) / (max - min)) + 240;
    expect([name, h >= 18 && h <= 45 && s > 0.5 && l > 0.3 && l < 0.75]).toEqual([name, false]);
  }
});
