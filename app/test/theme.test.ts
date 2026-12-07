import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { sourceFiles } from "./src-files";

// Moss Light tokens (design/Breaker-Claude-Design-Handoff.md) and the contrast
// rules of SPEC.md section 8: text on the dark area at least 4.5:1 against the
// colour directly behind it, input borders at least 3:1. The tokens are read
// from styles.css itself, not from a copy.

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
// B9: every .ts file of app/src (was a fixed list whose missing files were skipped without a word).
const files = sourceFiles("src");
const sources = files.map((f) => f.text);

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

test("the design/wide colours are tokens in styles.css (REPORT-H5 H21)", () => {
  // design/wide/README.md wins over the handoff where they differ. Kept from the handoff: nav (phone tab bar),
  // without (the comparison's dashed line). The input border stays #7D8A7A: the README's #B9C1B3 gives
  // about 1.75:1 on the card surface, below SPEC 8's 3:1 (checked below).
  expect(Object.fromEntries(["workspace", "surface", "line", "text", "text-2", "header", "logo", "dark-0", "dark-line", "on-dark", "on-dark-2", "with", "trigger", "trigger-light", "liq", "liq-text", "critical", "primary", "on-primary", "input-line"].map((k) => [k, tok(k)]))).toEqual({
    workspace: "#EEF0E9",
    surface: "#F8F9F5",
    line: "#D5DACF",
    text: "#18241C",
    "text-2": "#55625A",
    header: "#17271D",
    logo: "#8FD3A8",
    "dark-0": "#17271D",
    "dark-line": "#2C4033",
    "on-dark": "#EEF2EA",
    "on-dark-2": "#B4C2B6",
    with: "#8FD3A8",
    trigger: "#E7C67A",
    "trigger-light": "#7A5200",
    liq: "#F2A58E",
    "liq-text": "#F2A58E",
    critical: "#A8341C",
    primary: "#17271D",
    "on-primary": "#EEF2EA",
    "input-line": "#7D8A7A",
  });
  expect(contrast("#B9C1B3", tok("surface"))).toBeLessThan(3);
});

test("the dark areas are one flat colour: no gradient or hatching anywhere in styles.css", () => {
  expect(css).not.toMatch(/gradient\(/);
  expect(tokens.has("dark-1")).toBe(false);
  expect(tokens.has("dark-2")).toBe(false);
});

test("text on the dark area at least 4.5:1, also on the band below 1.00x behind its label", () => {
  for (const bg of ["dark-0", "zone"]) for (const t of ["on-dark", "on-dark-2", "with", "trigger", "liq-text", "without-text"]) expect([t, bg, contrast(tok(t), tok(bg)) >= 4.5]).toEqual([t, bg, true]);
  // Lines and markers are graphics: 3:1.
  for (const t of ["liq", "without", "trigger", "with"]) expect([t, contrast(tok(t), tok("dark-0")) >= 3]).toEqual([t, true]);
  // The Breaker mark on the header bar.
  expect(contrast(tok("logo"), tok("header"))).toBeGreaterThanOrEqual(4.5);
});

test("text on light surfaces at least 4.5:1", () => {
  for (const bg of ["workspace", "surface", "nav"]) for (const fg of ["text", "text-2", "trigger-light", "critical"]) expect([fg, bg, contrast(tok(fg), tok(bg)) >= 4.5]).toEqual([fg, bg, true]);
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
  // positive checks: the page code was read, and the pattern finds a colour written in a string
  expect(files.map((f) => f.name)).toEqual(expect.arrayContaining(["src/main.ts", "src/stress-view.ts", "src/compare-view.ts", "src/rule-view.ts", "src/demo-activity.ts", "src/live-activity.ts"]));
  expect('color:"#ff925e"'.match(/["'(:\s]#[0-9a-fA-F]{6}\b/g)).toEqual(['"#ff925e']);
  for (const { name, text } of files) expect({ name, hex: text.match(/["'(:\s]#[0-9a-fA-F]{6}\b/g) ?? [] }).toEqual({ name, hex: [] });
});

test("no orange: the old theme's colours are gone and no token is a saturated orange", () => {
  const old = ["#ff925e", "#ff7844", "#cc6339", "#a34a29", "#c9683b", "#bc572f", "#ffa274", "#e2af80", "#faecde", "#fff0e8", "#a23f20", "#ff995e", "#ff975f"];
  for (const h of old) {
    expect([h, css.toLowerCase().includes(h)]).toEqual([h, false]);
    for (const src of sources) expect([h, src.toLowerCase().includes(h)]).toEqual([h, false]);
  }
  // One named exception: design/wide/README.md (3 December) sets the trigger on dark to #E7C67A, a
  // light amber (hue 42) that this check counts as orange. The README is the later source (REPORT-H5).
  const allowed = new Map([["trigger", "#E7C67A"]]);
  for (const [name, hex] of tokens) {
    if (allowed.get(name) === hex) continue;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    const h = max === min ? 0 : max === r ? (60 * ((g - b) / (max - min)) + 360) % 360 : max === g ? 60 * ((b - r) / (max - min)) + 120 : 60 * ((r - g) / (max - min)) + 240;
    expect([name, h >= 18 && h <= 45 && s > 0.5 && l > 0.3 && l < 0.75]).toEqual([name, false]);
  }
});

test("REPORT-H6 H33: the comparison's tokens are design/wide/README.md's, and the difference reads at 4.5:1", () => {
  expect([tok("btn-line"), tok("diff-bg"), tok("diff-text")]).toEqual(["#B9C1B3", "#E3EEDF", "#1F5A37"]);
  expect(contrast(tok("diff-text"), tok("diff-bg"))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(tok("critical"), tok("surface"))).toBeGreaterThanOrEqual(4.5);
});
