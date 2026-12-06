import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { BreakerLog } from "../../packages/core/src/receipt";
import type { MarketInfo } from "../src/account";
import type { BoundEvent } from "../src/chain";
import { demoArm, demoArmedState } from "../src/demo-activity";
import { LAST_OBSERVED, liveActivityHtml, marketRef, qty, UNREADABLE_LOG, type LiveInput } from "../src/live-activity";

// SPEC 8.3 (draft 12), review addendum 2: H1, H2, H3 (live), H7.

const MARKETS: MarketInfo[] = [
  { symbol: "SOL", assetId: 0, tickSize: 1, baseLotsDecimals: 2 },
  { symbol: "BTC", assetId: 1, tickSize: 1, baseLotsDecimals: 4 },
];
const EXPIRES = 1_800_604_800n;
const solRule = (over: Partial<RuleAccount> = {}): RuleAccount =>
  ({
    traderAccount: "T",
    authority: "W",
    rentRecipient: "W",
    nonce: 7n,
    assetId: 0,
    side: "long",
    status: "armed",
    thresholdBps: 22_000,
    maxSlippageBps: 150,
    maxBaseLots: 20_000n,
    minBaseLots: 16_000n,
    expiresAt: EXPIRES,
    ...over,
  }) as RuleAccount;

const event = (sig: string, instruction: BoundEvent["instruction"], log: BreakerLog, arming: bigint | null = 7n, failed = false): BoundEvent => ({
  signature: sig,
  blockTime: 1_800_000_000,
  failed,
  instruction,
  log,
  nonce: instruction === "arm" ? arming : null,
  delegate: instruction === "trip" ? "D" : null,
  arming,
});
const armLog = (r: RuleAccount): BreakerLog => ({
  kind: "arm",
  assetId: r.assetId,
  side: r.side,
  thresholdBps: r.thresholdBps,
  maxBaseLots: r.maxBaseLots,
  minBaseLots: r.minBaseLots,
  maxSlippageBps: r.maxSlippageBps,
  expiresAt: r.expiresAt,
  nonce: r.nonce,
});
const tripLog: BreakerLog = {
  kind: "trip",
  before: { ecQuoteLots: 3_105_000_000n, mmQuoteLots: 1_424_000_000n, baseLots: 40_000n },
  after: { ecQuoteLots: 3_100_000_000n, mmQuoteLots: 1_220_000_000n, baseLots: 20_000n },
  markTicks: 7005n,
  orderLots: 20_000n,
  minFillLots: 16_000n,
  limitTicks: 6900n,
};

