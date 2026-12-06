// The stress test's finding and its events (REPORT-H5 H20, SPEC 8.1 draft
// 15). Every value comes from the functions the chart samples for its lines:
// evaluate (the line without the rule), tripPoint and withRule (the line with
// it) and crossing (where a line meets 1.00×). Nothing here is a second model.
// A stop event is where the scenario's price of the stop's market meets the
// stop level: the same price formula as the stop table (stopRows).

import { crossing, evaluate, tripPoint, withRule, type RuleOptions, type RuleSketch, type Scenario, type StressAccount } from "../../packages/core/src/stress";
import { stopReached, type Leg } from "./account";
import { fmtUnits, ratio } from "./html";
import { moveLabel, moveSubject, nearestStop } from "./stress-view";

export interface FindingInput {
  account: StressAccount;
  scenario: Scenario;
  legs: Leg[];
  /** The slider's end: events beyond it are not on the chart. */
  max: number;
  /** The rule the chart's second line assumes, or null if there is none to draw. */
  rule: RuleSketch | null;
  /** "Show the effect of the proposed rule". */
  ruleOn: boolean;
  opts: RuleOptions;
  /**
   * H137 (SPEC 8b "With an armed rule", draft 43): the rule is the account's armed rule on chain, so the sentence on
   * its effect speaks of "your armed rule" ("With your armed rule, the liquidation level moves from ..."). The events
   * are the same either way.
   */
  armed?: boolean;
}

export type EventKind = "liq" | "stop" | "sale" | "liqWith";
export interface StressEvent {
  /** The number on the list and on the chart, in order along the path. */
  n: number;
  kind: EventKind;
  /** Slider value (the scenario's move, before the primary market's factor). */
  s: number;
  /** Buffer where the chart puts the marker; a stop's marker sits on the axis. */
  b: number;
  /** The slider value as shown: "SOL −6.2%". */
  at: string;
  text: string;
  /**
   * H25 (SPEC 8b): the event's name for the levels card and the legend below the chart ("Liquidation level",
   * "NVDA stop $143.30") and, for a stop, what the list says beside it (SPEC 8.1): how many percentage points
   * after the liquidation level, or "at about the same point as the liquidation level". The same values as `text`.
   */
  name: string;
  note?: string;
  symbol?: string;
}

export interface Finding {
  sentence: string;
  events: StressEvent[];
  /** Where the line without the rule reaches 1.00× within the range, or null. */
  liq: number | null;
  /** The same for the line with the rule (only with its effect on). */
  liqWith: number | null;
  /** Positions with a stop in the account data: the stop table counts the same set. */
  stopsInAccount: number;
}
// H108 (SPEC 8.1, draft 34): the sentence on places below the finding (H32) is gone; the numbered events give them.

const ORDER: Record<EventKind, number> = { sale: 0, liq: 1, stop: 2, liqWith: 3 };
const dollar = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Points between two moves as the page shows them (one decimal each): 7.04 and 6.16 show as 7.0 and 6.2, so "0.8". */
export function pointsBetween(later: number, earlier: number): string {
  const shown = (v: number) => Number(Math.abs(v).toFixed(1));
  return (shown(later) - shown(earlier)).toFixed(1);
}

/** The slider value at which a position's nearest stop is reached along the scenario's path, or null. */
function stopAt(l: Leg, scenario: Scenario): number | null {
  const stop = nearestStop(l);
  const f = scenario.factors[l.symbol] ?? 0;
  if (!stop || f === 0 || l.mark <= 0) return null;
  // price(s) = mark * (1 - f * s / 100), as in stopRows.
  const s = Math.max(0, ((1 - stop.triggerPrice / l.mark) * 100) / f);
  return stopReached(stop, l.side, l.mark * (1 - (f * (s + 1e-9)) / 100)) ? s : null;
}

