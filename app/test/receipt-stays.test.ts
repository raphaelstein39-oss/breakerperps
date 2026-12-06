import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { BreakerLog } from "../../packages/core/src/receipt";
import type { MarketInfo } from "../src/account";
import type { BoundEvent } from "../src/chain";
import { moneyPair } from "../src/html";
import { liveActivityHtml, UNREADABLE_LOG, type LiveInput } from "../src/live-activity";

// Auftrag H23 (Nachtrag 29), SPEC 8.3 draft 36:
// H124 the receipt of the last confirmed execution stays after a new arming or a disarming, with the tag of its
//      log row ("Earlier arming (nonce …)"); its market, units and signed range come from its own arming.
// H125 an execution whose log cannot be read: "Sold SOL" for a long, "Bought SOL" for a short, "Reduced the
//      position" where market or direction are not known; with the note that the details could not be read.
// H126 a row comparing two values shows both with the same precision: if either is below $100, both show cents.
// H127 the receipt's position row is "Position (recorded)".

const MARKETS: MarketInfo[] = [
  { symbol: "SOL", assetId: 0, tickSize: 1, baseLotsDecimals: 2 },
  { symbol: "BTC", assetId: 1, tickSize: 1, baseLotsDecimals: 4 },
  { symbol: "ETH", assetId: 2, tickSize: 1, baseLotsDecimals: 3 },
];
const rule = (over: Partial<RuleAccount> = {}): RuleAccount =>
  ({
    traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 9n, assetId: 2, side: "long", status: "armed",
    thresholdBps: 22_000, maxSlippageBps: 150, maxBaseLots: 1n, minBaseLots: 1n, expiresAt: 1_800_604_800n, ...over,
  }) as RuleAccount;
