import { expect, test } from "bun:test";
import { sourceFiles } from "./src-files";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { BreakerLog } from "../../packages/core/src/receipt";
import type { MarketInfo } from "../src/account";
import type { BoundEvent } from "../src/chain";
import { demoArm, demoArmedState, demoAttempt, demoStatusLines } from "../src/demo-activity";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";
import { moneyCents } from "../src/html";
import { riskTierText } from "../src/wording";
import { DEMO_SCENARIOS } from "../../packages/core/src/demo";

// Auftrag H22 (Nachtrag 28), SPEC 8.3 draft 35:
// H117 the receipt's title: the fill before "of", the position before the execution after it, both from the log.
// H118 every execution has a log row with the same title, also one of an earlier arming and in the sample; not "Position reduced".
// H119 dollar values on the activity page below $100 show cents.
// H120 Phoenix's risk tier as words with its source: "Phoenix risk tier: cancellable", at_risk "at risk".
// H121 beside "Executed once": "The rule is used up. To stay protected, arm a new rule."

const MARKETS: MarketInfo[] = [
  { symbol: "SOL", assetId: 0, tickSize: 1, baseLotsDecimals: 2 },
  { symbol: "BTC", assetId: 1, tickSize: 1, baseLotsDecimals: 4 },
];
const rule = (over: Partial<RuleAccount> = {}): RuleAccount =>
  ({
    traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 0, side: "long", status: "tripped",
    thresholdBps: 22_000, maxSlippageBps: 150, maxBaseLots: 11n, minBaseLots: 9n, expiresAt: 1_800_604_800n, ...over,
  }) as RuleAccount;
