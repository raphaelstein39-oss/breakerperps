import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// REPORT-H14 task 2 (H72), SPEC 8.1 (draft 28): no text on the page says "liquidation threshold"
// ("threshold" is the rule's trigger), and the note on the model says "below the liquidation level",
// not "beyond liquidation". Read over every source file of the app.
const dir = join(import.meta.dir, "../src");
const sources = readdirSync(dir)
  .filter((f) => f.endsWith(".ts"))
  .map((f) => ({ f, text: readFileSync(join(dir, f), "utf8") }));

test("H72: no source says liquidation threshold or beyond liquidation", () => {
  for (const { f, text } of sources) {
    expect({ f, hit: text.match(/liquidation threshold/i)?.[0] ?? null }).toEqual({ f, hit: null });
    expect({ f, hit: text.match(/beyond liquidation/i)?.[0] ?? null }).toEqual({ f, hit: null });
  }
});

test("H72: the NVDA test's state line and the note on the model name the liquidation level", () => {
  const compare = sources.find((s) => s.f === "compare-view.ts")!.text;
  expect(compare).toContain('"Liquidation level crossed"');
  const main = sources.find((s) => s.f === "main.ts")!.text;
  expect(main).toContain("even below the liquidation level.");
});
