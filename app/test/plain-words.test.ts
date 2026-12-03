import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

// REPORT-H5 H21, SPEC 8 "Plain surfaces and plain words": no middle dot as a
// separator in any UI string, no arrow in a button label. Read from the
// sources that build the pages (the frozen files hold neither).

const dir = new URL("../src/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("H21: no middle dot in any page source", () => {
  expect(files.length).toBeGreaterThan(10);
  for (const f of files) expect([f, readFileSync(new URL(f, dir), "utf8").includes("·")]).toEqual([f, false]);
  expect(html.includes("·")).toBe(false);
});

test("H21: no arrow in a button label", () => {
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8");
    // Arrows between two values in a sentence ("2.18× → 2.54×") are not button labels.
    expect([f, /icon\("arrow"\)/.test(src), /<button[^>]*>[^<]*[→←↗]/.test(src)]).toEqual([f, false, false]);
  }
});
