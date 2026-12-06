import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { BreakerLog } from "../../packages/core/src/receipt";
import type { MarketInfo } from "../src/account";
import type { BoundEvent } from "../src/chain";
import { liveActivityHtml, unreadTitle, type LiveInput } from "../src/live-activity";
import { NO_WALLET_TEXT, noWalletLine, noWalletNote, phantomBrowseUrl, waitLineView } from "../src/wallet-wait";

// Auftrag H24 (REVIEW-app-keeper-3.md, Nachtrag 31), SPEC draft 39:
// H129 (8.3) an execution whose log cannot be read is titled with the verbs of a readable receipt: "Bought back BTC"
//      for a short (was "Bought BTC").
// H130 (8.3) the kept receipt of an earlier arming is headed "Execution receipt, earlier rule"; "Execution receipt,
//      rule used" stands only over the receipt of the current rule.
// H131 (8, "Controls answer") no Solana wallet and a touch screen as main pointer: the sentence for a phone and a
//      link "Open in Phantom" to https://phantom.app/ul/browse/<url>?ref=<origin>; elsewhere today's sentence.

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
const T7 = event("T7", "trip", trip(22n, 11n), 7n);
const A7 = event("A7", "arm", arm(7n, 0, "long", 9n, 11n), 7n);
const A9 = event("A9", "arm", arm(9n, 2, "long", 1n, 1n), 9n);
const input = (over: Partial<LiveInput> = {}): LiveInput => ({
  heading: "", snapshotBar: "", footer: "", rule: rule(), state: "armed", ruleReading: false, events: [A9, T7, A7],
  eventsStatus: "ok", permission: "granted", leftover: null, markets: MARKETS, risks: null, bufferNow: 1.9,
  bufferNote: "", owner: "owner", busy: "", revokeNotice: "", ...over,
});
const receipt = (html: string) => html.slice(html.indexOf('<section class="panel receipt">')).split("</section>")[0]!;
const h2 = (html: string) => receipt(html).match(/<h2[^>]*>([^<]*)<\/h2>/)?.[1];
const caption = (html: string) => receipt(html).match(/<div class="caption[^"]*">([^<]*)<\/div>/)?.[1];
const rowTitles = (html: string) => [...html.matchAll(/<div class="event[^"]*"><i><\/i><div><b>([^<]*)<\/b>/g)].map((m) => m[1]);

test("H129: an unreadable execution of a short is titled with the verb of a readable receipt, \"Bought back\"", () => {
  const cut = (arming: bigint | null) => event("C", "trip", UNREAD, arming);
  // The rule on chain, short BTC.
  let html = liveActivityHtml(input({ rule: rule({ nonce: 7n, assetId: 1, side: "short", status: "tripped" }), state: "tripped", permission: "used-up", events: [cut(7n)] }));
  expect(rowTitles(html)).toEqual(["Bought back BTC"]);
  expect(h2(html)).toBe("Bought back BTC");
  // An earlier arming, known from its arm entry: short SOL.
  html = liveActivityHtml(input({ events: [A9, cut(7n), event("A7", "arm", arm(7n, 0, "short", 9n, 11n), 7n)] }));
  expect(rowTitles(html)).toEqual(["Rule armed", "Bought back SOL", "Rule armed"]);
  expect(h2(html)).toBe("Bought back SOL");
  // A long keeps "Sold"; unknown market or direction keeps "Reduced the position".
  expect(unreadTitle({ m: { symbol: "SOL", decimals: 2 } as never, side: "long", minBaseLots: 1n, maxBaseLots: 1n })).toBe("Sold SOL");
  expect(unreadTitle(undefined)).toBe("Reduced the position");
});

test("H130: the kept receipt of an earlier arming is headed \"Execution receipt, earlier rule\"", () => {
  // A new rule (nonce 9) armed after the execution of nonce 7.
  let html = liveActivityHtml(input());
  expect(caption(html)).toBe("Execution receipt, earlier rule");
  // Disarmed after the execution: no rule on chain, the receipt is of an earlier rule.
  html = liveActivityHtml(input({ rule: null, state: "none", permission: "none", events: [T7, A7] }));
  expect(caption(html)).toBe("Execution receipt, earlier rule");
});

test("H130: the receipt of the current rule keeps \"Execution receipt, rule used\"", () => {
  const html = liveActivityHtml(input({ rule: rule({ nonce: 7n, assetId: 0, status: "tripped", minBaseLots: 9n, maxBaseLots: 11n }), state: "tripped", permission: "used-up", events: [T7, A7] }));
  expect(caption(html)).toBe("Execution receipt, rule used");
  expect(html).not.toContain("earlier rule");
});

test("H131: the Phantom browse link carries the full address and the origin, both URL-encoded", () => {
  const href = "https://breakerperps.com/path/to?account=5Ab%2Bc&x=1#activity";
  const origin = "https://breakerperps.com";
  expect(phantomBrowseUrl(href, origin)).toBe(
    `https://phantom.app/ul/browse/${encodeURIComponent(href)}?ref=${encodeURIComponent(origin)}`,
  );
  expect(phantomBrowseUrl(href, origin)).toBe(
    "https://phantom.app/ul/browse/https%3A%2F%2Fbreakerperps.com%2Fpath%2Fto%3Faccount%3D5Ab%252Bc%26x%3D1%23activity?ref=https%3A%2F%2Fbreakerperps.com",
  );
});

test("H131: on a touch screen without a wallet the line says what to do and links to Phantom's browser", () => {
  const href = "https://breakerperps.com/?account=Abc#activity";
  const v = waitLineView(noWalletLine(true, href, "https://breakerperps.com"))!;
  expect(v.html).toContain("No Solana wallet was found in this browser. On a phone, open Breaker in your wallet app&#39;s browser.");
  const a = v.html.match(/<a ([^>]*)>([^<]*)<\/a>/);
  expect(a?.[2]).toBe("Open in Phantom");
  expect(a?.[1]).toContain(`href="https://phantom.app/ul/browse/${encodeURIComponent(href)}?ref=${encodeURIComponent("https://breakerperps.com")}"`);
  // A plain link the trader taps: no new window, no script.
  expect(a?.[1]).not.toContain("target=");
  expect(v.html).not.toContain("window.open");
  expect(v.html).not.toContain(NO_WALLET_TEXT);
  // A hint, not an error.
  expect(v.cls).not.toContain("error");
  // The note in the arm dialog says the same.
  const note = noWalletNote(true, href, "https://breakerperps.com");
  expect(note).toContain("On a phone, open Breaker in your wallet app&#39;s browser.");
  expect(note).toContain(">Open in Phantom</a>");
});

test("H131: with a mouse or trackpad the sentence stays as it is, without the link", () => {
  const v = waitLineView(noWalletLine(false, "https://breakerperps.com/", "https://breakerperps.com"))!;
  expect(v.html).toBe(NO_WALLET_TEXT);
  expect(NO_WALLET_TEXT).toBe("No Solana wallet that supports the Wallet Standard was found in this browser.");
  expect(v.html).not.toContain("Phantom");
  const note = noWalletNote(false, "https://breakerperps.com/", "https://breakerperps.com");
  expect(note).toBe(`<span class="note">${NO_WALLET_TEXT}</span>`);
});
