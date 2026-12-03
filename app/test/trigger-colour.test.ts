import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { liveActivityHtml } from "../src/live-activity";

// Owner's answer to REPORT-H5, item 5: #E7C67A (--trigger) is allowed only for
// the trigger. Every CSS rule that uses it names the trigger in its selector.

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

test("H5 bound: --trigger is used only by selectors for the trigger", () => {
  const uses = [...css.matchAll(/([^{}]+)\{([^{}]*var\(--trigger\)[^{}]*)\}/g)].map((m) => m[1]!.trim());
  expect(uses.length).toBeGreaterThan(0);
  for (const sel of uses) expect([sel, /trig/.test(sel)]).toEqual([sel, true]);
});

test("H5 bound: in the armed rule's sentence only the trigger value is marked as the trigger", () => {
  const src = readFileSync(new URL("../src/live-activity.ts", import.meta.url), "utf8");
  const phrase = src.split('<p class="phrase">')[1]!.split("</p>")[0]!;
  expect(phrase).toContain('If the buffer falls below <b class="trig">');
  expect((phrase.match(/class="trig"/g) ?? []).length).toBe(1);
  expect(typeof liveActivityHtml).toBe("function");
});