const event = (sig: string, instruction: BoundEvent["instruction"], log: BreakerLog, arming: bigint | null): BoundEvent => ({
  signature: sig, blockTime: 1_800_000_000, failed: false, instruction, log,
  nonce: instruction === "arm" ? arming : null, delegate: instruction === "trip" ? "D" : null, arming,
});
const arm = (nonce: bigint, assetId: number, side: "long" | "short", min: bigint, max: bigint): BreakerLog => ({
  kind: "arm", assetId, side, thresholdBps: 22_000, maxBaseLots: max, minBaseLots: min, maxSlippageBps: 150, expiresAt: 1_800_604_800n, nonce,
});
const trip = (before: bigint, after: bigint): BreakerLog => ({
  kind: "trip",
  before: { ecQuoteLots: 635_990n, mmQuoteLots: 298_504n, baseLots: before },
  after: { ecQuoteLots: 642_654n, mmQuoteLots: 176_646n, baseLots: after },
  markTicks: 1n, orderLots: 11n, minFillLots: 9n, limitTicks: 1n,
});
const UNREAD = { kind: "unknown" } as unknown as BreakerLog;
// The demo wallet's history, shortened: the SOL rule of nonce 7 executed; afterwards an ETH rule of nonce 9.
const T7 = event("T7", "trip", trip(22n, 11n), 7n);
const A7 = event("A7", "arm", arm(7n, 0, "long", 9n, 11n), 7n);
const A9 = event("A9", "arm", arm(9n, 2, "long", 1n, 1n), 9n);
const input = (over: Partial<LiveInput> = {}): LiveInput => ({
  heading: "", snapshotBar: "", footer: "", rule: rule(), state: "armed", ruleReading: false, events: [A9, T7, A7],
  eventsStatus: "ok", permission: "granted", leftover: null, markets: MARKETS, risks: null, bufferNow: 1.9,
  bufferNote: "", owner: "owner", busy: "", revokeNotice: "", ...over,
});
const receipts = (html: string) => html.match(/<section class="panel receipt">/g)?.length ?? 0;
const receipt = (html: string) => html.slice(html.indexOf('<section class="panel receipt">')).split("</section>")[0]!;
const h2 = (html: string) => receipt(html).match(/<h2[^>]*>([^<]*)<\/h2>/)?.[1];
const tag = (html: string) => receipt(html).match(/<small class="tag">([^<]*)<\/small>/)?.[1] ?? null;
const pairOf = (html: string, k: string) => html.match(new RegExp(`<div class="pair"><span>${k.replace(/[()/]/g, "\\$&")}</span><b>([^<]*)</b>`))?.[1];
const rowTitles = (html: string) => [...html.matchAll(/<div class="event[^"]*"><i><\/i><div><b>([^<]*)<\/b>/g)].map((m) => m[1]);
const USED_UP = "The rule is used up. To stay protected, arm a new rule.";

test("H124: after a new arming on another market the receipt of the last execution stays, from its own arming", () => {
  const html = liveActivityHtml(input());
  expect(receipts(html)).toBe(1);
  expect(h2(html)).toBe("Sold 0.11 of 0.22 SOL");
  expect(tag(html)).toBe("Earlier arming (nonce 7)");
  expect(pairOf(html, "Actual fill / signed range")).toBe("0.11 SOL / 0.09–0.11 SOL");
  expect(pairOf(html, "Position (recorded)")).toBe("0.22 SOL long → 0.11 SOL long");
  // The status lines stay with the rule on chain.
  expect(html).toContain('<div class="state">Rule armed</div>');
  expect(html).toContain("<span>Account buffer now</span>");
  expect(html).not.toContain("Buffer immediately after execution</span>");
  expect(html).not.toContain(USED_UP);
});

test("H124: after disarming (no rule on chain) the receipt stays, tagged", () => {
  const html = liveActivityHtml(input({ rule: null, state: "none", permission: "none", events: [T7, A7] }));
  expect(receipts(html)).toBe(1);
  expect(h2(html)).toBe("Sold 0.11 of 0.22 SOL");
  expect(tag(html)).toBe("Earlier arming (nonce 7)");
  expect(html).toContain("<h2>No rule armed</h2>");
});

test("H124: with the new rule expired the receipt stays, tagged", () => {
  const html = liveActivityHtml(input({ rule: rule({ expiresAt: 1n }), state: "expired", permission: "expired" }));
  expect(receipts(html)).toBe(1);
  expect(tag(html)).toBe("Earlier arming (nonce 7)");
});

test("H124: when the rule on chain executed too, its own receipt is the one shown, untagged", () => {
  const T9 = event("T9", "trip", trip(2n, 1n), 9n);
  const html = liveActivityHtml(input({ rule: rule({ status: "tripped" }), state: "tripped", permission: "used-up", events: [T9, A9, T7, A7] }));
  expect(receipts(html)).toBe(1);
  expect(h2(html)).toBe("Sold 0.001 of 0.002 ETH");
  expect(tag(html)).toBeNull();
  expect(receipt(html)).toContain("T9");
});

test("H124: an earlier execution whose arming was not read stays in lots, without a signed range", () => {
  const html = liveActivityHtml(input({ events: [A9, T7] }));
  expect(receipts(html)).toBe(1);
  expect(h2(html)).toBe("Sold 11 of 22 lots");
  expect(tag(html)).toBe("Earlier arming (nonce 7)");
  expect(pairOf(html, "Actual fill / signed range")).toBe("11 lots / —");
});

test("H125: an unreadable execution says what happened as far as its arming tells it, in row and receipt", () => {
  const cut = (arming: bigint | null) => event("C", "trip", UNREAD, arming);
  // The rule on chain, long SOL.
  let html = liveActivityHtml(input({ rule: rule({ nonce: 7n, assetId: 0, status: "tripped" }), state: "tripped", permission: "used-up", events: [cut(7n)] }));
  expect(rowTitles(html)).toEqual(["Sold SOL"]);
  expect(h2(html)).toBe("Sold SOL");
  expect(html.split(UNREADABLE_LOG).length - 1).toBe(2);
  // The rule on chain, short BTC.
  html = liveActivityHtml(input({ rule: rule({ nonce: 7n, assetId: 1, side: "short", status: "tripped" }), state: "tripped", permission: "used-up", events: [cut(7n)] }));
  // H129 (H24 ledger, SPEC 8.3 draft 39): "Bought back BTC" (was "Bought BTC").
  expect(rowTitles(html)).toEqual(["Bought back BTC"]);
  expect(h2(html)).toBe("Bought back BTC");
  // An earlier arming, known from its arm entry: short SOL.
  html = liveActivityHtml(input({ events: [A9, cut(7n), event("A7", "arm", arm(7n, 0, "short", 9n, 11n), 7n)] }));
  expect(rowTitles(html)).toEqual(["Rule armed", "Bought back SOL", "Rule armed"]);
  expect(h2(html)).toBe("Bought back SOL");
  // Arming unknown.
  html = liveActivityHtml(input({ events: [A9, cut(null)] }));
  expect(rowTitles(html)).toEqual(["Rule armed", "Reduced the position"]);
  expect(h2(html)).toBe("Reduced the position");
  // Arming known, market not (an asset id the markets list does not hold).
  html = liveActivityHtml(input({ events: [A9, cut(7n), event("A7", "arm", arm(7n, 5, "long", 1n, 1n), 7n)] }));
  expect(rowTitles(html)).toEqual(["Rule armed", "Reduced the position", "Rule armed"]);
  expect(html).not.toContain("Execution confirmed");
});

test("H126: both values of a row with the same precision; cents when either is below $100", () => {
  expect(moneyPair(349.298125, 0)).toBe("$349.30 → $0.00");
  expect(moneyPair(0, 349.3)).toBe("$0.00 → $349.30");
  expect(moneyPair(1234.5, 50)).toBe("$1,234.50 → $50.00");
  expect(moneyPair(-0.5, 250)).toBe("−$0.50 → $250.00");
  expect(moneyPair(3508.819, 3489.572)).toBe("$3,509 → $3,490");
  expect(moneyPair(99.995, 150)).toBe("$100 → $150");
  expect(moneyPair(0.63599, 0.642654)).toBe("$0.64 → $0.64");
});

test("H126: the receipt's dollar rows use it", () => {
  const big = event("T", "trip", { ...trip(22n, 11n), before: { ecQuoteLots: 3_508_819_013n, mmQuoteLots: 349_298_125n, baseLots: 22n }, after: { ecQuoteLots: 3_489_571_953n, mmQuoteLots: 0n, baseLots: 11n } } as BreakerLog, 7n);
  const html = liveActivityHtml(input({ rule: rule({ nonce: 7n, assetId: 0, status: "tripped" }), state: "tripped", permission: "used-up", events: [big, A7] }));
  expect(pairOf(html, "Maintenance margin (recorded)")).toBe("$349.30 → $0.00");
  expect(pairOf(html, "Effective collateral (recorded)")).toBe("$3,509 → $3,490");
});

test("H127: the receipt's position row is 'Position (recorded)'", () => {
  const html = liveActivityHtml(input({ rule: rule({ nonce: 7n, assetId: 0, status: "tripped" }), state: "tripped", permission: "used-up", events: [T7, A7] }));
  expect(pairOf(html, "Position (recorded)")).toBe("0.22 SOL long → 0.11 SOL long");
  expect(html).not.toContain("<span>Position</span>");
});
