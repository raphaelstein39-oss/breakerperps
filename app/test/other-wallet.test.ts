import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";

// H149, SPEC 8c "Wallet" (S2): where the connected wallet does not own the account, the activity page says "The
// connected wallet does not own this account. Switch to the owner's wallet in your wallet app, then connect again."
// and offers "Connect wallet" again (main.ts binds #connect to the same connect() as without a wallet). The rule page
// keeps its sentence for now (rule-form.ts, frozen).

const live = (over: Partial<LiveInput>): LiveInput => ({
  canArm: true, ruleWay: "arm", heading: "", snapshotBar: "", footer: "", rule: null, state: "none", ruleReading: false, events: [], eventsStatus: "ok",
  permission: "none", leftover: null, markets: [{ symbol: "ETH", assetId: 2, tickSize: 1, baseLotsDecimals: 3 }], risks: null,
  bufferNow: 2.27, bufferNote: "Hawkeye, at load", owner: "none", busy: "", revokeNotice: "", ...over,
});
// The wallet's line stands where "Disarm and revoke" would: beside a rule the page holds.
const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const withRule = (owner: LiveInput["owner"]) => live({ rule: armed, state: "armed", permission: "granted", owner });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("another wallet: the sentence of 8c and \"Connect wallet\" again", () => {
  const h = liveActivityHtml(withRule("other"));
  expect(text(h)).toContain("The connected wallet does not own this account. Switch to the owner's wallet in your wallet app, then connect again.");
  expect(h).toContain('<button class="lightbtn" id="connect">Connect wallet</button>');
});

test("no wallet: \"Connect wallet\" as before; the owner's wallet: neither", () => {
  expect(liveActivityHtml(withRule("none"))).toContain('id="connect"');
  const own = liveActivityHtml(withRule("owner"));
  expect(own).not.toContain('id="connect"');
  expect(text(own)).not.toContain("does not own this account");
});
