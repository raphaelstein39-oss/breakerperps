import { expect, test } from "bun:test";
import type { Leg } from "../src/account";
import type { MarketRisk } from "../src/chain";
import { accountDraft, limitWhenRisksRead } from "../src/rule-screen";

// Review H16, SPEC 8.2: the price limit default is 1.5% or the market's cap
// rounded down to 0.1%; it is filled once the risks are read, and a value
// the trader typed is never replaced.
const leg = (symbol: string, assetId: number, lots: bigint, decimals: number, mark: number): Leg => {
  const units = Number(lots) / 10 ** decimals;
  return { symbol, assetId, side: lots < 0n ? "short" : "long", lots, units, baseLotsDecimals: decimals, mark, maintenanceRate: 0.02, notional: Math.abs(units) * mark, stops: [], reducible: true };
};
// docs/MAINNET-FACTS.md: SOL and ETH 25x, BTC 40x, maintenance factor 5000 each.
const RISKS = new Map<string, MarketRisk>([
  ["SOL", { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 }],
  ["BTC", { assetId: 1, maxLeverage: 40n, maintenanceFactorBps: 5000 }],
  ["ETH", { assetId: 2, maxLeverage: 25n, maintenanceFactorBps: 5000 }],
]);
const legs = [leg("SOL", 0, 226n, 2, 67.02), leg("BTC", 1, -50n, 4, 90_000), leg("ETH", 2, 96n, 3, 1600.2)];

test("H16: BTC as the largest position gets 1.20% once the risks are read", () => {
  const d = accountDraft(legs);
  expect(d.symbol).toBe("BTC");
  expect(limitWhenRisksRead(d, RISKS, false).limit).toBe("1.20");
});

test("H16: a market whose cap is above 1.5% gets 1.50%", () => {
  const d = accountDraft([legs[0]!, legs[2]!]);
  expect(d.symbol).toBe("ETH");
  expect(limitWhenRisksRead({ ...d, limit: "" }, RISKS, false).limit).toBe("1.50");
});

test("H16: a typed price limit is never replaced", () => {
  const d = { ...accountDraft(legs), limit: "0.8" };
  expect(limitWhenRisksRead(d, RISKS, true)).toEqual(d);
});

test("H16: without the market's risk the draft stays as it is", () => {
  const d = { ...accountDraft(legs), limit: "0.8" };
  expect(limitWhenRisksRead(d, new Map(), false)).toEqual(d);
});
