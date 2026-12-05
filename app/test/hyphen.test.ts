import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

// H92 (REVIEW-app-keeper-3.md, Nachtrag 22; SPEC 8 "Plain surfaces and plain words", draft 31): a hyphen
// inside a word is the plain hyphen of the page's font and shows no gap. Cause of the gap: the page set
// `font-variant-numeric: tabular-nums` on <body>, and Inter's `tnum` feature also swaps the hyphen for its
// tabular form `hyphen.tf` (1328/2048 em wide with 334 units of side bearing, against 942 and 144 for
// `hyphen`). Tabular figures now stand only on values; the layout measurement checks every rendered word
// with a hyphen (scripts/measure-layout.mjs, plainChecks).

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

test("H92: body text does not switch on tabular figures", () => {
  const body = css.match(/(?:^|\n)body\{[^}]*\}/)?.[0] ?? "";
  expect(body.length).toBeGreaterThan(0);
  expect(body.includes("tabular-nums")).toBe(false);
  expect(/font-feature-settings[^;}]*tnum/.test(css)).toBe(false);
});

test("H92: values keep tabular figures, so they do not jump with the slider", () => {
  const rule = css.match(/\n([^\n{]*)\{font-variant-numeric:tabular-nums\}/)?.[1] ?? "";
  for (const sel of [".valuefit", ".rangehead output", ".dollars", ".row", "svg text"]) expect([sel, rule.split(",").includes(sel)]).toEqual([sel, true]);
});

test("H92: the page sources use only the plain hyphen in words", () => {
  const dir = new URL("../src/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts") || x.endsWith(".css")))
    expect([f, /[‐‑­⁃﹣－]/.test(readFileSync(new URL(f, dir), "utf8"))]).toEqual([f, false]);
});
