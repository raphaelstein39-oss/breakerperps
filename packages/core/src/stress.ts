// The read-only stress model (SPEC.md sections 8 to 10). Positions are held
// fixed while prices move; effective collateral and maintenance margin move
// linearly from the snapshot, so the 0% reading is exactly the snapshot's
// EC and MM (Hawkeye). Everything this returns is simulated.

export const TAKER_FEE = 0.00035;
/** Price moves are searched up to this percentage (prices near zero). */
const SEARCH_MAX = 99;

export interface StressPosition {
  symbol: string;
  /** Signed base units: positive long, negative short. */
  units: number;
  /** Mark price in USD at the snapshot. */
  mark: number;
  /** Maintenance margin per unit of notional, e.g. 0.02 at 25x. */
  maintenanceRate: number;
}

export interface StressAccount {
  /** Effective collateral in USD. */
  ec: number;
  /** Maintenance margin in USD. */
  mm: number;
  positions: StressPosition[];
}

/** A price fall of s% in the primary market moves each market by factor x s%. */
export interface Scenario {
  id: string;
  label: string;
  primary: string;
  factors: Record<string, number>;
}

export interface Reading {
  ec: number;
  mm: number;
  buffer: number;
  prices: Record<string, number>;
}

/** What the "With rule" line assumes: one sale at the trip point, at mark plus taker fee (SPEC.md section 10). */
export interface RuleSketch {
  symbol: string;
  maxUnits: number;
  threshold: number;
}

export interface RuleReading extends Reading {
  tripAt: number;
  tripPrice: number;
  /** Price of the one sale: the mark at the trip, less fillDiscount for a long (more for a short). */
  fillPrice: number;
  fee: number;
  soldUnits: number;
  bufferAfterTrip: number;
}

/**
 * How the model places the trip. `step`: the trigger is checked on a grid of
 * this many percentage points (SPEC.md section 10: 0.1); without it, the exact
 * crossing. `fillDiscount`: the sale fills this fraction worse than the mark
 * (section 10: 0.002, 99.8% of the mark); without it, at the mark.
 */
export interface RuleOptions {
  step?: number;
  fillDiscount?: number;
}

const ratio = (ec: number, mm: number) => (mm > 0 ? ec / mm : Number.POSITIVE_INFINITY);

function prices(positions: StressPosition[], scenario: Scenario, s: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of positions) out[p.symbol] = p.mark * (1 - ((scenario.factors[p.symbol] ?? 0) * s) / 100);
  return out;
}

function move(
  ec: number,
  mm: number,
  positions: { symbol: string; units: number; maintenanceRate: number }[],
  from: Record<string, number>,
  to: Record<string, number>,
): { ec: number; mm: number } {
  for (const p of positions) {
    const delta = to[p.symbol]! - from[p.symbol]!;
    ec += p.units * delta;
    mm += p.maintenanceRate * Math.abs(p.units) * delta;
  }
  return { ec, mm };
}

export function evaluate(account: StressAccount, scenario: Scenario, s: number): Reading {
  const start = prices(account.positions, scenario, 0);
  const now = prices(account.positions, scenario, s);
  const { ec, mm } = move(account.ec, account.mm, account.positions, start, now);
  return { ec, mm, buffer: ratio(ec, mm), prices: now };
}

/** The price move at which the rule trips in this scenario, or null if it never does. */
export function tripPoint(account: StressAccount, scenario: Scenario, rule: RuleSketch, step?: number): number | null {
  if (!step) return crossing(account, scenario, rule.threshold, SEARCH_MAX);
  for (let k = 0; k * step <= SEARCH_MAX + 1e-9; k++) {
    const s = Math.round(k * step * 1e6) / 1e6;
    if (evaluate(account, scenario, s).buffer < rule.threshold) return s;
  }
  return null;
}

/**
 * The account with the rule's one sale applied at the trip point, or null
 * before the trip. Pass `tripAt` (from tripPoint) to skip the search.
 */
export function withRule(
  account: StressAccount,
  scenario: Scenario,
  s: number,
  rule: RuleSketch,
  tripAtGiven?: number | null,
  opts: RuleOptions = {},
): RuleReading | null {
  const tripAt = tripAtGiven === undefined ? tripPoint(account, scenario, rule, opts.step) : tripAtGiven;
  const leg = account.positions.find((p) => p.symbol === rule.symbol);
  if (!leg || leg.units === 0) return null;
  if (tripAt === null || s < tripAt) return null;
  return sold(account, scenario, s, rule, tripAt, opts, leg);
}

