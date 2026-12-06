import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { stressFinding } from "../src/findings";
import { ruleInput } from "../src/armed-rule";
import { accountChart, stressPageHtml as stressMarkup, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// Auftrag H29, H137 (SPEC 8b "With an armed rule", draft 43): the Account page of an account whose rule is armed
// and not expired speaks of that rule and draws it with the rule's own values as read from chain. Input: fixed rule
// accounts as the chain's decoder returns them (packages/core/src/accounts.ts), in three states (none; armed;
// executed or expired). The rule's values differ from the form's on purpose (trigger 2.50× against the form's 2.20×,
// at most 120 SOL against the form's 200), so the page shows whose values it uses. Nothing here stands in for
// Phoenix or Hawkeye: the account is the fixed sample model of packages/core, read as a loaded account.

const NOW = 1_765_000_000n;
// SOL with two lot decimals, as on mainnet, so that lots and units differ.
const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, baseLotsDecimals: 2, lots: BigInt(Math.round(Math.abs(l.units) * 100)) } : l));
const sol = legs.find((l) => l.symbol === "SOL")!;
const rule = (over: Partial<RuleAccount> = {}): RuleAccount => ({
  traderAccount: "11111111111111111111111111111111",
  authority: "11111111111111111111111111111111",
  rentRecipient: "11111111111111111111111111111111",
  nonce: 7n,
  assetId: sol.assetId,
  side: "long",
  status: "armed",
  thresholdBps: 25_000,
  maxSlippageBps: 150,
  maxBaseLots: 12_000n,
  minBaseLots: 10_000n,
  expiresAt: NOW + 86_400n,
  ...over,
});
const STATES: [string, RuleAccount | null][] = [
  ["no rule", null],
  ["armed", rule()],
  ["executed", rule({ status: "tripped" })],
  ["expired", rule({ expiresAt: NOW })],
];
// The form's draft: the default rule of the sample, as the form would hold it.
const DRAFT = { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const paired = DEMO_SCENARIOS[0]!;
const input = (chainRule: RuleAccount | null, l = legs): StressPageInput => ({
  kind: "account",
  canArm: true,
  trail: "Phoenix",
  action: "",
  snapshot: "",
  footer: "",
  account: DEMO_ACCOUNT,
  legs: l,
  scenarios: DEMO_SCENARIOS,
  scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired),
  shock: 0,
  ruleOn: false,
  opts: DEMO_RULE_OPTIONS,
  nowSource: "From a Hawkeye simulation at load.",
  ...ruleInput(chainRule, NOW, l, DRAFT, DRAFT.threshold),
});
const unkeep = (h: string) => h.replace(/<span class="nw">([^<]*)<\/span>/g, "$1");
const text = (h: string) => unkeep(h).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const page = (r: RuleAccount | null) => unkeep(stressMarkup(input(r)));
const finding = (h: string) => text(/<h1 id="finding"[^>]*>(.*?)<\/h1>/.exec(h)![1]!);
const ways = (h: string) => [...h.matchAll(/<button class="darkbtn torule[^"]*" data-nav="([a-z]+)">([^<]*)<\/button>/g)].map((m) => `${m[2]} -> ${m[1]}`);
const offSentence = () => stressFinding({ account: DEMO_ACCOUNT, scenario: paired, legs, max: input(null).max, rule: DRAFT, ruleOn: false, opts: DEMO_RULE_OPTIONS }).sentence;

test("H137: only a rule that is armed and not expired counts as armed", () => {
  expect(STATES.map(([name, r]) => [name, ruleInput(r, NOW, legs, DRAFT, DRAFT.threshold).phase])).toEqual([
    ["no rule", "proposed"],
    ["armed", "armed"],
    ["executed", "proposed"],
    ["expired", "proposed"],
  ]);
});

test("H137: without an armed rule (none, executed, expired) the page is as for an account without a rule", () => {
  for (const [name, r] of STATES.filter(([n]) => n !== "armed")) {
    const h = page(r);
    expect([name, ways(h)]).toEqual([name, ["Protect with a rule -> rule", "Protect with a rule -> rule"]]);
    expect([name, finding(h)]).toEqual([name, offSentence()]);
    expect(h).toContain('<p class="chartcap">Simulated, with and without the proposed rule</p>');
    expect(text(h)).toContain("With the proposed rule (trigger 2.20×)");
    expect(text(h)).toContain("Proposed trigger 2.20×");
    expect(text(h)).not.toContain("View your rule");
    expect(text(h)).not.toContain("armed rule");
    // The chart draws the form's rule: its maximum of 200 SOL.
    expect(accountChart(input(r)).notes?.[0]?.text).toMatch(/^Breaker sells 200 SOL at SOL −/);
  }
});

test("H137: with an armed rule the head reads View your rule and opens the Activity page, at every width", () => {
  const h = page(rule());
  expect(ways(h)).toEqual(["View your rule -> activity", "View your rule -> activity"]);
  expect(text(h)).not.toContain("Protect with a rule");
  expect(text(h)).not.toContain("Preview a rule");
});

test("H137: with an armed rule the finding gives the armed rule's effect, worded for it", () => {
  const f = stressFinding({ account: DEMO_ACCOUNT, scenario: paired, legs, max: input(null).max, rule: { symbol: "SOL", maxUnits: 120, threshold: 2.5 }, ruleOn: true, opts: DEMO_RULE_OPTIONS });
  const liq = f.events.find((e) => e.kind === "liq")!.at;
  const liqWith = f.events.find((e) => e.kind === "liqWith")!.at;
  expect(liq).not.toBe(liqWith);
  expect(finding(page(rule()))).toBe(`With your armed rule, the liquidation level moves from ${liq} to ${liqWith}.`);
});

test("H137: with an armed rule the page says your armed rule, never the proposed rule", () => {
  const h = page(rule());
  expect(h).toContain('<p class="chartcap">Simulated, with and without your armed rule</p>');
  expect(text(h)).toContain("With your armed rule (trigger 2.50×)");
  expect(text(h)).toContain("Your trigger 2.50×");
  expect(text(h)).not.toMatch(/proposed/i);
  expect(text(h)).not.toContain("2.20×");
});

test("H137: the line with the rule, the sale point and the trigger use the armed rule's values from chain, not the form's", () => {
  const c = accountChart(input(rule()));
  // 12,000 lots at two decimals: 120 SOL, not the form's 200.
  expect(c.notes?.[0]?.text).toMatch(/^Breaker sells 120 SOL at SOL −/);
  expect(c.hlines[0]!.label).toBe("Armed trigger 2.50×");
  expect(c.hlines[0]!.v).toBe(2.5);
  // The line with the rule starts where the buffer first falls below 2.50× (the model's trip point for that trigger).
  const draftChart = accountChart(input(null));
  const start = (x: typeof c) => x.lines.find((l) => l.cls === "l-with")!.pts[0]!.s;
  expect(start(c)).toBeLessThan(start(draftChart));
});

test("H137: an armed rule's position smaller than its maximum sells the whole position, at or above the minimum", () => {
  // 150 SOL held, rule maximum 200 SOL, minimum 100 SOL: the program sells what is there, 150 SOL.
  const small = legs.map((l) => (l.symbol === "SOL" ? { ...l, units: 150, lots: 15_000n } : l));
  const r = rule({ maxBaseLots: 20_000n });
  expect(ruleInput(r, NOW, small, DRAFT, DRAFT.threshold).rule).toEqual({ symbol: "SOL", maxUnits: 150, threshold: 2.5 });
});

test("H137: an armed rule that cannot sell (position gone, other side, smaller than its minimum) has no position to reduce", () => {
  const cases: [string, RuleAccount, typeof legs][] = [
    ["position gone", rule(), legs.filter((l) => l.symbol !== "SOL")],
    ["other side", rule({ side: "short" }), legs],
    ["below the minimum", rule({ minBaseLots: 50_000n, maxBaseLots: 50_000n }), legs],
  ];
  for (const [name, r, l] of cases) {
    const i = input(r, l);
    expect([name, i.phase, i.rule]).toEqual([name, "armed", null]);
    const h = unkeep(stressMarkup(i));
    expect([name, finding(h)]).toEqual([name, "Your armed rule has no position in this account to reduce."]);
    expect(ways(h)).toEqual(["View your rule -> activity", "View your rule -> activity"]);
    expect(text(h)).not.toMatch(/proposed/i);
  }
});

// Owner's answer of 6 December (Auftrag H29): with an armed rule the levels card ends with the row "With Breaker" as
// text, from the armed rule's own sale and liquidation level, and leads nowhere (a loaded account has no comparison).
test("H137: with an armed rule the levels card ends with the row With Breaker as text, from the rule's own values", () => {
  const f = stressFinding({ account: DEMO_ACCOUNT, scenario: paired, legs, max: input(null).max, rule: { symbol: "SOL", maxUnits: 120, threshold: 2.5 }, ruleOn: true, opts: DEMO_RULE_OPTIONS });
  const sale = f.events.find((e) => e.kind === "sale")!;
  const liqWith = f.events.find((e) => e.kind === "liqWith")!;
  const h = page(rule());
  const levels = /<section class="levels"[\s\S]*?<\/section>/.exec(h)![0];
  expect(levels).toContain(`<div class="armedrow"><b>With Breaker</b><span>Sells 120 SOL at ${sale.at}; the liquidation level moves to ${liqWith.at}.</span></div></section>`);
  expect(h).not.toContain('data-nav="compare"');
  expect(h).not.toContain("withbreaker");
});

test("H137: without an armed rule, or with one that cannot sell, a loaded account has no row With Breaker", () => {
  for (const [name, r] of STATES.filter(([n]) => n !== "armed")) expect([name, page(r).includes("With Breaker")]).toEqual([name, false]);
  const gone = unkeep(stressMarkup(input(rule(), legs.filter((l) => l.symbol !== "SOL"))));
  expect(gone).not.toContain("With Breaker");
});
