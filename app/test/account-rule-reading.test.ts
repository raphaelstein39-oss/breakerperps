import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { RuleAccount } from "../../packages/core/src/accounts";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import type { RuleOnChain } from "../src/chain";
import { ruleInput } from "../src/armed-rule";
import { afterTransaction, applyActivity, armedRuleForAccountPage, onRefresh, ruleReadState, type Chain } from "../src/chain-state";
import { RULE_READING, RULE_UNREAD } from "../src/rule-screen";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// SPEC 8d "While the rule is being read, the account page offers no way to the rule page" (REPORT-H36-A 1.2 point 9):
// from the press on "Refresh", from a confirmed transaction and after loading, until the rule is read, the account
// page shows "Reading the rule…" where the button to the rule page would stand, and no "Protect with a rule". After a
// read of the rule that failed it shows "The rule could not be read. Refresh to try again." there. main.ts passes
// ruleReadState(chain) to the page.

const NOW = 1_765_000_000n;
const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, baseLotsDecimals: 2, lots: BigInt(Math.round(Math.abs(l.units) * 100)) } : l));
const sol = legs.find((l) => l.symbol === "SOL")!;
const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: sol.assetId, side: "long", status: "armed", thresholdBps: 25_000, maxSlippageBps: 150, maxBaseLots: 12_000n, minBaseLots: 10_000n, expiresAt: NOW + 86_400n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;
const DRAFT = { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const paired = DEMO_SCENARIOS[0]!;
const page = (c: Chain, over: Partial<StressPageInput> = {}) =>
  stressPageHtml({
    kind: "account", canArm: true, ruleWay: "arm", trail: "Phoenix", action: "", snapshot: "", footer: "",
    account: DEMO_ACCOUNT, legs, scenarios: DEMO_SCENARIOS, scenario: paired, max: scenarioSlider(DEMO_ACCOUNT, paired),
    shock: 0, ruleOn: false, opts: DEMO_RULE_OPTIONS, nowSource: "From a Hawkeye simulation at load.",
    ...ruleInput(armedRuleForAccountPage(c), NOW, legs, DRAFT, DRAFT.threshold),
    ruleRead: ruleReadState(c),
    ...over,
  } as StressPageInput);
const ruleButtons = (html: string) => (html.match(/data-nav="rule"/g) ?? []).length;

function readWith(rule: RuleAccount | null): Chain {
  const c: Chain = {};
  applyActivity(c, { kind: "ok", rule: onChain(rule), events: [], permission: rule ? "granted" : "none", permissionExpiresAt: NOW + 86_400n, leftover: null });
  return c;
}

test("after loading, until the rule is read: \"Reading the rule…\" where the button stands, no \"Protect with a rule\"", () => {
  const h = page({});
  expect(h).toContain(RULE_READING);
  expect(h).not.toContain("Protect with a rule");
  expect(ruleButtons(h)).toBe(0);
});

test("\"Refresh\" with an armed rule: \"Reading the rule…\", no \"Protect with a rule\", until the rule is read", () => {
  const c = readWith(armed);
  onRefresh(c);
  const h = page(c);
  expect(h).toContain(RULE_READING);
  expect(h).not.toContain("Protect with a rule");
  expect(ruleButtons(h)).toBe(0);
});

test("a confirmed transaction: \"Reading the rule…\" until the rule is read again", () => {
  const c = readWith(armed);
  afterTransaction(c);
  const h = page(c);
  expect(h).toContain(RULE_READING);
  expect(h).not.toContain("Protect with a rule");
});

test("a read of the rule that failed: the sentence of H148 there, no button", () => {
  const c = readWith(armed);
  onRefresh(c);
  applyActivity(c, { kind: "error", message: "429" } as never);
  const h = page(c);
  expect(h).toContain(RULE_UNREAD);
  expect(h).not.toContain(RULE_READING);
  expect(ruleButtons(h)).toBe(0);
});

test("the deployment unread while the rule is read: \"Reading the rule…\" stands there too", () => {
  const h = page({}, { canArm: false, ruleWay: "none" });
  expect(h).toContain(RULE_READING);
  expect(ruleButtons(h)).toBe(0);
});

test("once read: \"View your rule\" with an armed rule, \"Protect with a rule\" without one", () => {
  const withRule = page(readWith(armed));
  expect(withRule).toContain("View your rule");
  expect(withRule).not.toContain(RULE_READING);
  const without = page(readWith(null));
  expect(without).toContain("Protect with a rule");
  expect(without).not.toContain(RULE_READING);
});

test("the sample is not affected", () => {
  const h = page({}, { kind: "demo", canArm: false, ruleWay: "preview" });
  expect(h).toContain("Preview a rule");
  expect(h).not.toContain(RULE_READING);
});

test("main.ts passes the rule's read state to the account page", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  expect(main.includes("ruleRead: ruleReadState(chain),")).toBe(true);
});
