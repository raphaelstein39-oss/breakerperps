import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { finding, chartMaxHeight, stressChart, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// H90 (SPEC 8 "First screen", draft 31; H108, draft 34: minus 440 instead of minus 560): from 1200 px the stress chart's height follows the window's height,
// never below 320 px, and depends on the window only (not on the finding's length or the band). H93: from
// 1200 px the chart does not repeat what the buffer is. Layout values: app/scripts/first-screen.mjs.
const paired = DEMO_SCENARIOS[0]!;
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
const spec = (i: StressPageInput) => stressChart(i, finding(i), 4, 2, null, null);

test("H90, H108: the limit is the window height minus 440, at least 320", () => {
  expect(chartMaxHeight(945)).toBe(505);
  expect(chartMaxHeight(880)).toBe(440);
  expect(chartMaxHeight(780)).toBe(340);
  expect(chartMaxHeight(700)).toBe(320);
  expect(chartMaxHeight(1080)).toBe(640);
});

test("H90: only from 1200 px, and the same with the rule's effect on or off", () => {
  expect(spec(input({ viewport: { width: 1199, height: 700 } })).maxH).toBeUndefined();
  expect(spec(input()).maxH).toBeUndefined();
  expect(spec(input({ viewport: { width: 1920, height: 945 } })).maxH).toBe(505);
  expect(spec(input({ viewport: { width: 1920, height: 945 }, ruleOn: true })).maxH).toBe(505);
});

// H25 ledger (SPEC 8b "Account page"; "Replaced ... 'First screen' (... the chart's height follows its card, not the
// window)"): the Account page draws accountChart, whose height is 0.40 of its card's width (account-page.test.ts);
// the H90 tests above now hold for stressChart only, which the comparison uses without a window height. H93
// ("Said once": the chart does not repeat what the buffer is where Buffer now stands beside it): from 900 px the
// chart card's head carries "Buffer now" with "collateral value ÷ maintenance margin", so the line on what the
// buffer is shows below 900 px only (it was hidden from 1200 px, where the card with the buffer now stood beside
// the chart).
test("H93, H25: the line on what the buffer is is hidden from 900 px, where the chart card's head defines the buffer", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const acct = css.slice(css.indexOf("App layout (SPEC 8b), the Account page"));
  const wide = acct.slice(acct.indexOf("@media (min-width:900px){"));
  expect(wide).toContain(".chartcard .bufferline{display:none}");
  expect(acct.slice(0, acct.indexOf("@media (min-width:900px){"))).not.toContain(".bufferline{display:none}");
  expect(wide).toContain(".chartnow{display:grid");
});
