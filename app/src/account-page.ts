// The Account page's blocks of the app layout (Auftrag H25, SPEC 8b "Account page", owner decision 6 December,
// draft 39; pictures in design/app-2026-12-06/). Functions of their input only. Every value comes from the model
// in packages/core: the levels from the stress test's finding (stressFinding), the sale and the difference from
// the comparison's own data (comparison), so the Account page and the comparison show the same values.

import { comparison, DEMO_RULE } from "../../packages/core/src/demo";
import type { Scenario } from "../../packages/core/src/stress";
import type { EventKind, StressEvent } from "./findings";
import { esc, keep, money, ratio } from "./html";
import { moveLabel, moveSubject } from "./stress-view";

const factor = (sc: Scenario) => sc.factors[sc.primary] ?? 1;
const moving = (sc: Scenario) => Object.keys(sc.factors).filter((k) => (sc.factors[k] ?? 0) !== 0);

/** The levels card's title: the sample's scenario in words ("As SOL and NVDA fall"); a loaded account's scenario name and "simulated". */
export function levelsTitle(sc: Scenario, demo: boolean): string {
  if (!demo) return `${sc.label}, simulated`;
  const m = moving(sc);
  const verb = (one: boolean) => (factor(sc) < 0 ? (one ? "rises" : "rise") : one ? "falls" : "fall");
  return m.length > 1 ? `As ${m.join(" and ")} ${verb(false)}` : `As ${sc.primary} ${verb(true)}`;
}

/** What the ⓘ at the levels card and at the chart says: the scenario, and that it is simulated. */
export function scenarioInfo(sc: Scenario, demo: boolean): string {
  if (demo) {
    if (sc.id === "paired") return "Both markets fall: NVDA moves 5/7 as much as SOL. Simulated.";
    const other = moving(sc).length === 1 ? ["SOL", "NVDA"].find((s) => s !== sc.primary) : undefined;
    return `${sc.label}: ${other ? `${other} stays where it is` : "the markets move"}. Simulated.`;
  }
  if (sc.id === "fall" || sc.id === "rise") return `${sc.label}: every market moves by the same percentage. Simulated.`;
  return `${sc.label}: only ${sc.primary} moves. Simulated.`;
}

/** The label above the levels' values: the move they are measured in ("SOL move", "Markets move"). */
export function moveName(sc: Scenario): string {
  const s = moveSubject(sc);
  return `${s === "markets" ? "Markets" : s} move`;
}

export interface LevelRow {
  n: number;
  kind: EventKind;
  name: string;
  at: string;
  note?: string;
}

/** One row per event of the stress test in the order the events are reached: the liquidation level and each stop. */
export function levelRows(events: StressEvent[]): LevelRow[] {
  return events
    .filter((e) => e.kind === "liq" || e.kind === "stop")
    .map((e) => ({ n: e.n, kind: e.kind, name: e.name, at: e.at, ...(e.note ? { note: e.note } : {}) }));
}

/** The row "With Breaker": where Breaker sells and what that does, from the comparison's data. */
export function withBreakerLine(): string {
  const [, sale, outcome] = comparison();
  return `Sells ${sale!.soldUnits} SOL at SOL ${moveLabel(sale!.sol)}; the liquidation level moves to SOL ${moveLabel(outcome!.withLiquidationAt!)}.`;
}

/** A ⓘ button that opens one short text (a popover; below 900 px it stands as a sheet at the bottom, CSS). */
export function infoButton(id: string, label: string, body: string): string {
  return (
    `<button type="button" class="info" popovertarget="${id}" aria-label="${esc(label)}"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path d="M10 9v4.5"/><path d="M10 6.4v.2"/></svg></button>` +
    `<div popover id="${id}" class="infopop"><p>${keep(body)}</p></div>`
  );
}

const STEPS: [string, string, string][] = [
  ["You sign one rule", "On Phoenix: trigger, position, maximum.", "For your Phoenix cross-margin account: a trigger for its buffer, the position to reduce and how much at most."],
  ["Breaker watches the whole account", "Buffer: collateral ÷ maintenance margin.", "Its buffer is the collateral value divided by the maintenance margin of all positions together. Breaker's keeper checks it."],
  ["Below your trigger, it sells once", "One reduce-only order, placed on-chain.", "An on-chain program places one reduce-only order within your limits. If it would not raise the buffer, nothing changes."],
];
const LOCK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/></svg>';

