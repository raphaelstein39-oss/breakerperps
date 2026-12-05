// The stress test page (REPORT-H5 H20, SPEC 8.1 draft 15, design/wide/) as
// functions of their input, so main.ts and the measurement's fixture page
// render the same page. No state: main.ts passes what it holds.
//
// Left column: the finding (one sentence, from stressFinding), the chart with
// its numbered events and the checkbox for the rule's effect. Right column:
// buffer now, the scenario controls, positions and stops, the actions.

import { axisTop } from "../../packages/core/src/scenarios";
import { crossing, evaluate, tripPoint, withRule, type RuleOptions, type RuleSketch, type Scenario, type StressAccount } from "../../packages/core/src/stress";
import type { Leg } from "./account";
import { drawChart, sample, type ChartSpec } from "./chart";
import { stressFinding, type Finding, type StressEvent } from "./findings";
import { MOTTO } from "./intro";
import { esc, fmtUnits, keep, money, ratio, ruleAction, usd } from "./html";
import { moveLabel, moveSubject, movesLine, stopRows, stopSentence, triggerChip, type StopRow } from "./stress-view";

export interface StressPageInput {
  kind: "demo" | "account";
  /** An account that can be armed: loaded, and the program deployed (REPORT-H7 task 1). */
  canArm?: boolean;
  /** Which folds the visitor opened below 700 px (REPORT-H15 task 6, H82); closed if left out. */
  folds?: { scenario: boolean; stops: boolean };
  /** The trail above the finding: "Phoenix / <account link>". */
  trail: string;
  /** The heading's action, e.g. the "Load your account" button. */
  action: string;
  snapshot: string;
  footer: string;
  account: StressAccount;
  legs: Leg[];
  scenarios: Scenario[];
  scenario: Scenario;
  /** The window, for the chart's height from 1200 px (H90); left out in tests that draw no chart. */
  viewport?: { width: number; height: number };
  /** The slider's end for this scenario. */
  max: number;
  shock: number;
  ruleOn: boolean;
  /** The rule the effect assumes (the form's draft), or null if it has no position to reduce. */
  rule: RuleSketch | null;
  /** The trigger line: the armed rule's on chain if there is one, else the proposed one. */
  phase: "proposed" | "armed";
  threshold: number;
  opts: RuleOptions;
  /** Where "Buffer now" comes from, in words. */
  nowSource: string;
  /** The vertical marker's label; the comparison names its step (REPORT-H6 H33). */
  vlineLabel?: string;
}

/** H90: the stress chart's height limit from 1200 px, from the window's height only. */
/** H108 (SPEC 8 "First screen", draft 34): minus 440 since the introduction left the first screen (was 560). */
export const chartMaxHeight = (windowHeight: number) => Math.max(320, Math.round(windowHeight) - 440);

export const finding = (i: StressPageInput): Finding =>
  stressFinding({ account: i.account, scenario: i.scenario, legs: i.legs, max: i.max, rule: i.rule, ruleOn: i.ruleOn, opts: i.opts });

const factor = (sc: Scenario) => sc.factors[sc.primary] ?? 1;

/** "Account buffer as SOL falls"; "as markets fall" when every market moves. */
export function chartTitle(sc: Scenario): string {
  const markets = Object.keys(sc.factors).filter((k) => (sc.factors[k] ?? 0) !== 0);
  const up = factor(sc) < 0;
  const all = markets.length > 1 && markets.every((k) => sc.factors[k] === sc.factors[sc.primary]);
  return all ? `Account buffer as markets ${up ? "rise" : "fall"}` : `Account buffer as ${sc.primary} ${up ? "rises" : "falls"}`;
}

export function eventsHtml(events: StressEvent[]): string {
  return events.map((e) => `<li class="ev ${e.kind}"><span class="evnum">${e.n}</span> <span class="evbody"><b>${keep(e.at)}</b> <span class="evtext">${keep(e.text)}</span></span></li>`).join("");
}

