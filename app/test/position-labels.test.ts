import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { stopRowHtml, stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider, stopRows } from "../src/stress-view";

// REPORT-H15 task 3 (H79), SPEC 8.1 (draft 29): below 700 px, where the positions have no column
// heads, each value carries its label ("Mark", "In scenario", "Stop"); the labels are hidden from
// 700 px (the column heads say it). H86 (draft 31): no aria-hidden, so a screen reader reads them below 700 px.
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: DEMO_SCENARIOS[0]!,
  max: scenarioSlider(DEMO_ACCOUNT, DEMO_SCENARIOS[0]!, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});

test("H79: each value cell of a position carries its label", () => {
  for (const r of stopRows(demoLegs(), DEMO_SCENARIOS[0]!, 4.2)) {
    const labels = [...stopRowHtml(r).matchAll(/<span class="celllabel">([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(labels).toEqual(["Mark", "In scenario", "Stop"]);
  }
});

// SPEC 8.1 (draft 29): in the sample's "Both markets fall" a line at the direction.
test("H79: the sample's paired scenario says how far NVDA falls", () => {
  const line = '<p class="dirnote note">In this sample NVDA falls 5/7 as far as SOL.</p>';
  expect(stressPageHtml(input())).toContain(`</select>${line}`);
  expect(stressPageHtml(input({ scenario: DEMO_SCENARIOS[1]! }))).not.toContain("5/7");
  expect(stressPageHtml(input({ kind: "account" }))).not.toContain("5/7");
});