export function stressFinding(i: FindingInput): Finding {
  const { account, scenario, legs, max, rule, ruleOn, opts } = i;
  const it = i.armed ? "your armed rule" : "the rule";
  const It = i.armed ? "Your armed rule" : "The rule";
  const f = scenario.factors[scenario.primary] ?? 1;
  const at = (s: number) => `${moveSubject(scenario)} ${moveLabel(f * s)}`;
  const withStops = legs.filter((l) => nearestStop(l));
  const stopsInAccount = withStops.length;
  const rises = evaluate(account, scenario, 1).buffer > evaluate(account, scenario, 0).buffer;
  if (rises) return { sentence: "In this scenario the buffer rises, so the account does not reach the liquidation level.", events: [], liq: null, liqWith: null, stopsInAccount };

  const liq = crossing(account, scenario, 1, max);
  const stops = withStops
    .map((l) => ({ l, s: stopAt(l, scenario) }))
    .filter((x): x is { l: Leg; s: number } => x.s !== null)
    .sort((a, b) => a.s - b.s);
  const effect = ruleOn && rule !== null;
  const tp = effect ? tripPoint(account, scenario, rule, opts.step) : null;
  const acts = tp !== null && tp <= max + 1e-9;
  const liqWith = effect && acts ? crossing(account, scenario, 1, max, rule, opts) : null;

  const events: Omit<StressEvent, "n">[] = [];
  if (liq !== null)
    events.push({
      kind: "liq",
      s: liq,
      b: 1,
      at: at(liq),
      text: effect && acts ? "Liquidation level without the rule. The buffer reaches 1.00×." : "Liquidation level. The buffer reaches 1.00×.",
      name: effect && acts ? "Liquidation level without the rule" : "Liquidation level",
    });
  // The liquidation level the shown line reaches: with the rule's effect, the one with the rule.
  const ref = effect && acts ? liqWith : liq;
  for (const { l, s } of stops.filter((x) => x.s <= max + 1e-9).slice(0, 3)) {
    const stop = nearestStop(l)!;
    const beyond = ref !== null && s > ref;
    const points = beyond ? pointsBetween(f * s, f * ref!) : null;
    const withTheRule = effect && acts ? " with the rule" : "";
    // H52: no difference of 0.0 points. REPORT-H12 task 4 (H65), SPEC 8.1 (draft 27): the same shown
    // value as the liquidation level, on either side of it, reads "at about the same point".
    const same = ref !== null && at(s) === at(ref);
    const note = same ? `at about the same point as the liquidation level${withTheRule}` : beyond ? `${points} percentage points after the liquidation level${withTheRule}` : undefined;
    const text = note ? `${l.symbol} stop at ${dollar(stop.triggerPrice)}, ${note}.` : `${l.symbol} stop at ${dollar(stop.triggerPrice)} is reached.`;
    events.push({ kind: "stop", s, b: 0, at: at(s), text, name: `${l.symbol} stop ${dollar(stop.triggerPrice)}`, ...(note ? { note } : {}), symbol: l.symbol });
  }
  if (effect && acts) {
    const w = withRule(account, scenario, tp, rule, tp, opts)!;
    const before = evaluate(account, scenario, tp).buffer;
    const decimals = legs.find((l) => l.symbol === rule.symbol)?.baseLotsDecimals ?? 4;
    const sells = `Breaker sells ${fmtUnits(w.soldUnits, decimals)} ${rule.symbol}`;
    events.push({ kind: "sale", s: tp, b: w.bufferAfterTrip, at: at(tp), text: `${sells}: buffer ${ratio(before)} to ${ratio(w.bufferAfterTrip)}.`, name: sells, symbol: rule.symbol });
    if (liqWith !== null)
      events.push({ kind: "liqWith", s: liqWith, b: 1, at: at(liqWith), text: `Liquidation level with the rule${liq !== null ? `, instead of ${at(liq)}` : ""}.`, name: "Liquidation level with the rule" });
  }
  const numbered = events.sort((a, b) => a.s - b.s || ORDER[a.kind] - ORDER[b.kind]).map((e, k) => ({ ...e, n: k + 1 }));

  let sentence: string;
  if (ruleOn && rule === null) sentence = `${It} has no position in this account to reduce.`;
  else if (effect && !acts) sentence = `The buffer stays above the trigger of ${ratio(rule.threshold)} up to ${at(max)}, so ${it} does not act in this range.`;
  else if (effect && liq === null) sentence = `${It} acts at ${at(tp!)}; the buffer stays above 1.00× up to ${at(max)} either way.`;
  else if (effect && liqWith === null) sentence = `With ${it}, the account stays above the liquidation level up to ${at(max)}; without it, it reaches the liquidation level at ${at(liq!)}.`;
  else if (effect && Math.abs(liqWith! - liq!) < 1e-9) sentence = `${It} acts at ${at(tp!)}, but the liquidation level stays at ${at(liq!)}.`;
  // REPORT-H14 task 3 (H73), SPEC 8.1 (draft 28): levels that differ but show the same value.
  else if (effect && at(liqWith!) === at(liq!)) sentence = `${It} acts at ${at(tp!)}, but the liquidation level stays at about ${at(liq!)}.`;
  else if (effect) sentence = `With ${it}, the liquidation level moves from ${at(liq!)} to ${at(liqWith!)}.`;
  else if (liq === null) sentence = `The buffer stays above 1.00× up to ${at(max)}, the end of this scenario's range.`;
  else if (stopsInAccount === 0) sentence = `This account has no stops and can be liquidated at ${at(liq)}.`;
  else if (stops.length && stops[0]!.s <= liq)
    sentence =
      at(stops[0]!.s) === at(liq)
        ? `The ${stops[0]!.l.symbol} stop level is reached at about the same point as the liquidation level, at ${at(liq)}.`
        : `The ${stops[0]!.l.symbol} stop level is reached first, at ${at(stops[0]!.s)}, before the liquidation level at ${at(liq)}.`;
  // REPORT-H14 task 1 (H71), SPEC 8.1 (draft 28): a first stop just after the level that shows the same
  // value is "at about the same point" too; only a stop within the slider's range, so the finding never
  // names a stop the events leave out.
  else if (stops.length && stops[0]!.s <= max + 1e-9 && at(stops[0]!.s) === at(liq))
    sentence = `The ${stops[0]!.l.symbol} stop level is reached at about the same point as the liquidation level, at ${at(liq)}.`;
  else
    sentence =
      stopsInAccount === 1
        ? "This account can be liquidated before its stop triggers."
        : stopsInAccount === 2
          ? "This account can be liquidated before either stop triggers."
          : `This account can be liquidated before any of its ${stopsInAccount} stops triggers.`;
  return { sentence, events: numbered, liq, liqWith, stopsInAccount };
}
