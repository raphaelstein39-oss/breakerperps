import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { RuleOnChain } from "../src/chain";
import { disarmFlow, revokeLeftoverFlow, type RevokeHooks, type RevokeSteps } from "../src/revoke-flow";

// H141 (SPEC 8c, Auftrag H36): the waiting line of "Disarm and revoke" and "Revoke permission" is cleared on every way
// out: done, refused, failed, and when the visitor chose another account or the sample while it ran. The steps are
// main.ts's order (revoke-flow.ts); the reads answer with test values, nothing is signed or sent.

const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;

function hooks(current: () => boolean) {
  const s = { busy: "", notice: "" };
  const h: RevokeHooks = {
    setBusy: (t) => (s.busy = t),
    setNotice: (t) => (s.notice = t),
    render: () => {},
    current,
    changed: () => {},
    confirmed: () => {},
    reread: () => {},
  };
  return { s, h };
}
const steps = (over: Partial<RevokeSteps> = {}): RevokeSteps => ({
  readRule: async () => onChain(armed),
  send: async () => ({ signature: "sig", lastValidBlockHeight: 1n }),
  confirm: async () => {},
  ...over,
});

const ENDS: [string, Partial<RevokeSteps>, boolean][] = [
  ["confirmed", {}, true],
  ["the rule changed on chain", { readRule: async () => onChain(null) }, true],
  ["the wallet refused", { send: async () => Promise.reject(new Error("The wallet refused the request.")) }, true],
  ["the confirmation failed", { confirm: async () => Promise.reject(new Error("The transaction failed.")) }, true],
  ["another account chosen while the rule was read", {}, false],
  ["another account chosen, then the wallet refused", { send: async () => Promise.reject(new Error("The wallet refused the request.")) }, false],
];

for (const [name, over, stays] of ENDS) {
  test(`Disarm and revoke, ${name}: the waiting line is empty afterwards`, async () => {
    const { s, h } = hooks(() => stays);
    await disarmFlow(7n, steps(over), h);
    expect(s.busy).toBe("");
  });
  test(`Revoke permission, ${name}: the waiting line is empty afterwards`, async () => {
    const { s, h } = hooks(() => stays);
    await revokeLeftoverFlow(5n, steps(over), h);
    expect(s.busy).toBe("");
  });
}
