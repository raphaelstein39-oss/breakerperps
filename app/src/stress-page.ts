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
import { esc, fmtUnits, keep, money, ratio, ruleAction, usd, type RuleWay } from "./html";
import { bufferScale, greenCard, HOW_WORKS, infoButton, levelRows, levelsTitle, moveName, scenarioInfo, tryLabel, withBreakerLine } from "./account-page";
import { moveLabel, moveSubject, movesLine, stopRows, stopSentence, triggerChip, type StopRow } from "./stress-view";
import { RULE_READING, RULE_UNREAD } from "./rule-screen";

export interface StressPageInput {
  kind: "demo" | "account";
  /** An account that can be armed: loaded, and the program deployed (REPORT-H7 task 1). */
  canArm?: boolean;
  /** H152: "none" while a loaded account's deployment is unread: no button to the rule page. */
  ruleWay?: RuleWay;
  /**
   * SPEC 8d: whether a loaded account's rule is read (chain-state.ts ruleReadState). While "reading" or "failed" the
   * place of the button to the rule page holds that state in words; left out on the sample and in older tests.
   */
  ruleRead?: "read" | "reading" | "failed";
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
  /**
   * The trigger line: the armed rule's on chain if there is one, else the proposed one. H137 (SPEC 8b "With an armed
   * rule", draft 43): with "armed", `rule` and `threshold` are the armed rule's own (src/armed-rule.ts) and the page
   * speaks of "your armed rule".
   */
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
  stressFinding({ account: i.account, scenario: i.scenario, legs: i.legs, max: i.max, rule: i.rule, ruleOn: i.ruleOn, opts: i.opts, armed: i.phase === "armed" });

/**
 * H137 (SPEC 8b "With an armed rule", draft 43): the way at the head. With an armed rule "View your rule", which opens
 * the Activity page where the rule stands; else the way to the rule page in section 8's wording rule.
 */
function ruleWay(i: StressPageInput, cls: string): string {
  if (i.phase === "armed") return `<button class="${cls}" data-nav="activity">View your rule</button>`;
  // SPEC 8d: from "Refresh", a confirmed transaction or loading until the rule is read, "Reading the rule…" stands where
  // the button would, and no "Protect with a rule"; after a failed read the sentence of H148. Arming itself is blocked
  // on the rule page (H148); the navigation's entry stays.
  if (i.kind === "account" && i.ruleRead && i.ruleRead !== "read") {
    const place = cls.replace(/darkbtn\s*/, "");
    return `<p class="${place} rulestate" role="status">${esc(i.ruleRead === "reading" ? RULE_READING : RULE_UNREAD)}</p>`;
  }
  // H152 (SPEC 8c): no way to the rule page while a loaded account's deployment is unread.
  if (i.kind === "account" && i.ruleWay === "none") return "";
  return `<button class="${cls}" data-nav="rule">${ruleAction(i.kind === "account" && !!i.canArm)}</button>`;
}

/**
 * H137, owner's answer of 6 December (Auftrag H29): with an armed rule the levels card ends with the row "With Breaker"
 * as text, from the armed rule's own sale and liquidation level (the finding with the rule): where Breaker sells and
 * what that does. It leads nowhere, since a loaded account has no comparison. Left out where the rule does not sell
 * within the range or the line with the rule does not reach the liquidation level there.
 */
export function armedRow(i: StressPageInput): string {
  if (i.phase !== "armed" || !i.rule) return "";
  const on = finding({ ...i, ruleOn: true });
  const sale = on.events.find((e) => e.kind === "sale");
  const liqWith = on.events.find((e) => e.kind === "liqWith");
  if (!sale || !liqWith) return "";
  return `<div class="armedrow"><b>With Breaker</b><span>${keep(`${sale.name.replace(/^Breaker sells/, "Sells")} at ${sale.at}; the liquidation level moves to ${liqWith.at}.`)}</span></div>`;
}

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


/**
 * The page head of the rule and activity pages (main.ts). H99 (SPEC 8 "Said once", line 158, draft 33): for
 * the sample, where the breadcrumb is not shown (below 700 px, CSS), the head carries "Load your account" as
 * on the stress test, so every page of the sample has a way to an own account at every width.
 */
export function headingHtml(name: string, accountLabel: string, demo: boolean, action = "", lede = ""): string {
  const act = action || (demo ? `<div class="narrowopen">${OPEN_ACCOUNT}</div>` : "");
  return `<div class="heading"><div><div class="trail">Phoenix <span>/</span> <button class="accountlink" id="accountlink">${accountLabel}</button></div><h1>${name}</h1>${lede ? `<p class="lede">${esc(lede)}</p>` : ""}</div>${act}</div>`;
}

/**
 * The Account page (Auftrag H25, SPEC 8b "Account page", draft 39; design/app-2026-12-06/). One order in the
 * markup, placed by CSS: below 900 px one column (head; the levels card; "How Breaker works"; the button to the
 * rule page and "Load your account"; "Buffer now" with its scale; "Try a fall"; the chart; "Positions and stops");
 * from 900 px the head with the rule button at its right, the chart card with "Try a fall" in it, "How Breaker
 * works" and, on the sample, the card on the pale green beside it where two columns fit (a content area of about
 * 780 px), else one under the other. The finding and its events are the stress test's without the rule; the chart
 * draws both lines.
 */
export function stressPageHtml(i: StressPageInput): string {
  const folds = i.folds ?? { scenario: false, stops: false };
  const f = finding({ ...i, ruleOn: false });
  const demo = i.kind === "demo";
  const armed = i.phase === "armed";
  // H137: with an armed rule the heading gives that rule's effect; the levels, the legend and the chart's numbers stay
  // the stress test's without the rule.
  const heading = armed ? finding({ ...i, ruleOn: true }).sentence : f.sentence;
  const ruleName = armed ? "your armed rule" : "the proposed rule";
  const sc = i.scenario;
  const start = evaluate(i.account, sc, 0).buffer;
  const max = i.max;
  // Head: the finding as the page heading, the line below it while the sample is on screen; from 900 px the chip
  // "Sample account, simulated" above it and the way to the rule page at its right. A loaded account keeps its
  // breadcrumb.
  const head =
    `<div class="accthead"><div class="headtext">${demo ? '<p class="samplechip">Sample account, simulated</p>' : `<div class="trail">${i.trail}</div>`}` +
    `<h1 id="finding" class="finding">${keep(heading)}</h1>${demo ? `<p class="findingline" id="findingline">${MOTTO}</p>` : ""}</div>` +
    `${ruleWay(i, "darkbtn torule headrule")}</div>`;
  // The levels card (below 900 px): one row per event in the order the events are reached, each with its number,
  // name and move; on the sample the row "With Breaker" leads to the comparison. A stop's note (how many percentage
  // points after the liquidation level, SPEC 8.1) stands in the legend from 900 px; below 900 px it would push the
  // button to the rule page out of the first screen at 390x844 (SPEC 8b "Goal"; REPORT-H25 names the conflict).
  const rows = levelRows(f.events);
  const levels =
    `<section class="levels" aria-labelledby="levelstitle"><div class="levelshead"><h2 id="levelstitle">${esc(levelsTitle(sc, demo))}</h2>${infoButton("levelsinfo", "About this scenario", scenarioInfo(sc, demo))}<span class="levelsmove">${esc(moveName(sc))}</span></div>` +
    (rows.length
      ? `<ol class="levellist">${rows.map((r) => `<li class="level ${r.kind}"><span class="evnum">${r.n}</span><span class="levelname">${esc(r.name)}</span><b class="levelat">${keep(r.at)}</b></li>`).join("")}</ol>`
      : "") +
    (demo ? `<button type="button" class="withbreaker" data-nav="compare"><b>With Breaker</b><span>${keep(withBreakerLine())}</span></button>` : armedRow(i)) +
    `</section>`;
  const side = `<div class="accside">${HOW_WORKS}${demo ? greenCard() : ""}</div>`;
  const phoneActs = `<div class="phoneacts">${ruleWay(i, "darkbtn torule")}${i.action}</div>`;
  // Below 900 px "Buffer now" as a dark card with a scale; from 900 px its value stands in the chart card's head.
  const now =
    `<section class="card buffernow" aria-labelledby="nowtitle"><h2 id="nowtitle">Buffer now</h2><div class="nowrow"><b class="valuefit" id="b0">${ratio(start)}</b></div>` +
    `<p class="nowtext"><span class="nowdef">The collateral value is ${ratio(start).replace("×", "")} times the maintenance margin.</span> <span class="nowliq">At 1.00× the account can be liquidated.</span></p>` +
    `${bufferScale(Number(start.toFixed(2)), i.threshold, i.phase)}${i.nowSource ? `<p class="note">${esc(i.nowSource)}</p>` : ""}</section>`;
  const tryCard =
    `<section class="card scenariocard fold${folds.scenario ? " open" : ""}" aria-labelledby="sctitle"><h2 id="sctitle">Try a fall</h2>${foldButton("foldscenario", "scfold", "scline", scenarioLine(sc, i.shock), folds.scenario)}<div class="foldbody" id="scfold"><label class="fieldlabel" for="mode">Direction</label><select id="mode">${i.scenarios.map((s) => `<option value="${esc(s.id)}" ${s.id === sc.id ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select>${demo && sc.id === "paired" ? '<p class="dirnote note">In this sample NVDA falls 5/7 as far as SOL.</p>' : ""}` +
    `<div class="rangehead"><label for="shock" id="rangelabel"></label><output id="out" for="shock"></output></div><input id="shock" class="range" type="range" min="0" max="${max}" step=".1" value="${i.shock}"><div class="rangeends"><span>0%</span><span>${moveLabel(factor(sc) * max)}</span></div><p class="moves" id="moves"></p></div>` +
    `<div class="inscenario"><b class="valuefit" id="b1"></b><span class="inlabel" id="inlabel">${esc(tryLabel(sc, i.shock))}</span></div><p class="chip" id="chip"></p><p class="verdict" id="verdict"></p></section>`;
  const legend = `<ul class="linelegend" aria-label="Lines in the chart"><li><i class="lg l-without" aria-hidden="true"></i>Without a rule</li><li><i class="lg l-with" aria-hidden="true"></i>With ${ruleName} (trigger ${ratio(i.threshold)})</li></ul>`;
  const chart =
    `<section class="stresspanel chartcard" aria-labelledby="charttitle"><div class="charthead"><div class="charttitles"><h2 id="charttitle">${esc(chartTitle(sc))}</h2><p class="chartcap">Simulated, with and without ${ruleName}</p></div>` +
    `<div class="chartnow"><span class="cnlabel">Buffer now</span> <b>${ratio(start)}</b><small>collateral value ÷ maintenance margin</small></div>${infoButton("chartinfo", "About this scenario", scenarioInfo(sc, demo))}</div>` +
    `<p class="bufferline">The buffer is the collateral value divided by the maintenance margin.</p><div id="chart"></div>` +
    `<ol class="events" id="events" aria-label="Along this scenario">${legendHtml(f.events)}</ol>${i.rule ? legend : ""}` +
    (f.liq !== null ? `<p class="contline note">The dashed part below 1.00× is a calculated continuation with unchanged positions.</p>` : "") +
    (i.nowSource ? `<p class="note nowsource">${esc(i.nowSource)}</p>` : "") +
    `</section>`;
  const stops = `<section class="card stopscard fold${folds.stops ? " open" : ""}" aria-labelledby="stoptitle"><div class="cardhead"><h2 id="stoptitle">Positions and stops</h2><p class="stand" id="stopcount"></p></div>${foldButton("foldstops", "stfold", "stline", stopsLine(stopRows(i.legs, sc, i.shock)), folds.stops)}<div class="foldbody" id="stfold"><div class="tablewrap" role="table" aria-label="Positions and stops"><div class="row thead" role="row"><div role="columnheader">Position</div><div class="mark" role="columnheader">Mark</div><div role="columnheader">In scenario</div><div role="columnheader">Stop</div></div><div id="rows" role="rowgroup"></div></div></div></section>`;
  const metrics = `<details class="metrics"><summary>Margin breakdown</summary><dl id="margins"></dl></details>`;
  return `${i.snapshot}<div class="acct${demo ? " sampleopen" : ""}">${head}${levels}${side}${phoneActs}<div class="acctmain">${now}${tryCard}${chart}</div><div class="acctmore">${stops}${metrics}</div></div>${i.footer}`;
}

/** H25 (SPEC 8b): the numbered legend under the chart from 900 px: each event's number, name and move, and a stop's note. */
export function legendHtml(events: StressEvent[]): string {
  return levelRows(events)
    .map((r) => `<li class="ev ${r.kind}"><span class="evnum">${r.n}</span> <span class="evbody"><b>${esc(r.name)}</b> <span class="evtext">${keep(r.at)}</span>${r.note ? `<small class="evnote">${keep(r.note)}</small>` : ""}</span></li>`)
    .join("");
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
  const inl = $("inlabel");
  if (inl) inl.textContent = tryLabel(sc, i.shock);
  const rows = stopRows(i.legs, sc, i.shock);
  // H85 (SPEC 8.1, draft 31): the lines beside the chart keep a market with its value too.
  $("verdict")!.innerHTML = keep(stopSentence(rows));
  const chip = triggerChip(now.buffer, i.threshold, i.phase);
  $("chip")!.className = `chip ${chip.tone}`;
  $("chip")!.textContent = chip.text;
  // H25 (SPEC 8b): the line with the rule is always drawn; the sentence on it beside the slider is gone (the chart
  // labels the sale and the liquidation level with the rule).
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
  drawChart($("chart"), accountChart(i));
}

/**
 * H25 (SPEC 8b): the Account page's chart. The stress test's chart with both lines at every visit (the line
 * without a rule and the line with the proposed rule), the numbered events of the finding without the rule, no
 * label on the scenario's point, and two labelled points without a number: where Breaker sells, with its quantity
 * and move, and the liquidation level with the rule. Its height is 0.40 of the card's width (the chart's width and
 * the card's 24 px padding on each side). The comparison's chart (compareChart) is not this one.
 */
export function accountChart(i: StressPageInput): ChartSpec {
  const sc = i.scenario, acct = i.account;
  const off = finding({ ...i, ruleOn: false });
  const on = finding({ ...i, ruleOn: true });
  const start = evaluate(acct, sc, 0).buffer;
  const now = evaluate(acct, sc, i.shock).buffer;
  const tp = i.rule ? tripPoint(acct, sc, i.rule, i.opts.step) : null;
  const q = i.rule && tp !== null ? withRule(acct, sc, i.shock, i.rule, tp, i.opts) : null;
  const base = stressChart({ ...i, ruleOn: true }, off, start, now, q?.buffer ?? null, tp);
  const sale = on.events.find((e) => e.kind === "sale");
  const liqWith = on.events.find((e) => e.kind === "liqWith");
  const notes: NonNullable<ChartSpec["notes"]> = [];
  if (sale) notes.push({ s: sale.s, b: sale.b, text: `${sale.name} at ${sale.at}`, cls: "with" });
  if (liqWith) notes.push({ s: liqWith.s, b: 1, text: `With the rule: ${liqWith.at}`, cls: "with", open: true });
  return {
    ...base,
    lines: base.lines.map(({ label: _label, ...l }) => l),
    vline: undefined,
    notes,
    maxH: undefined,
    heightOf: (W) => Math.round(0.4 * (W + 48)),
  };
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
