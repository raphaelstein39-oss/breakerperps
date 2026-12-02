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
  soldUnits: number;
  bufferAfterTrip: number;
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
export function tripPoint(account: StressAccount, scenario: Scenario, rule: RuleSketch): number | null {
  return crossing(account, scenario, rule.threshold, SEARCH_MAX);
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
  tripAt: number | null = tripPoint(account, scenario, rule),
): RuleReading | null {
  const leg = account.positions.find((p) => p.symbol === rule.symbol);
  if (!leg || leg.units === 0) return null;
  if (tripAt === null || s < tripAt) return null;
  const at = evaluate(account, scenario, tripAt);
  const tripPrice = at.prices[leg.symbol]!;
  const soldUnits = Math.min(rule.maxUnits, Math.abs(leg.units));
  const ecTrip = at.ec - soldUnits * tripPrice * TAKER_FEE;
  const mmTrip = at.mm - leg.maintenanceRate * soldUnits * tripPrice;
  const after = account.positions.map((p) =>
    p === leg ? { ...p, units: p.units - Math.sign(p.units) * soldUnits } : p,
  );
  const now = prices(account.positions, scenario, s);
  const { ec, mm } = move(ecTrip, mmTrip, after, at.prices, now);
  return { ec, mm, buffer: ratio(ec, mm), prices: now, tripAt, tripPrice, soldUnits, bufferAfterTrip: ratio(ecTrip, mmTrip) };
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
): number | null {
  const tripAt = rule ? tripPoint(account, scenario, rule) : null;
  const buffer = (s: number) =>
    (rule ? withRule(account, scenario, s, rule, tripAt) : null)?.buffer ?? evaluate(account, scenario, s).buffer;
  if (buffer(0) < level) return 0;
  const step = 0.01;
  let prev = 0;
  for (let s = step; s <= maxS + 1e-9; s += step) {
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
): Reading & { before: number; fillPrice: number } {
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
  return { ec, mm, buffer: ratio(ec, mm), prices: at.prices, before: at.buffer, fillPrice };
}
