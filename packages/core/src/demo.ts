// The reference scenario of SPEC.md section 10, used by the sample account
// and its guided comparison. A fixed sample, not an account on chain: every
// number derived from it is simulated.

import { afterSale, crossing, evaluate, tripPoint, withRule, type RuleOptions, type Scenario, type StressAccount } from "./stress";

const NVDA = { symbol: "NVDA", units: 350, mark: 150.84, maintenanceRate: 1 / (2 * 20) };
const SOL = { symbol: "SOL", units: 400, mark: 72.07, maintenanceRate: 1 / (2 * 25) };

export const DEMO_ACCOUNT: StressAccount = {
  ec: 5900,
  mm: [NVDA, SOL].reduce((sum, p) => sum + p.maintenanceRate * p.units * p.mark, 0),
  positions: [SOL, NVDA],
};

/** Stop levels in the sample data, percent below the starting mark: SOL 66.30, NVDA 143.30. */
export const DEMO_STOPS = { SOL: 8, NVDA: 5 } as const;

/** Both markets fall, NVDA by 5/7 of SOL's move; or one market alone. */
export const DEMO_SCENARIOS: Scenario[] = [
  { id: "paired", label: "Both markets fall", primary: "SOL", factors: { SOL: 1, NVDA: 5 / 7 } },
  { id: "SOL", label: "SOL only", primary: "SOL", factors: { SOL: 1 } },
  { id: "NVDA", label: "NVDA only", primary: "NVDA", factors: { NVDA: 1 } },
];

/** The sample rule: below 2.20x, sell up to 200 SOL, minimum fill 160, price limit 1.5%, 7 days. */
export const DEMO_RULE = { symbol: "SOL", threshold: 2.2, maxUnits: 200, minUnits: 160, limitBps: 150, days: 7 };

/** The model checks the trigger in SOL steps of 0.1 percentage points. */
export const DEMO_TRIP_STEP = 0.1;
/** The sale fills at 99.8% of the mark. */
export const DEMO_FILL_DISCOUNT = 0.002;
/** The comparison ends at SOL -6.4%, NVDA -4.6%, where neither stop level is reached. */
export const DEMO_OUTCOME = 6.4;

export const DEMO_RULE_OPTIONS: RuleOptions = { step: DEMO_TRIP_STEP, fillDiscount: DEMO_FILL_DISCOUNT };

export interface ComparisonStep {
  id: "start" | "sale" | "outcome";
  /** SOL and NVDA moves, percent down. */
  sol: number;
  nvda: number;
  without: number;
  with: number;
  withoutEc: number;
  withoutMm: number;
  withEc: number;
  withMm: number;
  soldUnits: number;
  /** SOL move at which each line reaches 1.00x (outcome step only). */
  withoutLiquidationAt?: number;
  withLiquidationAt?: number;
}

/** Start, sale and outcome of the reference scenario, with and without the rule. */
export function comparison(): ComparisonStep[] {
  const sc = DEMO_SCENARIOS[0]!;
  const rule = { symbol: DEMO_RULE.symbol, maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
  const tripAt = tripPoint(DEMO_ACCOUNT, sc, rule, DEMO_TRIP_STEP)!;
  const nvda = (s: number) => s * sc.factors.NVDA!;
  const start = evaluate(DEMO_ACCOUNT, sc, 0);
  const atTrip = evaluate(DEMO_ACCOUNT, sc, tripAt);
  const sale = withRule(DEMO_ACCOUNT, sc, tripAt, rule, tripAt, DEMO_RULE_OPTIONS)!;
  const end = evaluate(DEMO_ACCOUNT, sc, DEMO_OUTCOME);
  const endWith = withRule(DEMO_ACCOUNT, sc, DEMO_OUTCOME, rule, tripAt, DEMO_RULE_OPTIONS)!;
  const saleEc = sale.ec;
  const saleMm = sale.mm;
  return [
    { id: "start", sol: 0, nvda: 0, without: start.buffer, with: start.buffer, withoutEc: start.ec, withoutMm: start.mm, withEc: start.ec, withMm: start.mm, soldUnits: 0 },
    {
      id: "sale",
      sol: tripAt,
      nvda: nvda(tripAt),
      without: atTrip.buffer,
      with: sale.bufferAfterTrip,
      withoutEc: atTrip.ec,
      withoutMm: atTrip.mm,
      withEc: saleEc,
      withMm: saleMm,
      soldUnits: sale.soldUnits,
    },
    {
      id: "outcome",
      sol: DEMO_OUTCOME,
      nvda: nvda(DEMO_OUTCOME),
      without: end.buffer,
      with: endWith.buffer,
      withoutEc: end.ec,
      withoutMm: end.mm,
      withEc: endWith.ec,
      withMm: endWith.mm,
      soldUnits: endWith.soldUnits,
      withoutLiquidationAt: crossing(DEMO_ACCOUNT, sc, 1, 50) ?? undefined,
      withLiquidationAt: crossing(DEMO_ACCOUNT, sc, 1, 50, rule, DEMO_RULE_OPTIONS) ?? undefined,
    },
  ];
}

export interface SaleCost {
  /** Taker fee of the sale, dollars. */
  fee: number;
  /** How much below the mark the sale filled, dollars: units x (mark - fill price). */
  belowMark: number;
  /** The fill price as a share of the mark (0.998). */
  fillOfMark: number;
  /** The lowest sale price the rule accepts, as a share of the mark (1 - price limit). */
  minSaleOfMark: number;
  soldUnits: number;
  /** Collateral value if both markets returned to their starting prices after the sale. */
  backAtStart: { without: number; with: number };
}

/** What the comparison's one sale cost (SPEC 8.1 and 10, draft 17), from the same model as the path. */
export function saleCost(): SaleCost {
  const sc = DEMO_SCENARIOS[0]!;
  const rule = { symbol: DEMO_RULE.symbol, maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
  const tripAt = tripPoint(DEMO_ACCOUNT, sc, rule, DEMO_TRIP_STEP)!;
  const sale = withRule(DEMO_ACCOUNT, sc, tripAt, rule, tripAt, DEMO_RULE_OPTIONS)!;
  return {
    fee: sale.fee,
    belowMark: sale.soldUnits * Math.abs(sale.tripPrice - sale.fillPrice),
    fillOfMark: 1 - DEMO_FILL_DISCOUNT,
    minSaleOfMark: 1 - DEMO_RULE.limitBps / 10_000,
    soldUnits: sale.soldUnits,
    backAtStart: { without: evaluate(DEMO_ACCOUNT, sc, 0).ec, with: afterSale(DEMO_ACCOUNT, sc, 0, rule, tripAt, DEMO_RULE_OPTIONS).ec },
  };
}
