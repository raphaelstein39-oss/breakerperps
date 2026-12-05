// Phoenix's liquidation fee (SPEC 8.1 and 9, draft 21; REPORT-H6 H35, REPORT-H7
// task 5). The rate is the market's override if one is set, otherwise the global
// default (rise-public 930d600: rust/accounts/src/global_config.rs line 249,
// rust/accounts/src/perp_asset_map/metadata.rs lines 75, 76 and 125). The values
// come only from programs/breaker/examples/mainnet_facts.rs (read-only; run by the
// owner until 3 December, on 5 December by the agent over Solana's public RPC, H96)
// and recorded in docs/MAINNET-FACTS.md with slot and date;
// test/liquidation-fee-facts.test.ts checks that this constant is what that file
// records. The values can change on chain, so the app names a rate only with the
// date it was read and only for markets that were read.

export interface LiquidationFee {
  /** UTC date of the read, YYYY-MM-DD. */
  readOn: string;
  /** UTC time of the read, "HH:MM UTC". */
  readAt: string;
  /** Slot of the global configuration read. */
  configSlot: number;
  /** Slot of the perp asset map read. */
  mapSlot: number;
  /** Effective rate in basis points of the liquidated value, per market read. */
  bps: Record<string, number>;
  /**
   * H96 (SPEC 8.1 and 9, draft 32): the haircut on a transfer to Phoenix's backstop, the four
   * `transfer_fee_tiers` rates in basis points from the smallest size tier up, per market read.
   */
  haircutTiersBps: Record<string, number[]>;
}

/** docs/MAINNET-FACTS.md, "Liquidation fee" (global default 0 bps, no market override) and "Transfer fee tiers". */
export const LIQUIDATION_FEE: LiquidationFee | null = {
  readOn: "2026-12-05",
  readAt: "00:24 UTC",
  configSlot: 477573984,
  mapSlot: 477573985,
  bps: { SOL: 0, BTC: 0, ETH: 0, NVDA: 0 },
  haircutTiersBps: { SOL: [100, 200, 300, 400], BTC: [100, 200, 300, 400], ETH: [100, 200, 300, 400], NVDA: [100, 200, 300, 400] },
};

export interface LiquidationFeeRate {
  bps: number;
  /** "0%", "2.5%". */
  percent: string;
  /** "3 December 2026" (UTC). */
  readOn: string;
  /** The account's markets the rate holds for. */
  markets: string[];
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The one rate the app names for an account's markets, in percent, with the
 * date it was read. None if nothing was read, if any of the markets was not
 * read, or if their rates differ: the sentence has room for one rate only.
 */
export function liquidationFeeRate(f: LiquidationFee | null, markets: string[]): LiquidationFeeRate | null {
  if (!f || markets.length === 0) return null;
  const rates = markets.map((m) => f.bps[m]);
  if (rates.some((r) => r === undefined)) return null;
  const bps = rates[0]!;
  if (rates.some((r) => r !== bps)) return null;
  const [y, m, d] = f.readOn.split("-").map(Number) as [number, number, number];
  return { bps, percent: `${Number((bps / 100).toFixed(2))}%`, readOn: `${d} ${MONTHS[m - 1]} ${y}`, markets: [...markets] };
}

export interface LiquidationCharges {
  /** The market-order fee, if read and the same for every market of the account. */
  fee: { bps: number; percent: string } | null;
  /** The haircut's lowest and highest tier, if read and the same schedule for every market of the account. */
  haircut: { lowBps: number; highBps: number; low: string; high: string } | null;
  /** "5 December 2026" (UTC), the date of the read; null if nothing is named. */
  readOn: string | null;
}

const pct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;

/**
 * H96 (SPEC 8.1 and 9, draft 32): what Phoenix charges in a liquidation, for the account's markets.
 * A value that was not read for every market, or differs between them, is not named.
 */
export function liquidationCharges(f: LiquidationFee | null, markets: string[]): LiquidationCharges {
  const rate = liquidationFeeRate(f, markets);
  const fee = rate ? { bps: rate.bps, percent: rate.percent } : null;
  let haircut: LiquidationCharges["haircut"] = null;
  if (f && markets.length > 0) {
    const schedules = markets.map((m) => f.haircutTiersBps[m]);
    const first = schedules[0];
    if (first && first.length > 0 && schedules.every((t) => t !== undefined && t.length === first.length && t.every((x, k) => x === first[k]))) {
      const lowBps = Math.min(...first);
      const highBps = Math.max(...first);
      haircut = { lowBps, highBps, low: pct(lowBps), high: pct(highBps) };
    }
  }
  let readOn: string | null = null;
  if (f && (fee || haircut)) {
    const [y, m, d] = f.readOn.split("-").map(Number) as [number, number, number];
    readOn = `${d} ${MONTHS[m - 1]} ${y}`;
  }
  return { fee, haircut, readOn };
}
