import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { RuleOnChain } from "../src/chain";
import { afterTransaction, applyActivity, liveParts, onRefresh, type Chain } from "../src/chain-state";
import { liveActivityHtml } from "../src/live-activity";

// H142, H144, H145 (SPEC 8c, Auftrag H36): after a read that failed, the rows "Rule", "Trading permission" and "Last
// confirmed execution" say "Could not be read"; they never repeat a value from an earlier read and never say "None",
// "Armed", "Granted" or "Reading…". If only the reading of the activity failed, the message stands on the activity page
// only, above the log: the sentence of 8c, then the reason, then "Refresh"; the account and rule pages carry no
// "Could not load" for it. The failure is applied with applyActivity as main.ts does; the reason is the text the RPC
// module gives a 429 after its retries (app/src/rpc.ts), the case of REPORT-H34's injected 429.

const NOW = 1_800_000_000n;
const REASON = "The Solana RPC is rate limiting requests. Wait a few seconds and try again.";
const SENTENCE = "Could not read the activity from chain. The account is loaded; rule, permission and executions are unknown until the next read.";
const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;

const page = (c: Chain) =>
  liveActivityHtml({
    canArm: true, ruleWay: "arm", heading: "", snapshotBar: "", footer: "",
    ...liveParts(c, NOW),
    markets: [{ symbol: "ETH", assetId: 2, tickSize: 1, baseLotsDecimals: 3 }], risks: null,
    bufferNow: 2.27, bufferNote: "Hawkeye, at load", owner: "none", busy: "", revokeNotice: "",
  });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const value = (h: string, label: string) => {
  const m = h.match(new RegExp(`<span>${label}</span><b>([^<]*)</b>`));
  return m?.[1];
};

const failure = { kind: "error", message: REASON } as const;
const STATES: [string, () => Chain][] = [
  ["the first read after loading failed (no rule read by the chain read)", () => ({})],
  ["the chain read found the rule armed, the activity read failed", () => ({ rule: onChain(armed), deployment: undefined })],
  ["the chain read found no rule, the activity read failed", () => ({ rule: onChain(null) })],
  ["after arming (rule from before: none), the read failed (H142)", () => {
    const c: Chain = { rule: onChain(null) };
    afterTransaction(c);
    return c;
  }],
  ["after disarming (rule from before: armed), the read failed (H142)", () => {
    const c: Chain = {};
    applyActivity(c, { kind: "ok", rule: onChain(armed), events: [], permission: "granted", permissionExpiresAt: 1_900_000_000n, leftover: null });
    afterTransaction(c);
    return c;
  }],
  ["after Refresh, the read failed", () => {
    const c: Chain = {};
    applyActivity(c, { kind: "ok", rule: onChain(armed), events: [], permission: "granted", permissionExpiresAt: 1_900_000_000n, leftover: null });
    onRefresh(c);
    return c;
  }],
];

for (const [name, make] of STATES) {
  test(`${name}: the three rows say "Could not be read"`, () => {
    const c = make();
    applyActivity(c, failure);
    const h = page(c);
    for (const label of ["Rule", "Trading permission", "Last confirmed execution"]) expect(value(h, label)).toBe("Could not be read");
    expect(text(h)).not.toContain("Reading…");
    expect(text(h)).not.toContain("Granted");
    expect(text(h)).not.toContain("Rule armed");
    expect(text(h)).not.toContain("No rule armed");
  });

  test(`${name}: the activity page says so above the log, with the reason and "Refresh"`, () => {
    const c = make();
    applyActivity(c, failure);
    const h = page(c);
    const t = text(h);
    expect(t).toContain(SENTENCE);
    expect(t).toContain(REASON);
    expect(t.indexOf(SENTENCE)).toBeLessThan(t.indexOf(REASON));
    expect(h).toMatch(/<button class="lightbtn" id="refreshactivity">Refresh<\/button>/);
    expect(t.indexOf(SENTENCE)).toBeLessThan(t.indexOf("Activity log"));
  });
}

test("H145: a failed activity read is kept with the activity, not as the page's load error", () => {
  const c: Chain = {};
  const shown = applyActivity(c, failure);
  // main.ts puts what applyActivity returns into pageError, which every page's snapshot bar shows as "Could not load".
  expect(shown).toBe("");
  expect(c.activityError).toBe(REASON);
});