/**
 * "How Breaker works": three numbered steps, each a short title and one line (the short line below 900 px, the
 * long one from 900 px, CSS), and under a thin line, with a lock icon, "It cannot withdraw or open positions."
 */
export const HOW_WORKS =
  `<section class="howworks" aria-labelledby="howworkstitle"><h2 id="howworkstitle">How Breaker works</h2><ol>` +
  STEPS.map(([t, s, l], k) => `<li><span class="hownum" aria-hidden="true">${k + 1}</span><div><b>${t}</b><span class="short">${s}</span><span class="long">${l}</span></div></li>`).join("") +
  `</ol><p class="cannot">${LOCK}It cannot withdraw or open positions.</p></section>`;

/**
 * The card on the pale green of "with the rule" (from 900 px, sample): the rule's trigger, the difference at the
 * end of the comparison's path, what it means, and the link to the comparison. Values are the comparison's.
 */
export function greenCard(): string {
  const [, , o] = comparison();
  const d = Math.round(o!.withEc) - Math.round(o!.withoutEc);
  const state = o!.with > 1 ? "The account is still open there" : "The account with the rule is below the liquidation level there";
  const sentence = `${d >= 0 ? "more" : "less"} collateral value at SOL ${moveLabel(o!.sol)} than without a rule, in this simulation. ${state}, and the liquidation level moves from SOL ${moveLabel(o!.withoutLiquidationAt!)} to SOL ${moveLabel(o!.withLiquidationAt!)}.`;
  return (
    `<section class="greencard" aria-labelledby="greentitle"><h2 id="greentitle">With a rule at ${ratio(DEMO_RULE.threshold)}</h2>` +
    `<p class="greendiff">${d >= 0 ? "+" : "−"}${money(Math.abs(d))}</p><p class="greentext">${keep(sentence)}</p>` +
    `<button type="button" class="linkbtn" id="comparebtn" data-nav="compare">Compare with and without Breaker</button></section>`
  );
}

const SCALE_TOP = 4;
const at = (v: number) => `${Math.round(Math.min(100, Math.max(0, (v / SCALE_TOP) * 100)) * 100) / 100}%`;

/**
 * The scale under "Buffer now" below 900 px: from 0x to 4x, the zone below 1.00x, the trigger as a mark with its
 * label and value ("Proposed trigger" or, for an armed rule, "Your trigger"), the buffer now as a dot (at its end
 * above 4x).
 */
export function bufferScale(now: number, trigger: number, phase: "proposed" | "armed", nowLabel = false): string {
  const labelAt = `${Math.min(80, Math.max(20, (trigger / SCALE_TOP) * 100))}%`;
  // The rule page (SPEC 8b) names the dot "Now" with its value, below the track at the dot (kept clear of the left end's label).
  const nowAt = `${Math.min(88, Math.max(55, (now / SCALE_TOP) * 100))}%`;
  const ends = nowLabel
    ? `<p class="scaleends"><span>Liquidation level 1.00×</span><span class="scalenow" style="left:${nowAt}">Now ${ratio(now)}</span></p>`
    : `<p class="scaleends"><span>Liquidation level 1.00×</span><span>${SCALE_TOP}×</span></p>`;
  return (
    `<div class="scale"><p class="scaletop"><span class="scaletriglabel" style="left:${labelAt}">${phase === "armed" ? "Your" : "Proposed"} trigger ${ratio(trigger)}</span></p>` +
    `<div class="scaletrack"><i class="scalezone" style="width:${at(1)}"></i><i class="scaletrig" style="left:${at(trigger)}"></i><i class="scaledot" style="left:${at(now)}"></i></div>` +
    `${ends}</div>`
  );
}

/** The label of the buffer in "Try a fall": its move, without a rule, simulated. */
export const tryLabel = (sc: Scenario, shock: number): string => `buffer at ${moveSubject(sc)} ${moveLabel(factor(sc) * shock)}, without a rule (simulated)`;
