import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// REPORT-H7 task 9 (H44), SPEC 8 (draft 19): the mark in the header is the same
// drawing as the favicon, design/logo/breaker-mark.svg, at the same height as
// before (28 px). The path data of all three stay equal.

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const pathOf = (svg: string) => svg.match(/<path[^>]* d="([^"]+)"/)?.[1] ?? null;
const boxOf = (svg: string) => svg.match(/viewBox="([^"]+)"/)?.[1] ?? null;
const design = read("../../design/logo/breaker-mark.svg");
const header = read("../src/assets/breaker-mark.svg");
const favicon = read("../public/favicon.svg");

test("H44: the header's mark has the design file's path data and viewBox", () => {
  expect(pathOf(design)).not.toBeNull();
  expect(pathOf(header)).toBe(pathOf(design));
  expect(boxOf(header)).toBe(boxOf(design));
});

test("H44: the favicon has the same path data", () => {
  expect(pathOf(favicon)).toBe(pathOf(design));
});

test("H44: the header's mark keeps its height, without the design file's metadata", () => {
  expect(read("../src/styles.css")).toContain(".logo svg{width:28px;height:28px}");
  expect(header).not.toContain("<metadata");
});
