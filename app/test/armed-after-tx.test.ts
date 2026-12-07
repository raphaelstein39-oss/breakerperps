import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import type { RuleOnChain } from "../src/chain";
import { ruleInput } from "../src/armed-rule";
import { afterTransaction, applyActivity, armedRuleForAccountPage, type Chain } from "../src/chain-state";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// H143 (SPEC 8c): the account page speaks of "your armed rule" only for a rule read from chain after the page's last
// transaction. A rule known from before an arming, a disarming or a revoke counts as unknown until it is read again;
// until then the account page is drawn as for an account without a rule. The page is drawn from main.ts's pageRule:
// ruleInput(armedRuleForAccountPage(chain), …).

const NOW = 1_765_000_000n;
const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, baseLotsDecimals: 2, lots: BigInt(Math.round(Math.abs(l.units) * 100)) } : l));
const sol = legs.find((l) => l.symbol === "SOL")!;
const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: sol.assetId, side: "long", status: "armed", thresholdBps: 25_000, maxSlippageBps: 150, maxBaseLots: 12_000n, minBaseLots: 10_000n, expiresAt: NOW + 86_400n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;
const DRAFT = { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const paired = DEMO_SCENARIOS[0]!;
const page = (c: Chain) =>
  stressPageHtml({
    kind: "account", canArm: true, ruleWay: "arm", trail: "Phoenix", action: "", snapshot: "", footer: "",
    account: DEMO_ACCOUNT, legs, scenarios: DEMO_SCENARIOS, scenario: paired, max: scenarioSlider(DEMO_ACCOUNT, paired),
    shock: 0, ruleOn: false, opts: DEMO_RULE_OPTIONS, nowSource: "From a Hawkeye simulation at load.",
    ...ruleInput(armedRuleForAccountPage(c), NOW, legs, DRAFT, DRAFT.threshold),
  } as StressPageInput);

function read(): Chain {
  const c: Chain = {};
  applyActivity(c, { kind: "ok", rule: onChain(armed), events: [], permission: "granted", permissionExpiresAt: NOW + 86_400n, leftover: null });
  return c;
}

test("a rule read from chain: \"your armed rule\"", () => {
  expect(page(read())).toContain("your armed rule");
});

test("the rule from before a transaction: drawn as for an account without a rule", () => {
  const c = read();
  afterTransaction(c);
  expect(armedRuleForAccountPage(c)).toBeNull();
  expect(page(c)).not.toContain("your armed rule");
});

test("after a transaction and a read that failed: still no \"your armed rule\"", () => {
  const c = read();
  afterTransaction(c);
  applyActivity(c, { kind: "error", message: "The Solana RPC did not answer." });
  expect(page(c)).not.toContain("your armed rule");
});

test("read again after the transaction: \"your armed rule\" again", () => {
  const c = read();
  afterTransaction(c);
  applyActivity(c, { kind: "ok", rule: onChain(armed), events: [], permission: "granted", permissionExpiresAt: NOW + 86_400n, leftover: null });
  expect(page(c)).toContain("your armed rule");
});
