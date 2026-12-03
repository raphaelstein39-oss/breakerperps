// Phoenix's liquidation fee (SPEC 9, draft 17; REPORT-H6 H35). The rate is the
// market's override if one is set, otherwise the global default (rise-public
// 930d600: rust/accounts/src/global_config.rs line 249,
// rust/accounts/src/perp_asset_map/metadata.rs lines 75, 76 and 125). The
// values come only from programs/breaker/examples/mainnet_facts.rs, recorded in
// docs/MAINNET-FACTS.md with slot and date; test/liquidation-fee.test.ts checks
// that this constant is what that file records.
//
// null: the mainnet read has not run yet. Then the app names no rate.

export interface LiquidationFee {
  /** UTC date of the read, YYYY-MM-DD. */
  readOn: string;
  /** Slot of the global configuration read. */
  configSlot: number;
  /** Slot of the perp asset map read. */
  mapSlot: number;
  /** Effective rate in basis points of the liquidated value. */
  bps: { SOL: number; NVDA: number };
}

export const LIQUIDATION_FEE: LiquidationFee | null = null;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The one rate the comparison names for the sample account (SOL and NVDA), in
 * percent, with the date it was read. None if nothing was read, or if the two
 * markets' rates differ: the sentence has room for one rate only.
 */
export function liquidationFeeRate(f: LiquidationFee | null): { percent: string; readOn: string } | null {
  if (!f || f.bps.SOL !== f.bps.NVDA) return null;
  const [y, m, d] = f.readOn.split("-").map(Number) as [number, number, number];
  const percent = `${Number((f.bps.SOL / 100).toFixed(2))}%`;
  return { percent, readOn: `${d} ${MONTHS[m - 1]} ${y}` };
}
