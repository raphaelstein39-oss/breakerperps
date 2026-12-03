import { expect, test } from "bun:test";
import { comparison, saleCost, DEMO_ACCOUNT, DEMO_FILL_DISCOUNT, DEMO_RULE, DEMO_SCENARIOS, DEMO_STOPS, DEMO_TRIP_STEP } from "../src/demo";
import { afterSale, crossing, evaluate, tripPoint, withRule, worstAccepted } from "../src/stress";

// Every expected number is from SPEC.md section 10 (reference scenario).
const r = (n: number, d: number) => Number(n.toFixed(d));
const paired = DEMO_SCENARIOS.find((s) => s.id === "paired")!;
const rule = { symbol: DEMO_RULE.symbol, maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const opts = { step: DEMO_TRIP_STEP, fillDiscount: DEMO_FILL_DISCOUNT };

test("the demo rule and stops are the ones in SPEC 10", () => {
  expect(DEMO_RULE).toMatchObject({ symbol: "SOL", threshold: 2.2, maxUnits: 200, minUnits: 160, limitBps: 150, days: 7 });
  expect(DEMO_STOPS).toEqual({ SOL: 8, NVDA: 5 });
  const stop = (sym: "SOL" | "NVDA") => DEMO_ACCOUNT.positions.find((p) => p.symbol === sym)!.mark * (1 - DEMO_STOPS[sym] / 100);
  expect(r(stop("SOL"), 2)).toBe(66.3);
  expect(r(stop("NVDA"), 2)).toBe(143.3);
});

test("trip: exact crossing of 2.20x at SOL -2.73%; checked in 0.1-point steps it trips at -2.8% with 2.18x", () => {
  expect(r(crossing(DEMO_ACCOUNT, paired, 2.2, 20)!, 2)).toBe(2.73);
  const at = tripPoint(DEMO_ACCOUNT, paired, rule, DEMO_TRIP_STEP)!;
  expect(at).toBe(2.8);
  const e = evaluate(DEMO_ACCOUNT, paired, at);
  expect(r(e.buffer, 2)).toBe(2.18);
  expect(r(e.prices.SOL!, 2)).toBe(70.05);
  expect(r(at * paired.factors.NVDA!, 1)).toBe(2);
});

test("the sale: 200 SOL at 99.8% of the mark (69.91), fee 4.89, buffer 2.54x", () => {
  const q = withRule(DEMO_ACCOUNT, paired, 2.8, rule, undefined, opts)!;
  expect(q.soldUnits).toBe(200);
  expect(r(q.fillPrice, 2)).toBe(69.91);
  expect(r(q.fee, 2)).toBe(4.89);
  expect(r(q.bufferAfterTrip, 2)).toBe(2.54);
});

test("at SOL -6.4%, NVDA -4.6%: without 0.91x (EC 1,642, MM 1,799), with the rule 1.39x (EC 2,128, MM 1,529)", () => {
  const without = evaluate(DEMO_ACCOUNT, paired, 6.4);
  expect([Math.round(without.ec), Math.round(without.mm), r(without.buffer, 2)]).toEqual([1642, 1799, 0.91]);
  const withR = withRule(DEMO_ACCOUNT, paired, 6.4, rule, undefined, opts)!;
  expect([Math.round(withR.ec), Math.round(withR.mm), r(withR.buffer, 2)]).toEqual([2128, 1529, 1.39]);
  expect(r(6.4 * paired.factors.NVDA!, 1)).toBe(4.6);
});

test("liquidatable at SOL -6.2% without the rule and at SOL -7.6% (NVDA -5.4%) with it", () => {
  expect(r(crossing(DEMO_ACCOUNT, paired, 1, 20)!, 1)).toBe(6.2);
  const withLiq = crossing(DEMO_ACCOUNT, paired, 1, 20, rule, opts)!;
  expect(r(withLiq, 1)).toBe(7.6);
  expect(r(withLiq * paired.factors.NVDA!, 1)).toBe(5.4);
});

test("worst accepted fill: 160 SOL at the price limit (69.00) gives 2.37x and liquidation at SOL -6.96%", () => {
  const w = worstAccepted(DEMO_ACCOUNT, paired, 2.8, { symbol: "SOL", minUnits: 160, limitBps: 150 });
  expect(r(w.fillPrice, 2)).toBe(69);
  expect(r(w.buffer, 2)).toBe(2.37);
  expect(r(w.liquidationAt!, 2)).toBe(6.96);
});

test("NVDA's stop level is reached at SOL -7.0%, before the liquidation point with the rule (SPEC 10)", () => {
  // NVDA falls 5/7 of SOL: its -5% stop is at SOL -7.0%, before the rule's liquidation point at -7.6%.
  expect(r(DEMO_STOPS.NVDA / paired.factors.NVDA!, 1)).toBe(7);
});

test("the guided comparison: start, sale, outcome with the fixture values", () => {
  const c = comparison();
  expect(c.map((s) => s.id)).toEqual(["start", "sale", "outcome"]);
  const [start, sale, outcome] = c;
  expect([start!.sol, start!.nvda, r(start!.without, 2), r(start!.with, 2)]).toEqual([0, 0, 3.11, 3.11]);
  expect([sale!.sol, r(sale!.nvda, 1), r(sale!.without, 2), r(sale!.with, 2)]).toEqual([2.8, 2, 2.18, 2.54]);
  expect([outcome!.sol, r(outcome!.nvda, 1), r(outcome!.without, 2), r(outcome!.with, 2)]).toEqual([6.4, 4.6, 0.91, 1.39]);
  expect(r(outcome!.withLiquidationAt!, 1)).toBe(7.6);
  // To two decimals the sale at 99.8% after the 0.1-step trigger gives 7.58; a sale at the mark after the exact crossing would give 7.65.
  expect(r(outcome!.withLiquidationAt!, 2)).toBe(7.58);
  expect(r(outcome!.withoutLiquidationAt!, 1)).toBe(6.2);
  expect(sale!.soldUnits).toBe(200);
});

test("the demo receipt is the comparison's sale: SOL -2.8%, 2.18x to 2.54x, and is not refused below 1.00x", () => {
  const sale = comparison()[1]!;
  expect([sale.sol, r(sale.without, 2), r(sale.with, 2)]).toEqual([2.8, 2.18, 2.54]);
  // The program does not refuse a trip below maintenance (SPEC 5, gate G8): the model sells at any buffer.
  const deep = withRule(DEMO_ACCOUNT, paired, 9, { ...rule, threshold: 0.5 }, undefined, opts);
  expect(deep).not.toBeNull();
  expect(deep!.soldUnits).toBe(200);
});

// REPORT-H6 H33, SPEC 8.1 and 10 (draft 17): collateral value along the path, in dollars.
// The owner's hand figures from section 10, unrounded: 4036.94 / 4004.02, 1641.57 / 2127.56,
// 5900.00 / 5463.49. The model decides; a deviation of more than a dollar is reported, not fitted.
test("H33: collateral value with and without the rule at start, sale and outcome", () => {
  const [start, sale, outcome] = comparison();
  expect([start!.withoutEc, start!.withEc]).toEqual([5900, 5900]);
  expect(sale!.withoutEc).toBeCloseTo(4036.94, 2);
  expect(sale!.withEc).toBeCloseTo(4004.02, 2);
  expect(outcome!.withoutEc).toBeCloseTo(1641.57, 2);
  expect(outcome!.withEc).toBeCloseTo(2127.56, 2);
});

test("H33: what the sale cost: fee, the amount below the mark, the minimum sale price, and both markets back at their start", () => {
  const c = saleCost();
  expect(c.fee).toBeCloseTo(4.894, 3);
  // 200 SOL at 99.8% of the mark 70.05: 0.2% of 200 x 70.05.
  expect(c.belowMark).toBeCloseTo(28.02, 2);
  expect(c.fillOfMark).toBe(0.998);
  expect(c.minSaleOfMark).toBe(0.985);
  expect(c.soldUnits).toBe(200);
  expect(c.backAtStart.without).toBeCloseTo(5900, 6);
  expect(c.backAtStart.with).toBeCloseTo(5463.49, 2);
  // The sale itself: the account with the rule holds fee plus the amount below the mark less at that moment.
  const sale = comparison()[1]!;
  expect(sale.withoutEc - sale.withEc).toBeCloseTo(c.fee + c.belowMark, 9);
});

test("H33: after the sale the account moves on with the reduced position, in either direction", () => {
  const sc = DEMO_SCENARIOS[0]!;
  const rule = { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
  const opts = { step: DEMO_TRIP_STEP, fillDiscount: DEMO_FILL_DISCOUNT };
  const tripAt = comparison()[1]!.sol;
  for (const s of [2.8, 4, 6.4, 9]) expect(afterSale(DEMO_ACCOUNT, sc, s, rule, tripAt, opts).ec).toBeCloseTo(withRule(DEMO_ACCOUNT, sc, s, rule, tripAt, opts)!.ec, 9);
  // Back at 0%: the SOL still held and NVDA regain their fall; the 200 SOL sold do not.
  const back = afterSale(DEMO_ACCOUNT, sc, 0, rule, tripAt, opts);
  expect(back.ec).toBeCloseTo(saleCost().backAtStart.with, 9);
});
