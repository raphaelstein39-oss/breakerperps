import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { RuleOnChain } from "../src/chain";
import { applyActivity, onRefresh, rereadAfterFailedLoad, type Chain } from "../src/chain-state";

// H153 with H140 (advisor's finding during H36): "Refresh" on account A puts A's rule into "being read"; the visitor
// then loads account B, which makes A's Refresh old (H140), and B fails. A stays on screen. Its rule must be read
// again, or the rule page stays blocked with "Reading the rule…" until the next Refresh. main.ts's fail hook asks
// rereadAfterFailedLoad.

const A = "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU";
const B = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const armed = { traderAccount: "T", authority: A, rentRecipient: A, nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;

function refreshed(): Chain {
  const c: Chain = {};
  applyActivity(c, { kind: "ok", rule: onChain(armed), events: [], permission: "granted", permissionExpiresAt: 1_900_000_000n, leftover: null });
  onRefresh(c);
  return c;
}

test("Refresh of A, then B fails: A's rule is read again", () => {
  expect(rereadAfterFailedLoad(A, B, refreshed())).toBe(true);
});

test("Refresh of A fails: A's rule is read again (as in cac33b1)", () => {
  expect(rereadAfterFailedLoad(A, A, refreshed())).toBe(true);
});

test("the sample on screen: nothing is read", () => {
  expect(rereadAfterFailedLoad(null, B, {})).toBe(false);
});
