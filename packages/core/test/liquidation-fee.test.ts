import { expect, test } from "bun:test";
import { DEMO_ACCOUNT } from "../src/demo";
import { LIQUIDATION_FEE, liquidationFeeRate, type LiquidationFee } from "../src/liquidation-fee";

// REPORT-H7 task 5 (H45), SPEC 8.1 and 9 (draft 21): the comparison names
// Phoenix's liquidation fee rate with the date it was read, only if the rate was
// read for every market in the account; one rate only.

const read = (bps: Record<string, number>): LiquidationFee => ({ readOn: "2026-12-03", readAt: "23:47 UTC", configSlot: 1, mapSlot: 2, bps });
const sample = DEMO_ACCOUNT.positions.map((p) => p.symbol);

test("H45: rate 0, read for every market in the account", () => {
  expect(sample).toEqual(["SOL", "NVDA"]);
  expect(liquidationFeeRate(read({ SOL: 0, BTC: 0, ETH: 0, NVDA: 0 }), sample)).toEqual({ bps: 0, percent: "0%", readOn: "3 December 2026", markets: ["SOL", "NVDA"] });
});

test("H45: a rate above 0, in percent", () => {
  expect(liquidationFeeRate(read({ SOL: 250, NVDA: 250 }), sample)).toEqual({ bps: 250, percent: "2.5%", readOn: "3 December 2026", markets: ["SOL", "NVDA"] });
});

test("H45: no rate when one market of the account was not read", () => {
  expect(liquidationFeeRate(read({ SOL: 0, BTC: 0, ETH: 0 }), sample)).toBeNull();
  expect(liquidationFeeRate(read({ SOL: 0, BTC: 0, ETH: 0, NVDA: 0 }), ["SOL", "XRP"])).toBeNull();
  expect(liquidationFeeRate(read({ SOL: 0 }), [])).toBeNull();
  // The only market not read (REPORT-H7 mutant M1: the check for different rates does not catch it).
  expect(liquidationFeeRate(read({ SOL: 0 }), ["XRP"])).toBeNull();
  expect(liquidationFeeRate(null, sample)).toBeNull();
});

test("H45: no rate when the account's markets have different rates", () => {
  expect(liquidationFeeRate(read({ SOL: 100, NVDA: 125 }), sample)).toBeNull();
});

test("H45: the read of 3 December 2026 names 0% for the sample account", () => {
  expect(liquidationFeeRate(LIQUIDATION_FEE, sample)).toEqual({ bps: 0, percent: "0%", readOn: "3 December 2026", markets: ["SOL", "NVDA"] });
});
