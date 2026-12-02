import { expect, test } from "bun:test";
import { lotsFromUnits, priceFromTicks, quoteLotsToUsd, unitsFromLots } from "../src/units";

// Market parameters from perp-api /v1/view/exchange/markets, 2 December 2026.
const SOL = { tickSize: 100, baseLotsDecimals: 2 };
const BTC = { tickSize: 100, baseLotsDecimals: 4 };
const ETH = { tickSize: 100, baseLotsDecimals: 3 };

test("ticks to USD", () => {
  // The API reports BTC entryPriceTicks 74332 with entryPriceUsd 74332.
  expect(priceFromTicks(74_332n, BTC)).toBe(74_332);
  expect(priceFromTicks(7_159n, SOL)).toBeCloseTo(71.59, 10);
  expect(priceFromTicks(34_900n, ETH)).toBeCloseTo(3_490, 10);
});

test("base lots to units and back", () => {
  expect(unitsFromLots(-68_400n, BTC)).toBeCloseTo(-6.84, 10);
  expect(unitsFromLots(40_000n, SOL)).toBe(400);
  expect(lotsFromUnits("400", SOL)).toBe(40_000n);
  expect(lotsFromUnits("6.84", BTC)).toBe(68_400n);
  expect(lotsFromUnits("0.0001", BTC)).toBe(1n);
  // Below one lot rounds down to zero; more decimals than the market has are cut.
  expect(lotsFromUnits("0.00009", BTC)).toBe(0n);
  expect(lotsFromUnits("1.239", SOL)).toBe(123n);
  expect(() => lotsFromUnits("-1", SOL)).toThrow();
  expect(() => lotsFromUnits("abc", SOL)).toThrow();
});

test("quote lots are micro USD", () => {
  expect(quoteLotsToUsd(412_247_010_543n)).toBeCloseTo(412_247.010543, 6);
});