/**
 * The account after the rule's one sale at `tripAt`, moved on to the price
 * move `s` with the reduced position: the same calculation as withRule, but
 * also for a move back below the trip point (REPORT-H6 H33: both markets
 * return to their starting prices after the sale). Throws if the rule has no
 * position to reduce.
 */
export function afterSale(account: StressAccount, scenario: Scenario, s: number, rule: RuleSketch, tripAt: number, opts: RuleOptions = {}): RuleReading {
  const leg = account.positions.find((p) => p.symbol === rule.symbol);
  if (!leg || leg.units === 0) throw new Error(`no ${rule.symbol} position to reduce`);
  return sold(account, scenario, s, rule, tripAt, opts, leg);
}

function sold(account: StressAccount, scenario: Scenario, s: number, rule: RuleSketch, tripAt: number, opts: RuleOptions, leg: StressPosition): RuleReading {
  const at = evaluate(account, scenario, tripAt);
  const tripPrice = at.prices[leg.symbol]!;
  const soldUnits = Math.min(rule.maxUnits, Math.abs(leg.units));
  const d = opts.fillDiscount ?? 0;
  const fillPrice = leg.units > 0 ? tripPrice * (1 - d) : tripPrice * (1 + d);
  const fee = soldUnits * fillPrice * TAKER_FEE;
  const ecTrip = at.ec - soldUnits * Math.abs(tripPrice - fillPrice) - fee;
  const mmTrip = at.mm - leg.maintenanceRate * soldUnits * tripPrice;
  const after = account.positions.map((p) =>
    p === leg ? { ...p, units: p.units - Math.sign(p.units) * soldUnits } : p,
  );
  const now = prices(account.positions, scenario, s);
  const { ec, mm } = move(ecTrip, mmTrip, after, at.prices, now);
  return { ec, mm, buffer: ratio(ec, mm), prices: now, tripAt, tripPrice, fillPrice, fee, soldUnits, bufferAfterTrip: ratio(ecTrip, mmTrip) };
}

/**
 * The smallest price move in [0, maxS] at which the buffer is below `level`,
 * or null. With a rule, the buffer follows the rule's line after its trip.
 */
export function crossing(
  account: StressAccount,
  scenario: Scenario,
  level: number,
  maxS: number,
  rule?: RuleSketch,
  opts: RuleOptions = {},
): number | null {
  const tripAt = rule ? tripPoint(account, scenario, rule, opts.step) : null;
  const buffer = (s: number) =>
    (rule ? withRule(account, scenario, s, rule, tripAt, opts) : null)?.buffer ?? evaluate(account, scenario, s).buffer;
  return firstBelow(buffer, level, 0, maxS);
}

/** Smallest s in [from, maxS] with f(s) below level, to about 1e-9, or null. */
function firstBelow(f: (s: number) => number, level: number, from: number, maxS: number): number | null {
  const buffer = f;
  if (buffer(from) < level) return from;
  const step = 0.01;
  let prev = from;
  for (let s = from + step; s <= maxS + 1e-9; s += step) {
    if (buffer(s) < level) {
      let lo = prev;
      let hi = s;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (buffer(mid) < level) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    prev = s;
  }
  return null;
}

/**
 * SPEC.md section 8: the buffer after a fill of exactly the minimum quantity
 * at exactly the price limit, at price move s of the scenario.
 */
export function worstAccepted(
  account: StressAccount,
  scenario: Scenario,
  s: number,
  rule: { symbol: string; minUnits: number; limitBps: number },
): Reading & { before: number; fillPrice: number; liquidationAt: number | null } {
  const at = evaluate(account, scenario, s);
  const leg = account.positions.find((p) => p.symbol === rule.symbol);
  if (!leg) throw new Error(`no ${rule.symbol} position`);
  const mark = at.prices[leg.symbol]!;
  const limit = rule.limitBps / 10_000;
  const long = leg.units > 0;
  const fillPrice = long ? mark * (1 - limit) : mark * (1 + limit);
  const q = rule.minUnits;
  const ec = at.ec - q * Math.abs(mark - fillPrice) - q * fillPrice * TAKER_FEE;
  const mm = at.mm - leg.maintenanceRate * q * mark;
  // Continue the same price path with the reduced position.
  const after = account.positions.map((p) => (p === leg ? { ...p, units: p.units - Math.sign(p.units) * q } : p));
  const later = (t: number) => {
    const m = move(ec, mm, after, at.prices, prices(account.positions, scenario, t));
    return ratio(m.ec, m.mm);
  };
  const liquidationAt = firstBelow(later, 1, s, SEARCH_MAX);
  return { ec, mm, buffer: ratio(ec, mm), prices: at.prices, before: at.buffer, fillPrice, liquidationAt };
}
