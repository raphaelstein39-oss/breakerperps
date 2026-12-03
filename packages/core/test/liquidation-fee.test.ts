import { expect, test } from "bun:test";
import { liquidationFeeRate } from "../src/liquidation-fee";

// REPORT-H6 H35: the rate the comparison names (SPEC 8.1, draft 17).

test("the rate the app names: one rate for SOL and NVDA, in percent, or none when they differ", () => {
  expect(liquidationFeeRate({ readOn: "2026-12-03", configSlot: 1, mapSlot: 2, bps: { SOL: 250, NVDA: 250 } })).toEqual({ percent: "2.5%", readOn: "3 December 2026" });
  expect(liquidationFeeRate({ readOn: "2026-12-03", configSlot: 1, mapSlot: 2, bps: { SOL: 100, NVDA: 125 } })).toBeNull();
  expect(liquidationFeeRate(null)).toBeNull();
});
