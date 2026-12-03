// The guided comparison of the sample account (SPEC.md sections 8.1 and 10):
// the same price path with and without the rule, in three steps. All values
// come from packages/core's model; nothing here is typed in by hand.

import { comparison, DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS, DEMO_STOPS } from "../../packages/core/src/demo";
import { crossing, evaluate, tripPoint, withRule } from "../../packages/core/src/stress";
import { demoLegs, moveLabel, stopRows, type StopRow } from "./stress-view";

const ratio = (n: number) => n.toFixed(2) + "×";
const dollar = (n: number) => "$" + n.toFixed(2);
const paired = DEMO_SCENARIOS[0]!;
const rule = { symbol: DEMO_RULE.symbol, maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const SOL_UNITS = DEMO_ACCOUNT.positions.find((p) => p.symbol === "SOL")!.units;
const NVDA_UNITS = DEMO_ACCOUNT.positions.find((p) => p.symbol === "NVDA")!.units;

export interface Side {
  value: string;
  text: string;
  buffer: number;
}

export interface CompareStep {
  id: "start" | "sale" | "outcome";
  label: "Start" | "Sale" | "Outcome";
  heading: string;
  /** "SOL −6.4% / NVDA −4.6%" */
  context: string;
  sol: number;
  without: Side;
  with: Side;
  sentence: string;
  /** What a value below 1.00× on the dashed line means; outcome only. */
  calc: string;
  stops: StopRow[];
}

export function compareSteps(): CompareStep[] {
  const [start, sale, outcome] = comparison();
  const fill = withRule(DEMO_ACCOUNT, paired, sale!.sol, rule, sale!.sol, DEMO_RULE_OPTIONS)!;
  const sold = `${sale!.soldUnits} of ${SOL_UNITS} SOL`;
  const ctx = (sol: number, nvda: number) => `SOL ${moveLabel(sol)} / NVDA ${moveLabel(nvda)}`;
  const stops = (s: number) => stopRows(demoLegs(), paired, s, false);
  const nvdaStopAtSol = DEMO_STOPS.NVDA / paired.factors.NVDA!;
  const liqText = (b: number) => (b <= 1 ? "Liquidation threshold crossed" : "Above liquidation");
  return [
    {
      id: "start",
      label: "Start",
      heading: "Two positions share one account",
      context: ctx(start!.sol, start!.nvda),
      sol: start!.sol,
      without: { value: ratio(start!.without), text: "Starting buffer", buffer: start!.without },
      with: { value: ratio(start!.with), text: "Starting buffer", buffer: start!.with },
      sentence: `Both runs start in the same account: ${NVDA_UNITS} NVDA and ${SOL_UNITS} SOL long, ${DEMO_ACCOUNT.ec.toLocaleString("en-US")} USDC collateral. Then both markets fall, NVDA by 5/7 of SOL's move.`,
      calc: "",
      stops: stops(start!.sol),
    },
    {
      id: "sale",
      label: "Sale",
      heading: `Sold ${sold}`,
      context: ctx(sale!.sol, sale!.nvda),
      sol: sale!.sol,
      without: { value: ratio(sale!.without), text: "Below the trigger, nothing sold", buffer: sale!.without },
      with: { value: ratio(sale!.with), text: `After selling ${sold}`, buffer: sale!.with },
      sentence: `At SOL ${moveLabel(sale!.sol)} the buffer falls below ${ratio(DEMO_RULE.threshold)}. The rule sells ${sold} once, at ${dollar(fill.fillPrice)} (99.8% of the mark) with a ${dollar(fill.fee)} fee. The ${NVDA_UNITS} NVDA stay open.`,
      calc: "",
      stops: stops(sale!.sol),
    },
    {
      id: "outcome",
      label: "Outcome",
      heading: "Without Breaker, the account reaches liquidation before either stop",
      context: ctx(outcome!.sol, outcome!.nvda),
      sol: outcome!.sol,
      without: { value: ratio(outcome!.without), text: liqText(outcome!.without), buffer: outcome!.without },
      with: { value: ratio(outcome!.with), text: outcome!.with > 1 ? "Above liquidation after the sale" : "Liquidation threshold crossed", buffer: outcome!.with },
      sentence: `Neither stop level is reached. With the rule it reaches the liquidation level at SOL ${moveLabel(outcome!.withLiquidationAt!)} (NVDA ${moveLabel(outcome!.withLiquidationAt! * paired.factors.NVDA!)}), without it at SOL ${moveLabel(outcome!.withoutLiquidationAt!)}. NVDA's stop level, at SOL ${moveLabel(nvdaStopAtSol)}, comes before that point. The rule buys room; it does not rule out liquidation.`,
      calc: `${ratio(outcome!.without)} is a calculated continuation with unchanged positions. The dashed line ends at 1.00×, where the account can be liquidated.`,
      stops: stops(outcome!.sol),
    },
  ];
}

export interface Point {
  s: number;
  b: number;
}

/** Both lines up to SOL −upTo%: together until the sale, the dashed one ends at 1.00×. */
export function compareSeries(upTo: number): { without: Point[]; withRule: Point[]; saleAt: number } {
  const saleAt = comparison()[1]!.sol;
  const liq = crossing(DEMO_ACCOUNT, paired, 1, 50) ?? Infinity;
  const grid: number[] = [];
  for (let k = 0; k / 10 < upTo - 1e-9; k++) grid.push(k / 10);
  grid.push(upTo);
  const base = (s: number) => evaluate(DEMO_ACCOUNT, paired, s).buffer;
  const without: Point[] = [];
  for (const s of grid) {
    if (s >= liq) {
      without.push({ s: liq, b: 1 });
      break;
    }
    without.push({ s, b: base(s) });
  }
  const withPts: Point[] = [];
  for (const s of grid) {
    if (s < saleAt - 1e-9) withPts.push({ s, b: base(s) });
    else if (Math.abs(s - saleAt) < 1e-9) {
      withPts.push({ s, b: base(s) });
      withPts.push({ s, b: withRule(DEMO_ACCOUNT, paired, s, rule, saleAt, DEMO_RULE_OPTIONS)!.bufferAfterTrip });
    } else withPts.push({ s, b: withRule(DEMO_ACCOUNT, paired, s, rule, saleAt, DEMO_RULE_OPTIONS)!.buffer });
  }
  return { without, withRule: withPts, saleAt };
}

/** The separate test: NVDA at its stop level, SOL unchanged (SPEC 8.1). A state of its own, with this path's values. */
export function nvdaAtStop(): { stops: StopRow[]; buffer: number; sentence: string; context: string; heading: string; without: Side; with: Side; chart: false } {
  const sc = DEMO_SCENARIOS.find((s) => s.id === "NVDA")!;
  const s = DEMO_STOPS.NVDA;
  const without = evaluate(DEMO_ACCOUNT, sc, s).buffer;
  const tripAt = tripPoint(DEMO_ACCOUNT, sc, rule, DEMO_RULE_OPTIONS.step);
  const w = tripAt !== null && tripAt <= s ? withRule(DEMO_ACCOUNT, sc, s, rule, tripAt, DEMO_RULE_OPTIONS) : null;
  const below = (b: number) => (b <= 1 ? "Liquidation threshold crossed" : b < DEMO_RULE.threshold ? "Below the trigger, nothing sold" : "Above the trigger");
  return {
    stops: stopRows(demoLegs(), sc, s, false),
    buffer: without,
    sentence: `NVDA reaches its stop level at ${moveLabel(s)}; SOL's stop is not reached. A reached level is not a fill: the model does not simulate stop fills.`,
    context: `NVDA ${moveLabel(s)} / SOL 0.0% · simulated`,
    heading: "NVDA reaches its stop level; SOL does not",
    without: { value: ratio(without), text: below(without), buffer: without },
    with: w
      ? { value: ratio(w.buffer), text: `After selling ${w.soldUnits} of ${SOL_UNITS} SOL at NVDA ${moveLabel(tripAt!)}`, buffer: w.buffer }
      : { value: ratio(without), text: below(without), buffer: without },
    chart: false,
  };
}
