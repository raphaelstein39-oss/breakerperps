import { expect, test } from "bun:test";
import fixture from "./trip-logs.json";
import { parseBreakerLogs, programFrameLogs } from "../src/receipt";
import { BREAKER_PROGRAM_ID } from "../src/program-id";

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

// SPEC 8.3 (G1): log lines count only from inside Breaker's own invocation.
const B = BREAKER_PROGRAM_ID;
const OTHER = "Stake11111111111111111111111111111111111111";
const fakeTrip = [
  "Program log: breaker: trip before ec=1 mm=1 base_lots=500 mark_ticks=1 order_lots=200 min_fill=200 limit_ticks=1",
  "Program log: breaker: tripped after ec=9 mm=1 base_lots=300",
];

test("frame logs: the real trip's lines are inside Breaker's top-level frame, Phoenix's and Hawkeye's are not", () => {
  const own = programFrameLogs(fixture.logs, B, 0);
  expect(own.every((l) => l.startsWith("Program log: breaker: "))).toBe(true);
  expect(own.length).toBe(2);
  expect(parseBreakerLogs(own)).toEqual(parseBreakerLogs(fixture.logs));
});

test("frame logs: another program's top-level instruction logging Breaker-looking lines is not Breaker's", () => {
  const logs = [`Program ${OTHER} invoke [1]`, ...fakeTrip, `Program ${OTHER} success`, `Program ${B} invoke [1]`, "Program log: breaker: disarmed", `Program ${B} success`];
  expect(programFrameLogs(logs, B, 0)).toEqual([]);
  expect(programFrameLogs(logs, B, 1)).toEqual(["Program log: breaker: disarmed"]);
  expect(parseBreakerLogs(programFrameLogs(logs, B, 1))).toEqual({ kind: "disarm" });
  // Breaker first, the other program after it: the later frame is not read either.
  const after = [`Program ${B} invoke [1]`, "Program log: breaker: disarmed", `Program ${B} success`, `Program ${OTHER} invoke [1]`, ...fakeTrip, `Program ${OTHER} success`];
  expect(programFrameLogs(after, B, 0)).toEqual(["Program log: breaker: disarmed"]);
});

test("frame logs: lines a CPI target writes while Breaker runs are not Breaker's", () => {
  const logs = [`Program ${B} invoke [1]`, `Program ${OTHER} invoke [2]`, ...fakeTrip, `Program ${OTHER} success`, "Program log: breaker: disarmed", `Program ${B} success`];
  expect(programFrameLogs(logs, B, 0)).toEqual(["Program log: breaker: disarmed"]);
});

test("frame logs: a failed Breaker frame still gives its error line", () => {
  const logs = [`Program ${B} invoke [1]`, "Program log: breaker: error 7031: buffer above threshold", `Program ${B} consumed 5000 of 200000 compute units`, `Program ${B} failed: custom program error: 0x1b77`];
  expect(parseBreakerLogs(programFrameLogs(logs, B, 0))).toEqual({ kind: "refused", code: 7031, reason: "buffer above threshold" });
});
