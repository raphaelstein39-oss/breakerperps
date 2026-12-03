import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { comparePageHtml } from "../src/compare-view";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H6 H38, SPEC 8 (draft 17): the same action carries the same label on
// every page; the stress test's label wins (design handoff, stress test:
// "Preview a one-time reduction", "Open your account").

const paired = DEMO_SCENARIOS[0]!;
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "Phoenix", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
const ruleLabels = (html: string) => [...html.matchAll(/<button[^>]*data-nav="rule"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);

test("H38: the way to the rule page is labelled as on the stress test, for the sample and for an account, and on the comparison", () => {
  expect(ruleLabels(stressPageHtml(input()))).toEqual(["Preview a one-time reduction"]);
  expect(ruleLabels(stressPageHtml(input({ kind: "account" })))).toEqual(["Preview a one-time reduction"]);
  expect(ruleLabels(comparePageHtml({ step: "outcome", nvdaTest: false, fee: null }))).toEqual(["Preview a one-time reduction"]);
});

test("H38: no page labels the same action otherwise in its source", () => {
  const src = new URL("../src/", import.meta.url);
  for (const f of readdirSync(src).filter((f) => f.endsWith(".ts"))) {
    const s = readFileSync(new URL(f, src), "utf8");
    for (const m of s.matchAll(/data-nav="rule"[^>]*>([^<]*)</g)) expect([f, m[1]]).toEqual([f, expect.stringMatching(/^(Preview a one-time reduction|\$\{RULE_ACTION\})$/)]);
    expect([f, s.includes(">Open account</button>")]).toEqual([f, false]);
  }
});