/** "0 of 2 stops reached", or that the account data has no stops. */
function stopCount(rows: StopRow[]): string {
  const withStops = rows.filter((r) => r.stopPrice !== null);
  return withStops.length ? `${withStops.filter((r) => r.reached).length} of ${withStops.length} stops reached` : "No stops in the account data";
}

/**
 * The lines the folds show below 700 px (REPORT-H15 task 6, H82; SPEC 8.1 draft 29): "Scenario: both
 * markets fall, SOL −4.2%" and "Positions and stops: 0 of 2 stops reached".
 */
export function scenarioLine(sc: Scenario, shock: number): string {
  const name = /^[A-Z][a-z]/.test(sc.label) ? sc.label[0]!.toLowerCase() + sc.label.slice(1) : sc.label;
  return `Scenario: ${name}, ${moveSubject(sc)} ${moveLabel(factor(sc) * shock)}`;
}
export const stopsLine = (rows: StopRow[]) => `Positions and stops: ${stopCount(rows)}`;

/** A fold line: a button that shows the state and opens what follows it; only below 700 px (CSS). */
export function foldButton(id: string, controls: string, lineId: string, line: string, open: boolean): string {
  return `<button type="button" class="foldbtn" id="${id}" aria-expanded="${open}" aria-controls="${controls}"><span class="foldline" id="${lineId}">${keep(line)}</span><span class="foldmark" aria-hidden="true"></span></button>`;
}

/**
 * The button that opens an own account (H108, SPEC 8 "First visit", line 153, draft 34): "Load your account",
 * with no note beside it; the window it opens says that the page reads an address and that nothing is signed.
 */
export const OPEN_ACCOUNT = '<button class="lightbtn" id="openyouraccount">Load your account</button>';

/** H108 (SPEC 8 "First visit", line 150): below 1200 px a plain link directly below the stress test's buttons (CSS hides it from 1200 px). */
export const HOW_BELOW = '<p class="howbelow"><button type="button" class="howlink" data-howitworks>How it works</button></p>';

/**
 * The page head of the rule and activity pages (main.ts). H99 (SPEC 8 "Said once", line 158, draft 33): for
 * the sample, where the breadcrumb is not shown (below 700 px, CSS), the head carries "Load your account" as
 * on the stress test, so every page of the sample has a way to an own account at every width.
 */
export function headingHtml(name: string, accountLabel: string, demo: boolean, action = "", lede = ""): string {
  const act = action || (demo ? `<div class="narrowopen">${OPEN_ACCOUNT}</div>` : "");
  return `<div class="heading"><div><div class="trail">Phoenix <span>/</span> <button class="accountlink" id="accountlink">${accountLabel}</button></div><h1>${name}</h1>${lede ? `<p class="lede">${esc(lede)}</p>` : ""}</div>${act}</div>`;
}