const event = (sig: string, instruction: BoundEvent["instruction"], log: BreakerLog, arming: bigint | null = 7n): BoundEvent => ({
  signature: sig, blockTime: 1_800_000_000, failed: false, instruction, log,
  nonce: instruction === "arm" ? arming : null, delegate: instruction === "trip" ? "D" : null, arming,
});
const armLog = (r: RuleAccount, nonce = r.nonce): BreakerLog => ({
  kind: "arm", assetId: r.assetId, side: r.side, thresholdBps: r.thresholdBps, maxBaseLots: r.maxBaseLots,
  minBaseLots: r.minBaseLots, maxSlippageBps: r.maxSlippageBps, expiresAt: r.expiresAt, nonce,
});
// The demo wallet's two executions, from their program logs (review/h110/expect.jsonl).
const trip = (beforeLots: bigint, afterLots: bigint, ec: [bigint, bigint], mm: [bigint, bigint]): BreakerLog => ({
  kind: "trip",
  before: { ecQuoteLots: ec[0], mmQuoteLots: mm[0], baseLots: beforeLots },
  after: { ecQuoteLots: ec[1], mmQuoteLots: mm[1], baseLots: afterLots },
  markTicks: 1n, orderLots: 11n, minFillLots: 9n, limitTicks: 1n,
});
const SECOND = trip(22n, 11n, [635_990n, 642_654n], [298_504n, 176_646n]);
const FIRST = trip(26n, 22n, [700_000n, 710_000n], [318_000n, 280_000n]);
const input = (over: Partial<LiveInput> = {}): LiveInput => ({
  heading: "", snapshotBar: "", footer: "", rule: rule(), state: "tripped", ruleReading: false,
  events: [event("T2", "trip", SECOND), event("A2", "arm", armLog(rule())), event("T1", "trip", FIRST, 3n), event("A1", "arm", armLog(rule(), 3n), 3n)],
  eventsStatus: "ok", permission: "used-up", leftover: null, markets: MARKETS, risks: null, bufferNow: 1.25,
  bufferNote: "", owner: "owner", busy: "", revokeNotice: "", ...over,
});
const titles = (html: string) => [...html.matchAll(/<div class="event[^"]*"><i><\/i><div><b>([^<]*)<\/b>/g)].map((m) => m[1]);
const receiptTitle = (html: string) => html.match(/<section class="panel receipt">.*?<h2[^>]*>([^<]*)<\/h2>/)?.[1];
const pairOf = (html: string, k: string) => html.match(new RegExp(`<div class="pair"><span>${k.replace(/[()]/g, "\\$&")}</span><b>([^<]*)</b>`))?.[1];

test("H117: the receipt's title is the fill of the position before the execution, from the log", () => {
  expect(receiptTitle(liveActivityHtml(input()))).toBe("Sold 0.11 of 0.22 SOL");
});

test("H117: a short position reads 'Bought back … of …'", () => {
  const r = rule({ assetId: 1, side: "short", maxBaseLots: 5405n, minBaseLots: 1n });
  const html = liveActivityHtml(input({ rule: r, events: [event("T", "trip", trip(-5405n, 0n, [1n, 2n], [1n, 1n]))] }));
  expect(receiptTitle(html)).toBe("Bought back 0.5405 of 0.5405 BTC");
});

test("H117: without the market's decimals the title stays in lots, labelled as lots", () => {
  const html = liveActivityHtml(input({ markets: null, risks: new Map([["SOL", { assetId: 0 }]]) }));
  expect(receiptTitle(html)).toBe("Sold 11 of 22 lots SOL");
});

test("H118: every execution's log row has the receipt's title, also one of an earlier arming; no 'Position reduced'", () => {
  const html = liveActivityHtml(input());
  expect(titles(html)).toEqual(["Sold 0.11 of 0.22 SOL", "Rule armed", "Sold 0.04 of 0.26 SOL", "Rule armed"]);
  expect(html).not.toContain("Position reduced");
});

test("H118: an execution of an earlier arming whose arm entry is not read keeps its title in lots", () => {
  const html = liveActivityHtml(input({ events: [event("T2", "trip", SECOND), event("T1", "trip", FIRST, 3n)] }));
  expect(titles(html)).toEqual(["Sold 0.11 of 0.22 SOL", "Sold 4 of 26 lots"]);
});

test("H118: an execution whose log cannot be read is not called 'Position reduced'", () => {
  const html = liveActivityHtml(input({ events: [event("T2", "trip", { kind: "unknown" } as unknown as BreakerLog)] }));
  // H125 (draft 36), H23 ledger: was "Execution confirmed"; the arming (the rule on chain, long SOL) tells "Sold SOL".
  expect(titles(html)).toEqual(["Sold SOL"]);
  expect(html).not.toContain("Position reduced");
});

test("H118: the sample's log row has the sample receipt's title", () => {
  const sc = DEMO_SCENARIOS[0]!;
  const armed = demoArm({ leg: { symbol: "SOL", side: "long" }, thresholdBps: 22_000, maxUnits: 200, minUnits: 160, limitBps: 150 }, 1_800_000_000, 7);
  const st = demoAttempt(demoArmedState(armed), sc, 4.2, false);
  expect(st.receipt?.title).toBe("Sold 200 of 400 SOL");
  expect(st.events.at(-1)?.title).toBe("Sold 200 of 400 SOL");
  expect(st.events.map((e) => e.title)).not.toContain("Position reduced");
});

test("H119: below $100 with cents, from $100 whole dollars; negatives; the rounding edge", () => {
  expect(moneyCents(0.63599)).toBe("$0.64");
  expect(moneyCents(0)).toBe("$0.00");
  expect(moneyCents(99.994)).toBe("$99.99");
  expect(moneyCents(99.995)).toBe("$100");
  expect(moneyCents(150.4)).toBe("$150");
  expect(moneyCents(12_345.6)).toBe("$12,346");
  expect(moneyCents(-0.5)).toBe("−$0.50");
  expect(moneyCents(-250)).toBe("−$250");
});

test("H119: the receipt's dollar rows of a small account show cents", () => {
  const html = liveActivityHtml(input());
  expect(pairOf(html, "Effective collateral (recorded)")).toBe("$0.64 → $0.64");
  expect(pairOf(html, "Maintenance margin (recorded)")).toBe("$0.30 → $0.18");
  expect(pairOf(html, "Dollar buffer (recorded)")).toBe("$0.34 → $0.47");
});

test("H120: Phoenix's risk tier as words with its source", () => {
  expect(riskTierText("cancellable")).toBe("Phoenix risk tier: cancellable");
  expect(riskTierText("at_risk")).toBe("Phoenix risk tier: at risk");
  expect(riskTierText("")).toBe("");
});

test("H120: every label Hawkeye can return reads as words (rise-public ts/src/hawkeye.ts RISK_TIERS)", () => {
  const labels = ["safe", "at_risk", "cancellable", "liquidatable", "backstop_liquidatable", "high_risk", "unknown"];
  expect(labels.map(riskTierText)).toEqual([
    "Phoenix risk tier: safe", "Phoenix risk tier: at risk", "Phoenix risk tier: cancellable", "Phoenix risk tier: liquidatable",
    "Phoenix risk tier: backstop liquidatable", "Phoenix risk tier: high risk", "Phoenix risk tier: unknown",
  ]);
});

test("H120: main.ts words the risk tier only through riskTierText", async () => {
  // B9: no file of app/src words the tier on its own; main.ts's call stays where it is.
  const files = sourceFiles("src");
  for (const { name, text } of files) expect({ name, has: text.includes('" Risk tier "') }).toEqual({ name, has: false });
  const src = files.find((f) => f.name === "src/main.ts")!.text;
  expect(src).toContain("riskTierText(view.riskTier)");
});

const USED_UP = "The rule is used up. To stay protected, arm a new rule.";
const ruleLineOf = (html: string) => html.match(/<div class="statusline"><span>Rule<\/span>(.*?)<\/div>/)?.[1] ?? "";

// H25 ledger (SPEC 8b "Activity page"): the sentence stands beside the receipt's state "Executed once", with the
// button "Arm a new rule" (was the Rule line's hint); the Rule line keeps its state.
test("H121, H25: beside 'Executed once' the page says the rule is used up, once, with Arm a new rule", () => {
  const html = liveActivityHtml(input({ canArm: true }));
  expect(ruleLineOf(html)).toBe("<b>Executed once</b>");
  expect(html).toContain(`<section class="usedup" aria-label="Rule used up"><p>${USED_UP}</p><button class="lightbtn" data-nav="rule">Arm a new rule</button></section>`);
  expect(html.split(USED_UP).length - 1).toBe(1);
});

test("H121: an armed or expired rule does not say it", () => {
  expect(liveActivityHtml(input({ state: "armed", rule: rule({ status: "armed" }), events: [], permission: "granted" }))).not.toContain(USED_UP);
  expect(liveActivityHtml(input({ state: "expired", events: [], permission: "expired" }))).not.toContain(USED_UP);
});

test("H121: the sample says it after its execution, not while armed", () => {
  const sc = DEMO_SCENARIOS[0]!;
  const armed = demoArm({ leg: { symbol: "SOL", side: "long" }, thresholdBps: 22_000, maxUnits: 200, minUnits: 160, limitBps: 150 }, 1_800_000_000, 7);
  const st = demoArmedState(armed);
  expect(demoStatusLines(st)[0]!.hint).toBeUndefined();
  const done = demoAttempt(st, sc, 4.2, false);
  expect(demoStatusLines(done)[0]).toEqual({ label: "Rule", value: "Executed once", hint: USED_UP, note: "Local example" });
});
