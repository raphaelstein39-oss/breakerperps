import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { comparePageHtml } from "../src/compare-view";
import { ruleAction } from "../src/html";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H6 H38, REPORT-H7 task 1, SPEC 8 (draft 19, "Controls answer"): the
// same action carries the same label on every page. The way to the rule page
// reads "Preview a rule" while the account on screen cannot be armed (the
// sample account, or the program is not deployed) and "Set up a rule" where it
// can: stress test, comparison, activity and the expired rule.

const paired = DEMO_SCENARIOS[0]!;
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "Phoenix", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
const ruleLabels = (html: string) => [...html.matchAll(/<button[^>]*data-nav="rule"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);

// H25 ledger (SPEC 8b, draft 39, "Replaced in section 8 by this layout: ... the way to the rule page reading
// 'Set up a rule'"): where the account can be armed the way reads "Protect with a rule". The Account page carries
// the button twice in its markup (at the head from 900 px, below "How Breaker works" below 900 px; CSS shows one).
test("task 1: the label follows whether the account on screen can be armed", () => {
  expect(ruleAction(false)).toBe("Preview a rule");
  expect(ruleAction(true)).toBe("Protect with a rule");
});

test("task 1: stress test: the sample always previews; an account previews until the program is deployed", () => {
  expect(ruleLabels(stressPageHtml(input()))).toEqual(["Preview a rule", "Preview a rule"]);
  expect(ruleLabels(stressPageHtml(input({ canArm: true })))).toEqual(["Preview a rule", "Preview a rule"]);
  expect(ruleLabels(stressPageHtml(input({ kind: "account" })))).toEqual(["Preview a rule", "Preview a rule"]);
  expect(ruleLabels(stressPageHtml(input({ kind: "account", canArm: true })))).toEqual(["Protect with a rule", "Protect with a rule"]);
});

test("task 1: the comparison is the sample's: it previews", () => {
  expect(ruleLabels(comparePageHtml({ step: "outcome", nvdaTest: false, fee: { fee: null, haircut: null, readOn: null } }))).toEqual(["Preview a rule"]);
});

test("task 1: no page writes the label by hand", () => {
  const src = new URL("../src/", import.meta.url);
  for (const f of readdirSync(src).filter((f) => f.endsWith(".ts"))) {
    const s = readFileSync(new URL(f, src), "utf8");
    // H25 ledger (SPEC 8b "Activity page"): beside "Executed once" the button reads "Arm a new rule" (ARM_NEW), named
    // so by the SPEC; it is allowed in activity-page.ts only. Every other way to the rule page keeps ruleAction.
    const allowed = f === "activity-page.ts" ? /^\$\{(ruleAction\([^)]*\)|RULE_ACTION|ARM_NEW)\}$/ : /^\$\{(ruleAction\([^)]*\)|RULE_ACTION)\}$/;
    for (const m of s.matchAll(/data-nav="rule"[^>]*>([^<]*)</g)) expect([f, m[1]]).toEqual([f, expect.stringMatching(allowed)]);
    expect([f, s.includes(">Open account</button>")]).toEqual([f, false]);
  }
});
