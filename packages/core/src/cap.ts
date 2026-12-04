// The price-limit cap from programs/breaker/src/checks.rs slippage_within_cap
// (SPEC.md section 9), in BigInt so it matches the program's u128 math:
// (s_bps * 100 + fee_micro) * 10_000 * L < min(m_bps, 5000) * 1_000_000.

export const TAKER_FEE_MICRO = 350n;
export const MAX_MAINTENANCE_FACTOR_BPS = 5000;
const BPS = 10_000n;
const MICRO = 1_000_000n;
const U16_MAX = 65_535;

/** SPEC.md section 8: the default price limit is 1.5%. */
export const DEFAULT_PRICE_LIMIT_BPS = 150;

export function slippageWithinCap(maxSlippageBps: number, maxLeverage: number | bigint, maintenanceFactorBps: number): boolean {
  const m = BigInt(Math.min(maintenanceFactorBps, MAX_MAINTENANCE_FACTOR_BPS));
  const cost = BigInt(maxSlippageBps) * 100n + TAKER_FEE_MICRO;
  return cost * BPS * BigInt(maxLeverage) < m * MICRO;
}

/** The highest price limit `arm` accepts for this market, or null if none. */
export function highestAcceptedBps(maxLeverage: number | bigint, maintenanceFactorBps: number): number | null {
  if (!slippageWithinCap(0, maxLeverage, maintenanceFactorBps)) return null;
  let lo = 0;
  let hi = U16_MAX;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (slippageWithinCap(mid, maxLeverage, maintenanceFactorBps)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** 1.5%, or the market's cap rounded down to 0.1% where that is lower. */
export function defaultPriceLimitBps(maxLeverage: number | bigint, maintenanceFactorBps: number): number | null {
  const highest = highestAcceptedBps(maxLeverage, maintenanceFactorBps);
  if (highest === null) return null;
  return Math.min(DEFAULT_PRICE_LIMIT_BPS, Math.floor(highest / 10) * 10);
}
