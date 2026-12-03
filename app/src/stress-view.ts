// What the stress test shows, as plain functions (SPEC.md section 8.1 and
// the design handoff, screen 1): stop rows, the sentence about stops, signed
// moves, the trigger chip, the slider range per scenario, ticker badges.

import { DEMO_ACCOUNT, DEMO_STOPS } from "../../packages/core/src/demo";
import { sliderMax } from "../../packages/core/src/scenarios";
import type { Scenario, StressAccount } from "../../packages/core/src/stress";
import { stopReached, type Leg, type Stop } from "./account";

/** The sample opens at SOL −4.2% in "Both markets fall": 1.69×, below the proposed trigger, no stop reached. */
export const DEMO_OPENING_SHOCK = 4.2;
/** The sample's slider in "Both markets fall" runs to SOL −9% (SPEC 8.1's rule gives 9%, as drawn). */
export const DEMO_SLIDER_MAX = 9;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The sample account's positions with their stops (SPEC.md section 10). SOL first, as in DEMO_ACCOUNT. */
export function demoLegs(): Leg[] {
  return DEMO_ACCOUNT.positions.map((p) => ({
    symbol: p.symbol,
    assetId: p.symbol === "SOL" ? 0 : 39,
    side: "long" as const,
    lots: BigInt(p.units),
    units: p.units,
    baseLotsDecimals: 0,
    mark: p.mark,
    maintenanceRate: p.maintenanceRate,
    notional: p.units * p.mark,
    stops: [{ triggerPrice: p.mark * (1 - DEMO_STOPS[p.symbol as keyof typeof DEMO_STOPS] / 100), status: "active", kind: "stop" }],
    reducible: p.symbol === "SOL",
  }));
}

/** A price move in percent, `down` positive for a fall: "−4.2%", "+3.0%", "0.0%". */
export function moveLabel(down: number): string {
  if (Math.abs(down) < 0.05) return "0.0%";
  return (down > 0 ? "−" : "+") + Math.abs(down).toFixed(1) + "%";
}

/** The stop that a move against the position reaches first: the highest trigger of a long, the lowest of a short. */
export function nearestStop(l: Leg): Stop | null {
  if (l.stops.length === 0) return null;
  return l.stops.reduce((a, b) => (l.side === "long" ? (b.triggerPrice > a.triggerPrice ? b : a) : b.triggerPrice < a.triggerPrice ? b : a));
}

export interface StopRow {
  symbol: string;
  side: "long" | "short";
  units: number;
  decimals: number;
  mark: number;
  price: number;
  move: string;
  stopPrice: number | null;
  stopMove: string;
  reached: boolean;
  status: "Stop not reached" | "Stop level reached" | "No stop set";
}

/** One row per position; by notional, largest first, unless `byNotional` is false. */
export function stopRows(legs: Leg[], scenario: Scenario, shock: number, byNotional = true): StopRow[] {
  const ordered = byNotional ? [...legs].sort((a, b) => b.notional - a.notional) : legs;
  return ordered.map((l) => {
    const down = (scenario.factors[l.symbol] ?? 0) * shock;
    const price = l.mark * (1 - down / 100);
    const stop = nearestStop(l);
    const reached = stop ? stopReached(stop, l.side, price) : false;
    return {
      symbol: l.symbol,
      side: l.side,
      units: Math.abs(l.units),
      decimals: l.baseLotsDecimals,
      mark: l.mark,
      price,
      move: moveLabel(down),
      stopPrice: stop?.triggerPrice ?? null,
      stopMove: stop ? moveLabel((1 - stop.triggerPrice / l.mark) * 100) : "",
      reached,
      status: !stop ? "No stop set" : reached ? "Stop level reached" : "Stop not reached",
    };
  });
}

/** The sentence about stops. A reached level is never called a fill. */
export function stopSentence(rows: StopRow[]): string {
  const withStops = rows.filter((r) => r.stopPrice !== null);
  const n = withStops.length;
  const k = withStops.filter((r) => r.reached).length;
  if (n === 0) return "No position has a stop in the account data.";
  if (k === 0) return n === 2 ? "Neither position reaches its stop." : n === 1 ? "The position does not reach its stop." : `None of the ${n} positions reaches its stop.`;
  if (n === 1) return "The stop level is reached. A reached level is not a fill.";
  return `${k === 1 ? "One" : k} of ${n} stop levels ${k === 1 ? "is" : "are"} reached. A reached level is not a fill.`;
}

/** "NVDA −3.0% / SOL −4.2%": the four largest positions' moves at this point. */
export function movesLine(legs: Leg[], scenario: Scenario, shock: number): string {
  return [...legs]
    .sort((a, b) => b.notional - a.notional)
    .slice(0, 4)
    .map((l) => `${l.symbol} ${moveLabel((scenario.factors[l.symbol] ?? 0) * shock)}`)
    .join(" / ");
}

export function triggerChip(buffer: number, threshold: number, phase: "proposed" | "armed"): { text: string; tone: "liq" | "trigger" | "with" } {
  if (buffer <= 1) return { text: "Liquidation threshold crossed · 1.00×", tone: "liq" };
  const t = `${phase} trigger · ${threshold.toFixed(2)}×`;
  return buffer < threshold ? { text: `Below ${t}`, tone: "trigger" } : { text: `Above ${t}`, tone: "with" };
}

/**
 * The slider's end for this scenario (SPEC 8.1). Owner decision, 3 December
 * (REPORT-H5): the sample follows the same rule, so "Both markets fall" ends at
 * 9% as drawn, "SOL only" at 18% and "NVDA only" at 10%. `sample` is kept so
 * callers state which account they mean.
 */
export function scenarioSlider(account: StressAccount, scenario: Scenario, _sample = false): number {
  return sliderMax(account, scenario);
}

export const clampShock = (shock: number, max: number) => Math.min(Math.max(shock, 0), max);

/** A neutral badge with the ticker's first two letters; no logos. */
export function badge(symbol: string): string {
  return `<span class="badge" aria-hidden="true">${esc(symbol.slice(0, 2))}</span>`;
}

/**
 * The stress test's dark result area: starting buffer, the arrow, the buffer
 * in the scenario (filled into #b1), and the chart slot. `start` is already
 * formatted ("8.74×").
 */
export function stressHero(start: string, demo: boolean): string {
  return `<section class="hero" aria-label="Account buffer"><div class="heroleft"><div class="caption">Account buffer${demo ? " · simulated" : ""}</div><div class="readings"><div class="reading"><b>${start}</b><small>Starting${demo ? "" : " · Hawkeye"}</small></div><span class="to" aria-hidden="true">→</span><div class="reading"><b id="b1"></b><small>In this scenario</small></div></div><p class="verdict" id="verdict"></p><p class="chip" id="chip"></p><p class="effect" id="effect"></p><p class="effect" id="ruleout" role="status"></p></div><div class="plotblock"><div class="caption" style="margin-bottom:6px">Buffer vs. market move</div><div id="chart"></div></div></section>`;
}

/** Sets --chars on a .readings row: the characters of its numbers, so the CSS can size them to fit one row (review H10). */
export function fitReadings(row: Element | null): void {
  if (!(row instanceof HTMLElement)) return;
  let n = 0;
  for (const b of row.querySelectorAll(".reading b")) n += Math.max(4, (b.textContent ?? "").trim().length);
  row.style.setProperty("--chars", String(n));
}
