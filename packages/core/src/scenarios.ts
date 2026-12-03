// Scenarios for a real account (SPEC.md section 8.1): every market falls,
// every market rises, and the largest position moves against the trader.
// All of them are simulated.

import { crossing, evaluate, type Scenario, type StressAccount, type StressPosition } from "./stress";

/** Largest position by notional at the snapshot. */
function largest(positions: StressPosition[]): StressPosition {
  return [...positions].sort((a, b) => Math.abs(b.units * b.mark) - Math.abs(a.units * a.mark))[0]!;
}

export function accountScenarios(positions: StressPosition[]): Scenario[] {
  const big = largest(positions);
  const all = (f: number) => Object.fromEntries(positions.map((p) => [p.symbol, f]));
  const against = big.units > 0 ? 1 : -1;
  return [
    { id: "fall", label: "Markets fall", primary: big.symbol, factors: all(1) },
    { id: "rise", label: "Markets rise", primary: big.symbol, factors: all(-1) },
    { id: "against", label: `${big.symbol} ${against > 0 ? "falls" : "rises"} (largest position)`, primary: big.symbol, factors: { [big.symbol]: against } },
  ];
}

/** Whichever of the first two scenarios lowers the buffer more (the model is linear, so 1% decides). */
export function openingScenario(account: StressAccount, scenarios: Scenario[]): Scenario {
  const [fall, rise] = scenarios;
  if (!rise) return fall!;
  return evaluate(account, rise, 1).buffer < evaluate(account, fall!, 1).buffer ? rise : fall!;
}

/** A plain sentence when the scenario raises the buffer; empty otherwise. */
export function scenarioEffect(account: StressAccount, scenario: Scenario): string {
  return evaluate(account, scenario, 1).buffer > evaluate(account, scenario, 0).buffer ? "In this scenario the buffer rises: the positions gain." : "";
}

/** The move that reaches the liquidation level plus a quarter, at least 9% and at most 50%. */
export function sliderMax(account: StressAccount, scenario: Scenario): number {
  const liq = crossing(account, scenario, 1, 99);
  if (liq === null) return 50;
  return Math.min(50, Math.max(9, Math.ceil(liq * 1.25)));
}

/** The chart's top: follows the starting buffer up to 12x; above that the line is cut off. */
export function axisTop(startBuffer: number, threshold: number): { top: number; cut: boolean } {
  if (startBuffer > 12) return { top: 12, cut: true };
  return { top: Math.min(12, Math.max(3.45, threshold * 1.15, startBuffer * 1.08)), cut: false };
}
