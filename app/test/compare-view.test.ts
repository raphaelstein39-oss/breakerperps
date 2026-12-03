import { expect, test } from "bun:test";
import { compareSteps, compareSeries, nvdaAtStop } from "../src/compare-view";

// SPEC 8.1 (guided comparison) and section 10: start, sale, outcome with the
// fixture values; the outcome says where the account with the rule reaches
// liquidation; a separate button tests NVDA at its stop.

test("three steps with the fixture values and their meaning next to the numbers", () => {
  const s = compareSteps();
  expect(s.map((x) => [x.id, x.label, x.context, x.without.value, x.with.value])).toEqual([
    ["start", "Start", "SOL 0.0% / NVDA 0.0%", "3.11×", "3.11×"],
    ["sale", "Sale", "SOL −2.8% / NVDA −2.0%", "2.18×", "2.54×"],
    ["outcome", "Outcome", "SOL −6.4% / NVDA −4.6%", "0.91×", "1.39×"],
  ]);
  expect(s.map((x) => x.heading)).toEqual(["Two positions share one account", "Sold 200 of 400 SOL", "Without Breaker, the account reaches liquidation before either stop"]);
  const out = s[2]!;
  expect(out.without.text).toBe("Liquidation threshold crossed");
  expect(out.with.text).toBe("Above liquidation after the sale");
  expect(s[1]!.with.text).toBe("After selling 200 of 400 SOL");
});

test("the outcome says where the account with the rule reaches liquidation (SOL −7.6%), and what 0.91× is", () => {
  const out = compareSteps()[2]!;
  expect(out.sentence).toContain("With the rule it reaches the liquidation level at SOL −7.6% (NVDA −5.4%)");
  expect(out.sentence).toContain("without it at SOL −6.2%");
  expect(out.calc).toBe("0.91× is a calculated continuation with unchanged positions. The dashed line ends at 1.00×, where the account can be liquidated.");
  expect(out.stops.map((r) => [r.symbol, r.move, r.stopMove, r.status])).toEqual([
    ["SOL", "−6.4%", "−8.0%", "Stop not reached"],
    ["NVDA", "−4.6%", "−5.0%", "Stop not reached"],
  ]);
});

test("the sale step: 200 SOL at 99.8% of the mark, the NVDA position stays", () => {
  const sale = compareSteps()[1]!;
  expect(sale.sentence).toBe("At SOL −2.8% the buffer falls below 2.20×. The rule sells 200 of 400 SOL once, at $69.91 (99.8% of the mark) with a $4.89 fee. The 350 NVDA stay open.");
});

test("both lines share the path up to the sale; the dashed line ends at 1.00×", () => {
  const { without, withRule, saleAt } = compareSeries(6.4);
  expect(saleAt).toBe(2.8);
  const at = (pts: { s: number; b: number }[], s: number) => pts.find((p) => Math.abs(p.s - s) < 1e-9)?.b;
  expect(at(without, 1)).toBe(at(withRule, 1));
  expect(without.at(-1)!.b).toBeCloseTo(1, 9);
  expect(without.at(-1)!.s).toBeCloseTo(6.158, 2);
  expect(Number(withRule.at(-1)!.b.toFixed(2))).toBe(1.39);
  // The with-rule line jumps at the sale.
  const jump = withRule.filter((p) => Math.abs(p.s - 2.8) < 1e-9).map((p) => Number(p.b.toFixed(2)));
  expect(jump).toEqual([2.18, 2.54]);
});

test("Test NVDA at its stop: NVDA −5.0%, SOL unchanged, exactly one stop level reached, no fill", () => {
  const t = nvdaAtStop();
  expect(t.stops.map((r) => [r.symbol, r.move, r.status])).toEqual([
    ["SOL", "0.0%", "Stop not reached"],
    ["NVDA", "−5.0%", "Stop level reached"],
  ]);
  expect(t.sentence).toBe("NVDA reaches its stop level at −5.0%; SOL's stop is not reached. A reached level is not a fill: the model does not simulate stop fills.");
});

test("the NVDA stop test is its own state: its own context, heading and readings, no two-line chart", () => {
  const t = nvdaAtStop();
  expect(t.context).toBe("NVDA −5.0% / SOL 0.0% · simulated");
  expect(t.heading).toBe("NVDA reaches its stop level; SOL does not");
  // NVDA alone also takes the buffer below 2.20×: the rule sells 200 SOL at NVDA −3.5%.
  expect([t.without.value, t.without.text]).toEqual(["1.78×", "Below the trigger, nothing sold"]);
  expect([t.with.value, t.with.text]).toEqual(["2.09×", "After selling 200 of 400 SOL at NVDA −3.5%"]);
  expect(t.chart).toBe(false);
});