export function stressPageHtml(i: StressPageInput): string {
  const folds = i.folds ?? { scenario: false, stops: false };
  const f = finding(i);
  const demo = i.kind === "demo";
  const start = evaluate(i.account, i.scenario, 0).buffer;
  const max = i.max;
  // H108 (SPEC 8 "First visit", draft 34): no introduction, no sample line, no sentence on places. For the
  // sample no breadcrumb at any width (H89) and the line directly below the finding; then the buttons and,
  // below 1200 px, the link "How it works". A loaded account keeps its breadcrumb; its button stands beside
  // the heading as before, with the link below it.
  const left =
    `<div class="stressmain"><div class="heading stresshead"><div>${demo ? "" : `<div class="trail">${i.trail}</div>`}<h1 id="finding" class="finding">${keep(f.sentence)}</h1>` +
    // REPORT-H11 task 1 (H54), SPEC 8.1 (draft 25): for the sample account the comparison is the page's
    // main action, directly below the finding and its line, before "Load your account", at every width.
    (demo
      ? `<p class="findingline" id="findingline">${MOTTO}</p><div class="findactions"><button class="darkbtn" id="comparebtn" data-nav="compare">Compare with and without Breaker</button>${i.action}</div>${HOW_BELOW}</div>`
      : `</div><div class="headact">${i.action}${HOW_BELOW}</div>`) +
    `</div>` +
    `<section class="stresspanel" aria-labelledby="charttitle"><div class="charthead"><h2 id="charttitle">${esc(chartTitle(i.scenario))}</h2><label class="effecttoggle"><input type="checkbox" id="ruleeffect" ${i.ruleOn ? "checked" : ""}> Show the effect of the proposed rule</label></div>` +
    `<p class="bufferline">The buffer is the collateral value divided by the maintenance margin.</p><div id="chart"></div>` +
    `<ol class="events" id="events" aria-label="Along this scenario">${eventsHtml(f.events)}</ol>` +
    // REPORT-H6 H28: the line on the dashed part stands below the chart, as on the comparison.
    (f.liq !== null ? `<p class="contline note">The dashed part below 1.00× is a calculated continuation with unchanged positions.</p>` : "") +
    `</section></div>`;
  const now = `<section class="card buffernow" aria-labelledby="nowtitle"><h2 id="nowtitle">Buffer now</h2><div class="nowrow"><b class="valuefit" id="b0">${ratio(start)}</b><p class="nowtext"><span class="nowdef">The collateral value is ${ratio(start).replace("×", "")} times the maintenance margin.</span> <span class="nowliq">At 1.00× the account can be liquidated.</span></p></div>${i.nowSource ? `<p class="note">${esc(i.nowSource)}</p>` : ""}</section>`;
  const scenario =
    `<section class="card scenariocard fold${folds.scenario ? " open" : ""}" aria-labelledby="sctitle"><h2 id="sctitle">Scenario</h2>${foldButton("foldscenario", "scfold", "scline", scenarioLine(i.scenario, i.shock), folds.scenario)}<div class="foldbody" id="scfold"><label class="fieldlabel" for="mode">Direction</label><select id="mode">${i.scenarios.map((s) => `<option value="${esc(s.id)}" ${s.id === i.scenario.id ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select>${i.kind === "demo" && i.scenario.id === "paired" ? '<p class="dirnote note">In this sample NVDA falls 5/7 as far as SOL.</p>' : ""}` +
    `<div class="rangehead"><label for="shock" id="rangelabel"></label><output id="out" for="shock"></output></div><input id="shock" class="range" type="range" min="0" max="${max}" step=".1" value="${i.shock}"><div class="rangeends"><span>0%</span><span>${moveLabel(factor(i.scenario) * max)}</span></div><p class="moves" id="moves"></p></div>` +
    `<div class="inscenario"><span class="inlabel">Buffer in this scenario (simulated)</span><b class="valuefit" id="b1"></b></div><p class="chip" id="chip"></p><p class="verdict" id="verdict"></p><p class="ruleout" id="ruleout" role="status"></p></section>`;
  const stops = `<section class="card stopscard fold${folds.stops ? " open" : ""}" aria-labelledby="stoptitle"><div class="cardhead"><h2 id="stoptitle">Positions and stops</h2><p class="stand" id="stopcount"></p></div>${foldButton("foldstops", "stfold", "stline", stopsLine(stopRows(i.legs, i.scenario, i.shock)), folds.stops)}<div class="foldbody" id="stfold"><div class="tablewrap" role="table" aria-label="Positions and stops"><div class="row thead" role="row"><div role="columnheader">Position</div><div class="mark" role="columnheader">Mark</div><div role="columnheader">In scenario</div><div role="columnheader">Stop</div></div><div id="rows" role="rowgroup"></div></div></div></section>`;
  const actions = `<div class="sideactions"><button class="${demo ? "lightbtn" : "darkbtn"}" data-nav="rule">${ruleAction(i.kind === "account" && !!i.canArm)}</button></div><details class="metrics"><summary>Margin breakdown</summary><dl id="margins"></dl></details>`;
  return `${i.snapshot}<div class="stressgrid${demo ? " sampleopen" : ""}">${left}<aside class="stressside" aria-label="Buffer, scenario and positions">${now}${scenario}${stops}${actions}</aside></div>${i.footer}`;
}

export function stopRowHtml(r: StopRow): string {
  const pct = r.stopPrice === null ? "" : `${Math.abs((1 - r.stopPrice / r.mark) * 100).toFixed(1)}% ${r.stopPrice <= r.mark ? "below" : "above"} mark`;
  const stop = r.stopPrice === null ? `None<span class="second">No stop set</span>` : `${usd(r.stopPrice)}<span class="second">${pct}</span>${r.reached ? `<span class="second reached">Stop level reached</span>` : ""}`;
  // REPORT-H15 task 3 (H79), SPEC 8.1 (draft 29): below 700 px, without column heads, each value carries
  // its label. H86 (draft 31): readable by a screen reader there too, since the column heads are not shown
  // below 700 px; from 700 px the label is not displayed (and so not read) and the column heads say it.
  const label = (t: string) => `<span class="celllabel">${t}</span>`;
  return `<div class="row" role="row"><div role="cell"><strong>${esc(r.symbol)}</strong><span class="second">${r.side === "long" ? "Long" : "Short"} ${fmtUnits(r.units, r.decimals)}</span></div><div class="mark" role="cell">${label("Mark")}<span class="cellvalue">${usd(r.mark)}</span></div><div role="cell">${label("In scenario")}<span class="cellvalue"><b>${usd(r.price)}</b><span class="second">${r.move}</span></span></div><div class="cell-stop" role="cell">${label("Stop")}<span class="cellvalue">${stop}</span></div></div>`;
}

/** Fills the values that follow the slider and draws the chart. */
export function refreshStressPage(i: StressPageInput, $: (id: string) => HTMLElement | null): void {
  if (!$("b1")) return;
  const sc = i.scenario, acct = i.account, max = i.max, f = factor(sc);
  const at = (s: number) => `${moveSubject(sc)} ${moveLabel(f * s)}`;
  const now = evaluate(acct, sc, i.shock);
  const start = evaluate(acct, sc, 0).buffer;
  $("b1")!.textContent = ratio(now.buffer);
  const rows = stopRows(i.legs, sc, i.shock);
  // H85 (SPEC 8.1, draft 31): the lines beside the chart keep a market with its value too.
  $("verdict")!.innerHTML = keep(stopSentence(rows));
  const chip = triggerChip(now.buffer, i.threshold, i.phase);
  $("chip")!.className = `chip ${chip.tone}`;
  $("chip")!.textContent = chip.text;
  const sketch = i.ruleOn ? i.rule : null;
  const tp = sketch ? tripPoint(acct, sc, sketch, i.opts.step) : null;
  const q = sketch && tp !== null ? withRule(acct, sc, i.shock, sketch, tp, i.opts) : null;
  const decimals = (sym: string) => i.legs.find((l) => l.symbol === sym)?.baseLotsDecimals ?? 4;
  $("ruleout")!.innerHTML = keep(!i.ruleOn
    ? ""
    : !sketch
      ? "With the rule: no position the rule can reduce."
      : q
        ? `With the rule: ${ratio(q.buffer)}, after selling ${fmtUnits(q.soldUnits, decimals(sketch.symbol))} ${sketch.symbol} at ${at(q.tripAt)} (simulated).`
        : tp === null
          ? "With the rule: the buffer does not fall below the trigger in this scenario."
          : `With the rule: Breaker sells at ${at(tp)}; not reached at this point.`);
  $("moves")!.innerHTML = keep(movesLine(i.legs, sc, i.shock));
  const subject = moveSubject(sc);
  $("rangelabel")!.textContent = `${subject === "markets" ? "Markets" : subject} price move`;
  $("out")!.textContent = moveLabel(f * i.shock);
  $("shock")?.setAttribute("aria-valuetext", `${at(i.shock)}, buffer ${ratio(now.buffer)}`);
  $("rows")!.innerHTML = rows.map(stopRowHtml).join("");
  const withStops = rows.filter((r) => r.stopPrice !== null);
  $("stopcount")!.textContent = stopCount(rows);
  // REPORT-H15 task 6 (H82): the fold lines follow the slider.
  const scl = $("scline");
  if (scl) scl.innerHTML = keep(scenarioLine(sc, i.shock));
  const stl = $("stline");
  if (stl) stl.textContent = stopsLine(rows);
  const sim = i.shock > 0 || i.kind === "demo" ? " (simulated)" : " (Hawkeye)";
  $("margins")!.innerHTML = [
    ["Effective collateral", money(now.ec)],
    ["Maintenance margin", money(now.mm)],
    ["Dollar buffer", money(now.ec - now.mm)],
  ]
    .map(([k, v]) => `<div class="pair"><dt>${k}${sim}</dt><dd>${v}</dd></div>`)
    .join("");
  drawChart($("chart"), stressChart(i, finding(i), start, now.buffer, q?.buffer ?? null, tp));
}

/** The chart: the line without the rule (dashed past 1.00×), with the effect the line with the rule, and the events' numbers. */
export function stressChart(i: StressPageInput, fd: Finding, start: number, nowBuffer: number, withBuffer: number | null, tp: number | null): ChartSpec {
  const sc = i.scenario, acct = i.account, max = i.max, f = factor(sc);
  const axis = axisTop(start, i.threshold);
  const base = (s: number) => evaluate(acct, sc, s).buffer;
  const effect = i.ruleOn && i.rule !== null && tp !== null && tp <= max;
  const end = fd.liq ?? max;
  // REPORT-H6 H28: a line ends where the buffer reaches zero.
  const zero = crossing(acct, sc, 0, max) ?? max;
  const lines: ChartSpec["lines"] = [
    { pts: sample(max, base, 0, end, 90), cls: effect ? "l-without" : "l-base", label: effect ? { text: "Without a rule", cls: "t-without" } : undefined },
    { pts: sample(max, base, end, zero, 30), cls: "l-past" },
  ];
  if (effect) {
    const after = (s: number) => withRule(acct, sc, s, i.rule!, tp, i.opts)!.buffer;
    const zeroWith = crossing(acct, sc, 0, max, i.rule!, i.opts) ?? max;
    lines.push({ pts: [{ s: tp, b: base(tp) }, ...sample(max, after, tp, zeroWith, 80)], cls: "l-with", label: { text: "With the rule", cls: "t-with" } });
  }
  const stopEvents = fd.events.filter((e) => e.kind === "stop");
  return {
    max,
    top: axis.top,
    cut: axis.cut ? `Starting buffer ${ratio(start)}, cut off above 12×` : "",
    lines,
    zone: "Below 1.00× Phoenix can liquidate the account",
    hlines: [
      { v: i.threshold, cls: "l-trigger", label: `${i.phase === "armed" ? "Armed" : "Proposed"} trigger ${ratio(i.threshold)}`, lcls: "t-trigger" },
      { v: 1, cls: "l-liq", label: "", lcls: "t-liq" },
    ],
    vline: { s: i.shock, label: i.vlineLabel ?? `Scenario: ${moveSubject(sc)} ${moveLabel(f * i.shock)}` },
    vstops: stopEvents.map((e) => ({ s: e.s, label: `${e.symbol} stop` })),
    markers: fd.events.map((e) => ({ n: e.n, s: e.s, b: e.b, cls: e.kind })),
    dots: [{ s: i.shock, b: nowBuffer, cls: "" }, ...(withBuffer !== null ? [{ s: i.shock, b: withBuffer, cls: "with" }] : [])],
    xTick: (v) => (v === max ? `${moveSubject(sc)} ${moveLabel(f * v)}` : moveLabel(f * v)),
    xLabel: "",
    aria: `Simulated account buffer, ${sc.label.toLowerCase()}; at ${moveSubject(sc)} ${moveLabel(f * i.shock)} the buffer is ${ratio(nowBuffer)}. ${fd.sentence}`,
    tall: true,
    // H90 (SPEC 8 "First screen", draft 31): from 1200 px the height follows the window only, never below 320 px.
    maxH: i.viewport && i.viewport.width >= 1200 ? chartMaxHeight(i.viewport.height) : undefined,
  };
}
