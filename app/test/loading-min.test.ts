import { expect, test } from "bun:test";
import type { Leg } from "../src/account";
import { blockerWhileLoading, LOADING_REASON, loadingPageHtml, pageWhenOpening, showsLoading } from "../src/loading";
import { minFollowingMax, refreshedDraft } from "../src/rule-screen";
import type { Field } from "../src/rule-view";

// REPORT-H5, SPEC 8.1 and 8.2 (draft 15).
// H22: while an account is loading, the stress test and the rule page show a
// loading state and none of the sample account's values; arming stays blocked.
// H24: a typed maximum with an untyped minimum gives a minimum of 80% of the
// typed maximum, rounded up to lots.

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c))).replace(/\s+/g, " ");
const ADDR = "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU";
// Every value the sample account shows on the stress test or the rule page (SPEC 10).
const SAMPLE_VALUES = ["Sample", "sample", "NVDA", "SOL", "3.11", "1.69", "2.20", "2.2", "5,900", "150.84", "72.07", "143.30", "66.30", "1.50", "200", "160", "350", "400", "−4.2%"];

test("H22: the loading state is shown while another account loads, not during a Refresh of the one on screen", () => {
  expect(showsLoading(ADDR, { kind: "demo" })).toBe(true);
  expect(showsLoading(ADDR, { kind: "account", authority: "11111111111111111111111111111111" })).toBe(true);
  expect(showsLoading(ADDR, { kind: "account", authority: ADDR })).toBe(false);
  expect(showsLoading(null, { kind: "demo" })).toBe(false);
});

for (const page of ["stress", "rule"] as const) {
  test(`H22: the ${page} page while loading names the account and shows none of the sample's values`, () => {
    const t = text(loadingPageHtml(page, ADDR));
    expect(t).toContain("Loading account");
    expect(t).toContain("Cy2k…YETU");
    for (const v of SAMPLE_VALUES) expect(t).not.toContain(v);
  });
}

test("H22: the rule page while loading shows the arm button blocked, with the reason", () => {
  const html = loadingPageHtml("rule", ADDR);
  expect(html).toMatch(/<button class="darkbtn" id="arm" disabled>/);
  expect(text(html)).toContain(LOADING_REASON);
  // The stress test has no arm button at all.
  expect(loadingPageHtml("stress", ADDR)).not.toContain('id="arm"');
});

test("H22: during any load, Refresh included, the gate's reason is the load and arming stays blocked", () => {
  expect(blockerWhileLoading("", true)).toBe(LOADING_REASON);
  expect(blockerWhileLoading("Breaker is not deployed on mainnet yet. Arming is disabled.", true)).toBe(LOADING_REASON);
  expect(blockerWhileLoading("", false)).toBe("");
  expect(blockerWhileLoading("Snapshot out of date.", false)).toBe("Snapshot out of date.");
});

const leg = (symbol: string, lots: bigint, decimals: number): Leg => {
  const units = Number(lots) / 10 ** decimals;
  return { symbol, assetId: 0, side: "long", lots, units, baseLotsDecimals: decimals, mark: 67, maintenanceRate: 0.02, notional: units * 67, stops: [], reducible: true };
};
const SOL = leg("SOL", 226n, 2);
const ETH = leg("ETH", 96n, 3);
const typed = (...f: Field[]) => new Set<Field>(f);
const draft = { threshold: "2.2", symbol: "SOL", max: "1.13", min: "0.91", limit: "1.50", days: 7 };

test("H24: a typed maximum with an untyped minimum sets the minimum to 80% of it, rounded up to lots", () => {
  expect(minFollowingMax({ ...draft, max: "1" }, typed("max"), SOL).min).toBe("0.8");
  // 1.01 SOL is 101 lots; 80.8 lots round up to 81: 0.81 SOL.
  expect(minFollowingMax({ ...draft, max: "1.01" }, typed("max"), SOL).min).toBe("0.81");
  // A typed maximum past the lot size counts in whole lots, as the form parses it: 1.019 is 101 lots.
  expect(minFollowingMax({ ...draft, max: "1.019" }, typed("max"), SOL).min).toBe("0.81");
  // ETH: 3 decimals. 0.05 ETH is 50 lots; 40 lots is 0.04 ETH.
  expect(minFollowingMax({ ...draft, symbol: "ETH", max: "0.05" }, typed("max"), ETH).min).toBe("0.04");
  // One lot: 0.8 of a lot rounds up to the lot.
  expect(minFollowingMax({ ...draft, max: "0.01" }, typed("max"), SOL).min).toBe("0.01");
});

test("H24: a typed minimum, an untyped maximum or a maximum that is not a size leave the minimum alone", () => {
  expect(minFollowingMax({ ...draft, max: "1" }, typed("max", "min"), SOL).min).toBe("0.91");
  expect(minFollowingMax({ ...draft, max: "1" }, typed(), SOL).min).toBe("0.91");
  for (const max of ["", "abc", "-1", "0", "0.001"]) expect(minFollowingMax({ ...draft, max }, typed("max"), SOL).min).toBe("0.91");
  expect(minFollowingMax({ ...draft, max: "1" }, typed("max"), undefined).min).toBe("0.91");
});

test("H24: Refresh with a typed maximum and an untyped minimum gives 80% of the typed maximum, not the position's default", () => {
  const old = { ...draft, max: "2", min: "1.6" };
  const d = refreshedDraft(old, typed("max"), [leg("SOL", 500n, 2), ETH]);
  expect(d.max).toBe("2");
  expect(d.min).toBe("1.6");
  // Untyped quantities still follow the position size (REPORT-H4 item 2).
  const u = refreshedDraft({ ...draft }, typed(), [leg("SOL", 500n, 2), ETH]);
  expect([u.max, u.min]).toEqual(["2.5", "2"]);
});

// REPORT-H6 H29, SPEC 8.1 (draft 17): the activity page shows a loading state
// too, with no values of the sample or of the account shown before; opening an
// account keeps the visitor on the page they are on.
test("H29: the activity page while loading names the account and shows none of the sample's values", () => {
  const html = loadingPageHtml("activity", ADDR);
  const t = text(html);
  expect(t).toContain("Loading account");
  expect(t).toContain("Cy2k…YETU");
  // H25 ledger (SPEC 8b "Activity page"): the page is titled "Activity" (was "Rule activity").
  expect(html).toContain("<h1>Activity</h1>");
  expect(html).toContain('aria-busy="true"');
  for (const v of [...SAMPLE_VALUES, "Armed", "Executed", "Granted", "Revoked", "receipt"]) expect(t).not.toContain(v);
  expect(html).not.toContain('id="arm"');
});

test("H29: opening an account keeps the page; the comparison, which is the sample's, gives way to the stress test", () => {
  expect(pageWhenOpening("stress")).toBe("stress");
  expect(pageWhenOpening("rule")).toBe("rule");
  expect(pageWhenOpening("activity")).toBe("activity");
  expect(pageWhenOpening("compare")).toBe("stress");
});
