import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { BoundEvent, RuleOnChain } from "../src/chain";
import { afterTransaction, applyActivity, liveParts, onRefresh, startsActivityRead, type Chain } from "../src/chain-state";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";

// H153, H146 (SPEC 8c "What was not read is not stated", Auftrag H36): from the press on "Refresh", and from the moment
// a transaction sent by the page is confirmed, the rule, the permission and the last confirmed execution count as being
// read. Their rows say "Reading…", the rule's block says "Reading the rule…" and shows no button to the rule page; the
// values from the read before are not shown in between. H146 changes only the rows' text: "Disarm and revoke" and
// "Revoke permission" stay as they are. The states are main.ts's Chain, changed by its own functions (chain-state.ts);
// the earlier read is applied with applyActivity as main.ts does.

const NOW = 1_800_000_000n;
const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;
const trip = { signature: "5USMtrip", blockTime: 1_765_000_000, failed: false, instruction: "trip", arming: 3n, nonce: null, log: { kind: "unreadable" } } as unknown as BoundEvent;

const page = (c: Chain, owner: LiveInput["owner"] = "owner") =>
  liveActivityHtml({
    canArm: true, ruleWay: "arm", heading: "", snapshotBar: "", footer: "",
    ...liveParts(c, NOW),
    markets: [{ symbol: "ETH", assetId: 2, tickSize: 1, baseLotsDecimals: 3 }], risks: null,
    bufferNow: 2.27, bufferNote: "Hawkeye, at load", owner, busy: "", revokeNotice: "",
  });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const row = (h: string, label: string) => text(h).match(new RegExp(`${label} (Reading…|Could not be read|Armed|None|Granted \\(1 order\\)|Used up|Revoked|Expired|Executed once|\\S+ \\S+ UTC|[^ ]+)`))?.[1];

/** An account read before: an armed rule, its permission granted, an earlier execution. */
function readBefore(): Chain {
  const c: Chain = {};
  applyActivity(c, { kind: "ok", rule: onChain(armed), events: [trip], permission: "granted", permissionExpiresAt: 1_900_000_000n, leftover: null });
  return c;
}

test("the state before: the values of the read", () => {
  const h = page(readBefore());
  expect(row(h, "Trading permission")).toBe("Granted (1 order)");
  expect(text(h)).toContain("Rule armed");
});

for (const [name, change] of [
  ["from the press on \"Refresh\" (H153)", onRefresh],
  ["from a confirmed transaction (H146)", afterTransaction],
] as const) {
  test(`${name}: rule, permission and last execution say "Reading…", the block "Reading the rule…" without a way to the rule page`, () => {
    const c = readBefore();
    change(c);
    const h = page(c);
    expect(text(h)).toContain("Reading the rule…");
    expect(row(h, "Rule")).toBe("Reading…");
    expect(row(h, "Trading permission")).toBe("Reading…");
    expect(row(h, "Last confirmed execution")).toBe("Reading…");
    expect(text(h)).not.toContain("Granted (1 order)");
    expect(text(h)).not.toContain("Rule armed");
    expect(text(h)).not.toContain("No rule armed");
    expect(h).not.toContain('data-nav="rule"');
  });

  test(`${name}: "Disarm and revoke" stays for the owner's wallet`, () => {
    const c = readBefore();
    change(c);
    expect(page(c)).toContain('id="revoke"');
  });
}

test("H153: while the account is loaded again, the activity page does not start a second read; after the load it does", () => {
  const c = readBefore();
  onRefresh(c);
  expect(startsActivityRead(c, "W")).toBe(false);
  expect(startsActivityRead(c, null)).toBe(true);
});
