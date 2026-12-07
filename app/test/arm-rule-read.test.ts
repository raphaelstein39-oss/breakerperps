import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { MarketRisk, RuleOnChain } from "../src/chain";
import { afterTransaction, applyActivity, blockerWhileRuleRead, gateRule, type Chain } from "../src/chain-state";
import { parseDraft, type Draft, type GateInput } from "../src/rule-form";
import { reviewBlocker, walletBlocker } from "../src/rule-view";
import { demoLegs } from "../src/stress-view";

// H148 (SPEC 8c): while the rule is being read, arming is blocked on the rule page with the reason "Reading the
// rule…"; after a read of the rule that failed, with "The rule could not be read. Refresh to try again." The gate is
// composed as main.ts composes it: the rule page's reason (ruleBlocker) and the confirm step (walletBlocker), each
// through blockerWhileRuleRead, with the gate's rule from gateRule.

const READING = "Reading the rule…";
const UNREAD = "The rule could not be read. Refresh to try again.";
const NOW = 1_765_000_000n;
const solRisk: MarketRisk = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 };
const sol = demoLegs().find((l) => l.symbol === "SOL")!;
const draft: Draft = { threshold: "2.2", symbol: "SOL", max: "200", min: "160", limit: "1.50", days: 7 };
const parsed = parseDraft(draft, sol, solRisk).ok!;
const ready: GateInput = {
  kind: "account", stale: false, parsed,
  record: { commit: "8814d6d", sha256: "a".repeat(64), date: "2026-12-05", slot: 1 },
  chain: { deployed: true, upgradeAuthority: "Auth111" },
  ruleStatus: null, walletAddress: null, authority: "Wallet1",
  traderCheck: { ok: true, displayed: "T0", armed: "T0", reason: "" },
};
const armed = { traderAccount: "T", authority: "Wallet1", rentRecipient: "Wallet1", nonce: 7n, assetId: 0, side: "long", status: "armed", thresholdBps: 22_000, maxSlippageBps: 150, maxBaseLots: 200n, minBaseLots: 160n, expiresAt: NOW + 86_400n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;

const page = (c: Chain) => blockerWhileRuleRead(reviewBlocker({ ...ready, ruleStatus: gateRule(c, NOW) }), c);
const confirm = (c: Chain) => blockerWhileRuleRead(walletBlocker({ ...ready, ruleStatus: gateRule(c, NOW) }, "Wallet1"), c);

const noRule = (): Chain => {
  const c: Chain = {};
  applyActivity(c, { kind: "ok", rule: onChain(null), events: [], permission: "none", permissionExpiresAt: undefined, leftover: null });
  return c;
};

test("a read that found no rule: arming is open", () => {
  expect(page(noRule())).toBe("");
  expect(confirm(noRule())).toBe("");
});

test("a read that found an armed rule: \"Disarm it first\", as before", () => {
  const c: Chain = { rule: onChain(armed) };
  expect(page(c)).toBe("A rule is already armed for this account. Disarm it first.");
});

const READING_STATES: [string, () => Chain][] = [
  ["the account just loaded, the rule not read yet", () => ({})],
  ["after a transaction, until the rule is read again", () => {
    const c = noRule();
    afterTransaction(c);
    return c;
  }],
];
for (const [name, make] of READING_STATES)
  test(`${name}: blocked with "${READING}", also at the confirm step`, () => {
    expect(page(make())).toBe(READING);
    expect(confirm(make())).toBe(READING);
  });

const FAILED_STATES: [string, () => Chain][] = [
  ["the chain read of the rule failed", () => ({ rule: "error" })],
  ["after a transaction, the read failed", () => {
    const c = noRule();
    afterTransaction(c);
    applyActivity(c, { kind: "error", message: "The Solana RPC did not answer." });
    return c;
  }],
];
for (const [name, make] of FAILED_STATES)
  test(`${name}: blocked with "${UNREAD}", also at the confirm step`, () => {
    expect(page(make())).toBe(UNREAD);
    expect(confirm(make())).toBe(UNREAD);
  });

test("a reason before the rule's (here: the snapshot is out of date) stays first", () => {
  expect(blockerWhileRuleRead(reviewBlocker({ ...ready, stale: true, ruleStatus: gateRule({}, NOW) }), {})).toContain("out of date");
});
