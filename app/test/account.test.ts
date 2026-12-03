import { expect, test } from "bun:test";
import state from "./fixtures/trader-state.json";
import { accountScenarios } from "../../packages/core/src/scenarios";
import { legsFromTraderState, stopReached, traderIdentity, type MarketInfo } from "../src/account";

// Market parameters as perp-api /v1/view/exchange/markets returns them.
const markets: MarketInfo[] = [
  { symbol: "SOL", assetId: 0, tickSize: 100, baseLotsDecimals: 2 },
  { symbol: "BTC", assetId: 1, tickSize: 100, baseLotsDecimals: 4 },
  { symbol: "ETH", assetId: 2, tickSize: 100, baseLotsDecimals: 3 },
  { symbol: "NVDA", assetId: 39, tickSize: 10, baseLotsDecimals: 3 },
];

test("legs come from subaccount 0 only, zero positions dropped", () => {
  const { legs, skipped } = legsFromTraderState(state, markets);
  expect(legs.map((l) => l.symbol)).toEqual(["BTC", "SOL"]);
  expect(skipped).toEqual([]);
});

test("units, side, mark and maintenance rate from the API snapshot", () => {
  const { legs } = legsFromTraderState(state, markets);
  const btc = legs.find((l) => l.symbol === "BTC")!;
  expect(btc.lots).toBe(20_000n);
  expect(btc.units).toBe(2);
  expect(btc.side).toBe("long");
  expect(btc.mark).toBe(90_000);
  expect(btc.maintenanceRate).toBe(0.0125);
  expect(btc.assetId).toBe(1);
  expect(btc.reducible).toBe(true);
  const sol = legs.find((l) => l.symbol === "SOL")!;
  expect(sol.units).toBe(-20);
  expect(sol.side).toBe("short");
  expect(sol.mark).toBe(100);
  expect(sol.maintenanceRate).toBe(0.02);
});

test("stops: both kinds, prices from ticks; none means none", () => {
  const { legs } = legsFromTraderState(state, markets);
  const btc = legs.find((l) => l.symbol === "BTC")!;
  expect(btc.stops).toEqual([
    { triggerPrice: 82_800, status: "active", kind: "stop" },
    { triggerPrice: 85_500, status: "active", kind: "conditional" },
  ]);
  expect(legs.find((l) => l.symbol === "SOL")!.stops).toEqual([]);
});

test("a position in a market the app does not know is reported, not guessed", () => {
  const { legs, skipped } = legsFromTraderState(state, markets.filter((m) => m.symbol !== "SOL"));
  expect(legs.map((l) => l.symbol)).toEqual(["BTC"]);
  expect(skipped).toEqual(["SOL"]);
});

test("equity legs count but cannot be reduced", () => {
  const nvda = structuredClone(state);
  const sub = nvda.snapshot.subaccounts[1]!;
  sub.positions![0]!.symbol = "NVDA";
  (sub.margin.positions as Record<string, unknown>).NVDA = sub.margin.positions.BTC;
  const { legs } = legsFromTraderState(nvda, markets);
  expect(legs.find((l) => l.symbol === "NVDA")!.reducible).toBe(false);
});

test("no subaccount 0 means no cross-margin account", () => {
  const none = structuredClone(state);
  none.snapshot.subaccounts = none.snapshot.subaccounts.filter((s) => s.subaccountIndex !== 0);
  expect(() => legsFromTraderState(none, markets)).toThrow("no cross-margin account");
});

test("scenarios for the API fixture (BTC long, SOL short): fall, rise, BTC against (SPEC 8.1)", () => {
  const { legs } = legsFromTraderState(state, markets);
  const sc = accountScenarios(legs.map((l) => ({ symbol: l.symbol, units: l.units, mark: l.mark, maintenanceRate: l.maintenanceRate })));
  expect(sc.map((s) => [s.id, s.label, s.primary])).toEqual([
    ["fall", "Markets fall", "BTC"],
    ["rise", "Markets rise", "BTC"],
    ["against", "BTC falls (largest position)", "BTC"],
  ]);
  expect(sc[0]!.factors).toEqual({ BTC: 1, SOL: 1 });
});

test("a long's stop is reached at or below its trigger; a short's at or above", () => {
  expect(stopReached({ triggerPrice: 82_800, status: "active", kind: "stop" }, "long", 82_800)).toBe(true);
  expect(stopReached({ triggerPrice: 82_800, status: "active", kind: "stop" }, "long", 82_801)).toBe(false);
  expect(stopReached({ triggerPrice: 110, status: "active", kind: "stop" }, "short", 109.9)).toBe(false);
  expect(stopReached({ triggerPrice: 110, status: "active", kind: "stop" }, "short", 110)).toBe(true);
});

test("the trader identity comes from the API's top-level authority and traderPdaIndex (live endpoint has both, checked 3 December)", () => {
  expect(traderIdentity(state)).toEqual({ authority: "US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx", traderPdaIndex: 0 });
  expect(traderIdentity({ ...state, traderPdaIndex: 2 })).toEqual({ authority: "US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx", traderPdaIndex: 2 });
  const { traderPdaIndex: _drop, ...noIndex } = state;
  for (const bad of [noIndex, { ...state, traderPdaIndex: -1 }, { ...state, traderPdaIndex: 256 }, { ...state, traderPdaIndex: "0" }, { ...state, authority: 5 }, null])
    expect(traderIdentity(bad)).toBeNull();
});
