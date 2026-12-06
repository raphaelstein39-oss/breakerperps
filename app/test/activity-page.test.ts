import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { BreakerLog } from "../../packages/core/src/receipt";
import type { MarketInfo } from "../src/account";
import type { BoundEvent } from "../src/chain";
import { activityLayoutHtml, ARM_NEW, LOCAL_CHIP, localChipHtml, usedUpHtml } from "../src/activity-page";
import { USED_UP } from "../src/demo-activity";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";
import { loadingPageHtml } from "../src/loading";

// H25 (SPEC 8b "Activity page"): head "Activity" with the chip "Local example, nothing on chain" on the sample; the
// receipt of the last execution as the page's dark area with its state "Executed once"; beside it the sentence of
// screen 3 with the button "Arm a new rule"; the activity log as a history line, newest first; rule and permission
// as rows with today's disarm and revoke actions. From 1100 px two columns: receipt and its sentence left, the log
// and the rows right; below one column in the order receipt, sentence, log, rows.

const MARKETS: MarketInfo[] = [{ symbol: "SOL", assetId: 0, tickSize: 1, baseLotsDecimals: 2 }];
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
const TRIP: BreakerLog = {
  kind: "trip",
  before: { ecQuoteLots: 635_990n, mmQuoteLots: 298_504n, baseLots: 22n },
  after: { ecQuoteLots: 642_654n, mmQuoteLots: 176_646n, baseLots: 11n },
  markTicks: 1n, orderLots: 11n, minFillLots: 9n, limitTicks: 1n,
};
const input = (over: Partial<LiveInput> = {}): LiveInput => ({
  heading: "", snapshotBar: "", footer: "", rule: rule(), state: "tripped", ruleReading: false,
  events: [event("T2", "trip", TRIP), event("A2", "arm", armLog(rule()))],
  eventsStatus: "ok", permission: "used-up", leftover: null, markets: MARKETS, risks: null, bufferNow: 1.25,
  bufferNote: "", owner: "owner", busy: "", revokeNotice: "", ...over,
});
const at = (html: string, s: string) => {
  const k = html.indexOf(s);
  expect([s, k]).not.toEqual([s, -1]);
  return k;
};

test("H25: the chip on the sample's activity page", () => {
  expect(LOCAL_CHIP).toBe("Local example, nothing on chain");
  expect(localChipHtml()).toBe('<p class="samplechip">Local example, nothing on chain</p>');
});

test("H25: beside the receipt the sentence of screen 3 with the button Arm a new rule, to the rule page", () => {
  expect(ARM_NEW).toBe("Arm a new rule");
  expect(usedUpHtml(true)).toBe(`<section class="usedup" aria-label="Rule used up"><p>${USED_UP}</p><button class="lightbtn" data-nav="rule">Arm a new rule</button></section>`);
  // Section 8's wording rule stays: where the account cannot be armed the way reads "Preview a rule".
  expect(usedUpHtml(false)).toBe(`<section class="usedup" aria-label="Rule used up"><p>${USED_UP}</p><button class="lightbtn" data-nav="rule">Preview a rule</button></section>`);
});

test("H25: the layout's order: receipt with its state, the sentence, the rest of the left column, the log, the rows", () => {
  const html = activityLayoutHtml({ head: "<h1>Activity</h1>", receipt: "<section class=\"panel receipt\">R</section>", usedUp: true, canArm: true, left: "<p>L</p>", log: "<div class=\"event\">E</div>", logNote: "", rows: "<section class=\"statuslines\">S</section>", after: "<p>A</p>", foot: "" });
  const order = [
    "<h1>Activity</h1>",
    '<div class="actpage"><div class="actleft"><div class="lastreceipt"><p class="statechip">Executed once</p><section class="panel receipt">R</section></div>',
    '<section class="usedup"',
    "<p>L</p></div>",
    '<div class="actright"><section class="panel history" aria-labelledby="historytitle">',
    '<h2 id="historytitle">Activity log</h2>',
    '<div class="event">E</div>',
    '<section class="statuslines">S</section><p>A</p></div></div>',
  ];
  for (let k = 1; k < order.length; k++) expect(at(html, order[k]!)).toBeGreaterThan(at(html, order[k - 1]!));
  const plain = activityLayoutHtml({ head: "", receipt: "", usedUp: false, canArm: true, left: "<p>L</p>", log: "", logNote: "", rows: "", after: "", foot: "" });
  expect(plain).not.toContain("lastreceipt");
  expect(plain).not.toContain("usedup");
});

test("H25, H121 ledger: after an execution the sentence stands once, beside the receipt, not in the Rule row", () => {
  const html = liveActivityHtml(input({ canArm: true }));
  expect(html.split(USED_UP).length - 1).toBe(1);
  expect(html).toContain(usedUpHtml(true));
  expect(liveActivityHtml(input())).toContain(usedUpHtml(false));
  expect(html.match(/<div class="statusline"><span>Rule<\/span>(.*?)<\/div>/)?.[1]).toBe("<b>Executed once</b>");
  // The receipt of the current execution is the dark area, with its state.
  expect(html).toContain('<div class="lastreceipt"><p class="statechip">Executed once</p><section class="panel receipt">');
  // The rows stand after the log, in the right column.
  expect(at(html, '<section class="statuslines"')).toBeGreaterThan(at(html, '<h2 id="historytitle">Activity log</h2>'));
  // The disarm action stays at the permission row (the rule account is still on chain).
  expect(html.match(/<div class="statusline"><span>Trading permission<\/span>.*?<\/div><\/div>/)?.[0]).toContain('id="revoke"');
});

test("H25: an armed rule has no receipt as dark area and no sentence; a kept receipt of an earlier arming stays light", () => {
  const armed = liveActivityHtml(input({ state: "armed", rule: rule({ status: "armed", nonce: 9n }), permission: "granted", events: [event("A9", "arm", armLog(rule({ nonce: 9n })), 9n), event("T2", "trip", TRIP), event("A2", "arm", armLog(rule()))] }));
  expect(armed).not.toContain("lastreceipt");
  expect(armed).not.toContain(USED_UP);
  expect(armed).toContain('<section class="panel receipt">');
});

test("H25: the pages are titled Your rule and Activity, also while an account loads", () => {
  expect(loadingPageHtml("rule", "Cy2k…METU")).toContain("Your rule");
  expect(loadingPageHtml("activity", "Cy2k…METU")).toContain("Activity");
  expect(loadingPageHtml("rule", "Cy2k…METU")).not.toContain("Configure rule");
  expect(loadingPageHtml("activity", "Cy2k…METU")).not.toContain("Rule activity");
});
