import { describe, expect, test } from "bun:test";
import { defaultPriceLimitBps, highestAcceptedBps, slippageWithinCap } from "../src/cap";

// Same cases as programs/breaker/tests/slippage_cap.rs: the app must accept
// exactly what `arm` accepts.
describe("slippageWithinCap mirrors checks::slippage_within_cap", () => {
  test("factor 5000 gives the SPEC table", () => {
    expect(highestAcceptedBps(20, 5000)).toBe(246);
    expect(highestAcceptedBps(25, 5000)).toBe(196);
    expect(highestAcceptedBps(40, 5000)).toBe(121);
  });
  test("factor above 5000 is capped at 5000", () => {
    for (const f of [5001, 6700, 10_000, 65_535]) {
      expect(highestAcceptedBps(20, f)).toBe(246);
      expect(highestAcceptedBps(40, f)).toBe(121);
    }
  });
  test("factor below 5000 tightens the cap", () => {
    expect(highestAcceptedBps(20, 4000)).toBe(196);
    expect(slippageWithinCap(197, 20, 4000)).toBe(false);
    expect(highestAcceptedBps(40, 2500)).toBe(58);
    expect(slippageWithinCap(59, 40, 2500)).toBe(false);
    expect(highestAcceptedBps(20, 4999)).toBe(246);
    expect(highestAcceptedBps(20, 4900)).toBe(241);
  });
  test("fee alone can exceed a tiny factor", () => {
    expect(highestAcceptedBps(20, 10)).toBeNull();
    expect(highestAcceptedBps(20, 0)).toBeNull();
    expect(highestAcceptedBps(1, 0)).toBeNull();
  });
  test("extreme inputs", () => {
    expect(highestAcceptedBps(18446744073709551615n, 65_535)).toBeNull();
    expect(slippageWithinCap(0, 1, 5000)).toBe(true);
    expect(slippageWithinCap(65_535, 1, 5000)).toBe(false);
  });
});

// SPEC.md section 8: default 1.5%, or the cap rounded down to 0.1% where lower.
describe("defaultPriceLimitBps", () => {
  test("mainnet markets", () => {
    expect(defaultPriceLimitBps(40, 5000)).toBe(120); // BTC: 1.2%
    expect(defaultPriceLimitBps(25, 5000)).toBe(150); // SOL, ETH: 1.5%
  });
  test("tighter factors round down from the highest accepted value", () => {
    expect(defaultPriceLimitBps(40, 2500)).toBe(50); // highest 58 -> 0.5%
    expect(defaultPriceLimitBps(20, 4000)).toBe(150); // highest 196 -> 1.5% default
  });
  test("no accepted value gives no default", () => {
    expect(defaultPriceLimitBps(20, 10)).toBeNull();
  });
});
