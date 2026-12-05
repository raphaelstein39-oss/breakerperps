import { expect, test } from "bun:test";
import { DEMO_ACCOUNT } from "../src/demo";
import { LIQUIDATION_FEE, liquidationCharges, liquidationFeeRate, type LiquidationFee } from "../src/liquidation-fee";

// REPORT-H7 task 5 (H45), SPEC 8.1 and 9 (draft 21): the comparison names
// Phoenix's liquidation fee rate with the date it was read, only if the rate was
// read for every market in the account; one rate only.

const TIERS = [100, 200, 300, 400];
const read = (bps: Record<string, number>, haircutTiersBps: Record<string, number[]> = {}): LiquidationFee => ({ readOn: "2026-12-03", readAt: "23:47 UTC", configSlot: 1, mapSlot: 2, bps, haircutTiersBps });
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

test("H45/H96: the read in core names 0% for the sample account, with the read's date", () => {
  expect(liquidationFeeRate(LIQUIDATION_FEE, sample)).toEqual({ bps: 0, percent: "0%", readOn: "5 December 2026", markets: ["SOL", "NVDA"] });
});

// H96 (SPEC 8.1 and 9, draft 32): the haircut on a transfer to the backstop, lowest and highest tier.
test("H96: both values for the sample, read for every market", () => {
  expect(liquidationCharges(read({ SOL: 0, NVDA: 0 }, { SOL: TIERS, NVDA: TIERS }), sample)).toEqual({
    fee: { bps: 0, percent: "0%" },
    haircut: { lowBps: 100, highBps: 400, low: "1%", high: "4%" },
    readOn: "3 December 2026",
  });
});

test("H96: a haircut schedule not read for every market, or different between them, is not named", () => {
  expect(liquidationCharges(read({ SOL: 0, NVDA: 0 }, { SOL: TIERS }), sample).haircut).toBeNull();
  expect(liquidationCharges(read({ SOL: 0, NVDA: 0 }, { SOL: TIERS, NVDA: [100, 200, 300, 500] }), sample).haircut).toBeNull();
  expect(liquidationCharges(read({ SOL: 0, NVDA: 0 }, { SOL: TIERS, NVDA: [100, 200, 300] }), sample).haircut).toBeNull();
  expect(liquidationCharges(read({ SOL: 0, NVDA: 0 }, { SOL: [], NVDA: [] }), sample).haircut).toBeNull();
  // The fee stays named; the date stays because one value is named.
  expect(liquidationCharges(read({ SOL: 0, NVDA: 0 }, { SOL: TIERS }), sample)).toMatchObject({ fee: { bps: 0 }, readOn: "3 December 2026" });
});

test("H96: nothing named, no date", () => {
  expect(liquidationCharges(read({ SOL: 0 }, { SOL: TIERS }), sample)).toEqual({ fee: null, haircut: null, readOn: null });
  expect(liquidationCharges(null, sample)).toEqual({ fee: null, haircut: null, readOn: null });
  expect(liquidationCharges(read({ SOL: 0 }, { SOL: TIERS }), [])).toEqual({ fee: null, haircut: null, readOn: null });
});

test("H96: the read in core names 1% to 4% for the sample account", () => {
  expect(liquidationCharges(LIQUIDATION_FEE, sample).haircut).toEqual({ lowBps: 100, highBps: 400, low: "1%", high: "4%" });
});
