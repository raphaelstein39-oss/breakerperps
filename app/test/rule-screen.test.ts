import { expect, test } from "bun:test";
import type { Leg } from "../src/account";
import { accountDraft, draftForLeg } from "../src/rule-screen";

const leg = (symbol: string, lots: bigint, decimals: number, mark: number, assetId = 0): Leg => {
  const units = Number(lots) / 10 ** decimals;
  return { symbol, assetId, side: lots < 0n ? "short" : "long", lots, units, baseLotsDecimals: decimals, mark, maintenanceRate: 0.02, notional: Math.abs(units) * mark, stops: [], reducible: true };
};
const RISK = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 };

// Review H13: maximum half the position, rounded down to lots; minimum 80% of
// that, rounded up to lots (as before); under one lot for half: the whole position.
test.each([
  // lots, max lots, min lots
  [226n, 113n, 91n],
  [96n, 48n, 39n],
  [-5405n, 2702n, 2162n],
  [5n, 2n, 2n],
  [3n, 1n, 1n],
  [2n, 1n, 1n],
  [1n, 1n, 1n],
] as const)("H13: a position of %p lots starts with maximum %p and minimum %p lots", (lots, max, min) => {
  const l = leg("SOL", lots, 2, 67);
  const units = (n: bigint) => String(Number(n) / 100);
  const d = accountDraft([l]);
  expect([d.max, d.min]).toEqual([units(max), units(min)]);
  const c = draftForLeg({ ...d, symbol: "", max: "", min: "" }, l, RISK);
  expect([c.max, c.min]).toEqual([units(max), units(min)]);
});

test("H13: the choice of position stays the largest reducible by value", () => {
  const d = accountDraft([leg("SOL", 226n, 2, 67.02), leg("ETH", 96n, 3, 1600.2, 2), { ...leg("NVDA", 35000n, 3, 150, 39), reducible: false }]);
  expect(d.symbol).toBe("ETH");
  expect([d.max, d.min]).toEqual(["0.048", "0.039"]);
});
