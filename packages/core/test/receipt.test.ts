import { expect, test } from "bun:test";
import fixture from "./trip-logs.json";
import { parseBreakerLogs } from "../src/receipt";

test("a successful trip's logs give before and after values", () => {
  const r = parseBreakerLogs(fixture.logs);
  expect(r.kind).toBe("trip");
  if (r.kind !== "trip") return;
  expect(r.before).toEqual({ ecQuoteLots: 482_009_250n, mmQuoteLots: 254_080_000n, baseLots: 500n });
  expect(r.markTicks).toBe(99_600n);
  expect(r.orderLots).toBe(200n);
  expect(r.minFillLots).toBe(200n);
  expect(r.limitTicks).toBe(97_608n);
  expect(r.after).toEqual({ ecQuoteLots: 479_312_750n, mmQuoteLots: 187_348_000n, baseLots: 300n });
});

test("arm, disarm and refusals", () => {
  expect(parseBreakerLogs([
    "Program log: breaker: armed asset_id=1 side=Long threshold_bps=22000 max_base_lots=40000 min_base_lots=32000 max_slippage_bps=120 expires_at=1796850000 nonce=7",
  ])).toEqual({
    kind: "arm", assetId: 1, side: "long", thresholdBps: 22000, maxBaseLots: 40000n, minBaseLots: 32000n,
    maxSlippageBps: 120, expiresAt: 1796850000n, nonce: 7n,
  });
  expect(parseBreakerLogs(["Program log: breaker: disarmed"])).toEqual({ kind: "disarm" });
  expect(parseBreakerLogs([
    "Program log: breaker: not below threshold ec=1 mm=2 threshold_bps=12000",
    "Program log: breaker: error 7042: account is not below the threshold",
  ])).toEqual({ kind: "refused", code: 7042, reason: "account is not below the threshold" });
  expect(parseBreakerLogs(["Program log: something else"])).toEqual({ kind: "other" });
});

test("order size and minimum fill are read from their own fields", () => {
  // Same format as trip.rs; the fixture trip has order_lots == min_fill.
  const r = parseBreakerLogs([
    "Program log: breaker: trip before ec=10 mm=9 base_lots=-500 mark_ticks=99600 order_lots=400 min_fill=150 limit_ticks=101592",
    "Program log: breaker: tripped after ec=11 mm=5 base_lots=-100",
  ]);
  expect(r.kind === "trip" && [r.orderLots, r.minFillLots, r.before.baseLots, r.after.baseLots]).toEqual([400n, 150n, -500n, -100n]);
});

test("a trip before line without the after line is not a receipt", () => {
  const partial = fixture.logs.filter((l) => !l.includes("tripped after"));
  expect(parseBreakerLogs(partial).kind).toBe("other");
});