// H22 ledger: the receipt's title and the log rows' titles are checked exactly, apart from each other
// (SPEC 8.3 draft 35 gives both the same title, so a substring of the page text would pass with either).
const h2 = (html: string) => html.match(/<section class="panel receipt">.*?<h2[^>]*>([^<]*)<\/h2>/)?.[1];
const rowTitles = (html: string) => [...html.matchAll(/<div class="event[^"]*"><i><\/i><div><b>([^<]*)<\/b>/g)].map((m) => m[1]);
const input = (over: Partial<LiveInput> = {}): LiveInput => ({
  heading: "",
  snapshotBar: "",
  footer: "",
  rule: solRule(),
  state: "armed",
  ruleReading: false,
  events: [],
  eventsStatus: "ok",
  permission: "granted",
  leftover: null,
  markets: MARKETS,
  risks: null,
  bufferNow: 2.53,
  bufferNote: "Hawkeye, at load",
  owner: "owner",
  busy: "",
  revokeNotice: "",
  ...over,
});
/** The page's visible text: tags removed, entities kept simple. */
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");

test("quantities in the market's units from base lots and its decimals; raw lots only without decimals, labelled", () => {
  expect(qty(20_000n, { symbol: "SOL", decimals: 2 })).toBe("200 SOL");
  expect(qty(5405n, { symbol: "BTC", decimals: 4 })).toBe("0.5405 BTC");
  expect(qty(-5405n, { symbol: "BTC", decimals: 4 })).toBe("0.5405 BTC");
  expect(qty(20_000n, { symbol: "SOL", decimals: null })).toBe("20000 lots");
});

test("the market is named by its symbol: from the markets list, else from the perp asset map, never as an asset id", () => {
  expect(marketRef(1, MARKETS, null)).toEqual({ symbol: "BTC", decimals: 4 });
  expect(marketRef(2, null, new Map([["ETH", { assetId: 2 }]]))).toEqual({ symbol: "ETH", decimals: null });
  expect(marketRef(2, MARKETS, null).symbol).not.toMatch(/asset/i);
});

test("H1: an armed rule reads like the sample: units, symbol, minimum sale price; no lots, no asset id", () => {
  const t = text(liveActivityHtml(input({ events: [event("A1", "arm", armLog(solRule()))] })));
  expect(t).toContain("sell up to 200 SOL");
  expect(t).toContain("Minimum fill 160 SOL");
  expect(t).toContain("Minimum sale price 98.5% of the mark at execution");
  expect(t).not.toMatch(/\blots\b/);
  expect(t).not.toMatch(/Asset \d/);
  expect(t).not.toMatch(/Price limit 1\.50%/);
});

test("H1: without the market's decimals the quantities are raw lots, labelled as lots", () => {
  const t = text(liveActivityHtml(input({ markets: null, risks: new Map([["SOL", { assetId: 0 }]]) })));
  expect(t).toContain("sell up to 20000 lots SOL");
  expect(t).toContain("Minimum fill 16000 lots");
});

test("H3: the live arm entry uses the sample's words for the same rule", () => {
  const r = solRule();
  const live = text(liveActivityHtml(input({ events: [event("A1", "arm", armLog(r))] })));
  const demo = demoArmedState(
    demoArm({ leg: { symbol: "SOL", side: "long" }, thresholdBps: r.thresholdBps, maxUnits: 200, minUnits: 160, limitBps: r.maxSlippageBps }, Number(EXPIRES) - 7 * 86_400, 7),
  ).events[0]!;
  expect(live).toContain(demo.detail);
});

test("H3: after its execution the rule is 'Executed once' everywhere; refused attempts use the sample's name; no 'trip' in the text", () => {
  const r = solRule({ status: "tripped" });
  const refused = event("F1", "trip", { kind: "refused", code: 7031, reason: "account is not below the threshold" }, 7n, true);
  const html = liveActivityHtml(input({ rule: r, state: "tripped", permission: "used-up", events: [event("T1", "trip", tripLog), refused, event("A1", "arm", armLog(r))] }));
  const t = text(html);
  expect(t).toContain("Executed once");
  expect(t).toContain("Execution refused. Nothing changed.");
  expect(t).toContain("Used up");
  expect(t).not.toMatch(/\btrip\w*/i);
  // The receipt in units too; H117, H118 (draft 35): receipt and log row "Sold 200 of 400 SOL" (was "Sold 200 SOL").
  expect(h2(html)).toBe("Sold 200 of 400 SOL");
  expect(rowTitles(html)).toEqual(["Sold 200 of 400 SOL", "Execution refused. Nothing changed.", "Rule armed"]);
  expect(t).toContain("400 SOL long → 200 SOL long");
});

test("H2: no sentence about the keeper's state; last observed is in the keeper's own log", () => {
  const t = text(liveActivityHtml(input()));
  expect(LAST_OBSERVED).toBe("Shown in the keeper's own log");
  expect(t).toContain("Last observed Shown in the keeper's own log");
  expect(t).not.toMatch(/not running|is running/);
});

test("H7: a confirmed execution without a readable log line stays, with the note and its link; the buffer is the one now", () => {
  const r = solRule({ status: "tripped" });
  const cut = event("Cut1111111111111111111111111111111111111111", "trip", { kind: "other" });
  const html = liveActivityHtml(input({ rule: r, state: "tripped", permission: "used-up", events: [cut] }));
  const t = text(html);
  expect(UNREADABLE_LOG).toBe("Details could not be read from the transaction log.");
  expect(t).toContain("Executed once");
  expect(t.split(UNREADABLE_LOG).length - 1).toBe(2); // the receipt panel and the log entry
  expect(html.split(`href="https://explorer.solana.com/tx/${cut.signature}"`).length - 1).toBe(3); // receipt, log entry, last confirmed execution
  expect(t).toContain("Account buffer now");
  expect(t).not.toContain("Buffer immediately after execution");
});

test("H3: a rule read as executed says 'Executed once' as its heading too, also before its transactions are read", () => {
  const html = liveActivityHtml(input({ rule: solRule({ status: "tripped" }), state: "tripped", permission: "used-up", events: [], eventsStatus: "loading" }));
  expect(html).toContain('<div class="state">Executed once</div>');
});

test("H1: a short closed completely reads 'Bought back' and ends flat", () => {
  const r = solRule({ assetId: 1, side: "short", status: "tripped", maxBaseLots: 5405n, minBaseLots: 1n, maxSlippageBps: 100 });
  const closed: BreakerLog = { ...tripLog, before: { ecQuoteLots: 3_508_819_013n, mmQuoteLots: 349_298_125n, baseLots: -5405n }, after: { ecQuoteLots: 3_489_571_953n, mmQuoteLots: 0n, baseLots: 0n } } as BreakerLog;
  const html = liveActivityHtml(input({ rule: r, state: "tripped", permission: "used-up", events: [event("T1", "trip", closed)] }));
  const t = text(html);
  // H117 (draft 35): "Bought back 0.5405 of 0.5405 BTC" (was "Bought back 0.5405 BTC").
  expect(h2(html)).toBe("Bought back 0.5405 of 0.5405 BTC");
  expect(rowTitles(html)).toEqual(["Bought back 0.5405 of 0.5405 BTC"]);
  expect(t).toContain("0.5405 BTC short → flat");
  expect(t).toContain("0.0001–0.5405 BTC");
});

// H124 (SPEC 8.3 draft 36), H23 ledger: was "an execution of an earlier arming is no receipt"; now the receipt of
// the last execution stays after a new arming, with its log row's tag; its arming (nonce 7) was not read, so its
// title says only what happened (H125).
test("H7, H124: an execution of an earlier arming keeps its receipt, tagged, readable log or not", () => {
  const r = solRule({ nonce: 8n, status: "armed" });
  const old = event("Old1", "trip", { kind: "other" }, 7n);
  const html = liveActivityHtml(input({ rule: r, state: "expired", events: [old] }));
  expect(html.match(/<section class="panel receipt">/g)?.length).toBe(1);
  expect(html).toContain('<h2 style="margin-top:8px">Reduced the position</h2><small class="tag">Earlier arming (nonce 7)</small>');
  expect(text(html)).toContain("Earlier arming (nonce 7)");
});

test("H1: each execution entry is worded in its own arming's market; with that unknown, in raw lots without a symbol", () => {
  const btc = solRule({ assetId: 1, side: "short", maxBaseLots: 5405n, minBaseLots: 1n, maxSlippageBps: 100 });
  const closed: BreakerLog = { ...tripLog, before: { ecQuoteLots: 3_508_819_013n, mmQuoteLots: 349_298_125n, baseLots: -5405n }, after: { ecQuoteLots: 3_489_571_953n, mmQuoteLots: 0n, baseLots: 0n } } as BreakerLog;
  // No rule on chain (disarmed): the arm entry with the same nonce names the market.
  const t = text(liveActivityHtml(input({ rule: null, state: "none", events: [event("T1", "trip", closed, 7n), event("A1", "arm", armLog(btc), 7n)] })));
  expect(t).toContain("0.5405 BTC short → flat");
  expect(t).not.toContain("SOL");
  // A trip whose arming is unknown: raw lots, labelled, no market guessed.
  const u = text(liveActivityHtml(input({ rule: solRule({ nonce: 9n }), state: "armed", events: [event("T2", "trip", closed, null)] })));
  expect(u).toContain("5405 lots short → flat");
  expect(u).not.toContain("54.05 SOL");
});

test("H1: the rule on chain's own execution entry uses its market even when its arm entry is no longer in the list", () => {
  const r = solRule({ status: "tripped" });
  const t = text(liveActivityHtml(input({ rule: r, state: "tripped", permission: "used-up", events: [event("T1", "trip", tripLog, 7n)] })));
  expect(t).toContain("400 SOL long → 200 SOL long. Buffer");
});

// REPORT-H7 task 1, SPEC 8 (draft 19): the way to the rule page reads "Preview a rule" while the
// account cannot be armed (program not deployed) and "Set up a rule" where it can; also for an expired rule.
test("task 1: live activity without a rule and with an expired rule, in both states", () => {
  const labels = (html: string) => [...html.matchAll(/<button[^>]*data-nav="rule"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
  // H25 ledger (SPEC 8b): "Protect with a rule" replaces "Set up a rule".
  for (const [canArm, want] of [[false, "Preview a rule"], [true, "Protect with a rule"]] as const) {
    expect(labels(liveActivityHtml(input({ rule: null, state: "none", permission: "none", canArm })))).toEqual([want]);
    expect(labels(liveActivityHtml(input({ rule: solRule({ expiresAt: 1n }), state: "expired", permission: "expired", canArm })))).toEqual([want]);
  }
});

// REPORT-H11 task 5 (H58), SPEC 8.3 (draft 25): the live receipt keeps its title ("Bought back 0.5405
// BTC") and labels its two buffer values "Buffer before execution" and "Buffer immediately after
// execution". The live log keeps the order the chain read returns, newest first (chain.ts activity).
test("H58: the live receipt's two buffer values and the log's order", () => {
  const r = solRule({ status: "tripped" });
  const html = liveActivityHtml(input({ rule: r, state: "tripped", permission: "used-up", events: [event("T2", "trip", tripLog), event("T1", "arm", armLog(r))] }));
  const t = text(html);
  expect(t).toContain("Buffer before execution");
  expect(t).toContain("Buffer immediately after execution");
  expect(t).not.toContain("Before, recorded at execution");
  // H118 (draft 35): the execution's row is "Sold 200 of 400 SOL" (was "Position reduced"); newest first.
  expect(rowTitles(html)).toEqual(["Sold 200 of 400 SOL", "Rule armed"]);
});

// H106 (SPEC 8 "Controls answer", draft 34): the wait line stands directly below "Connect wallet".
test("H106: the slot for the wait line follows the row with Connect wallet", async () => {
  const { PAGE_WAITLINE } = await import("../src/wallet-wait");
  const html = liveActivityHtml(input({ owner: "none" }));
  expect(html).toContain(`<div class="actcol"><div class="btnrow"><button class="lightbtn" id="connect">Connect wallet</button></div>${PAGE_WAITLINE}</div>`);
  expect(liveActivityHtml(input({ owner: "owner" }))).not.toContain("connectwait");
});
