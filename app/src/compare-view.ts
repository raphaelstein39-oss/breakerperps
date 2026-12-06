// The guided comparison of the sample account (SPEC.md 8.1 and 10, draft 17;
// REPORT-H6 H33; design/wide/compare-1920-outcome.png): the same price path
// with and without the rule, in money values, in three steps. The chart is the
// stress test's (stressChart) with the rule's effect on; every dollar value
// comes from packages/core's model, and a difference is the difference of the
// two values as shown. Functions of their input only, so the page can be
// rendered by main.ts and checked by tests.

import { comparison, DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS, DEMO_STOPS, saleCost } from "../../packages/core/src/demo";
import { LIQUIDATION_FEE, liquidationCharges, type LiquidationCharges } from "../../packages/core/src/liquidation-fee";
import { evaluate, tripPoint, withRule } from "../../packages/core/src/stress";
import type { ChartSpec } from "./chart";
import { stressFinding } from "./findings";
import { infoButton } from "./account-page";
import { esc, keep, money, ratio, ruleAction, usd } from "./html";
import { chartTitle, eventsHtml, foldButton, stressChart, type StressPageInput } from "./stress-page";
import { demoLegs, moveLabel, scenarioSlider, stopRows, type StopRow } from "./stress-view";

const paired = DEMO_SCENARIOS[0]!;
const rule = { symbol: DEMO_RULE.symbol, maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const SOL_UNITS = DEMO_ACCOUNT.positions.find((p) => p.symbol === "SOL")!.units;
const shown = (n: number) => Math.round(n);
const pct = (share: number) => `${Number((share * 100).toFixed(1))}%`;

export type CompareStepId = "start" | "sale" | "outcome";

export interface CompareStep {
  id: CompareStepId;
  n: number;
  name: "Start" | "Sale" | "Outcome";
  /** One line that says what happens at this step. */
  line: string;
  /** SOL move at this step, percent down. */
  sol: number;
}

export function compareSteps(): CompareStep[] {
  const [start, sale, outcome] = comparison();
  return [
    { id: "start", n: 1, name: "Start", line: `Both positions open, buffer ${ratio(start!.without)}`, sol: start!.sol },
    { id: "sale", n: 2, name: "Sale", line: `SOL ${moveLabel(sale!.sol)}: Breaker sells ${sale!.soldUnits} SOL`, sol: sale!.sol },
    { id: "outcome", n: 3, name: "Outcome", line: `SOL ${moveLabel(outcome!.sol)}: with and without the rule`, sol: outcome!.sol },
  ];
}

/** The stress test's input for the sample's paired scenario at a step, with the rule's effect on. */
function chartInput(step: CompareStep): StressPageInput {
  return {
    kind: "demo",
    trail: "",
    action: "",
    snapshot: "",
    footer: "",
    account: DEMO_ACCOUNT,
    legs: demoLegs(),
    scenarios: DEMO_SCENARIOS,
    scenario: paired,
    max: scenarioSlider(DEMO_ACCOUNT, paired, true),
    shock: step.sol,
    ruleOn: true,
    rule,
    phase: "proposed",
    threshold: DEMO_RULE.threshold,
    opts: DEMO_RULE_OPTIONS,
    nowSource: "",
    vlineLabel: `${step.name}: SOL ${moveLabel(step.sol)}`,
  };
}

const finding = (i: StressPageInput) => stressFinding({ account: i.account, scenario: i.scenario, legs: i.legs, max: i.max, rule: i.rule, ruleOn: true, opts: i.opts });

/** The chart: the stress test's, the whole path in every step, a vertical marker at the step. */
export function compareChart(id: CompareStepId): ChartSpec {
  const step = compareSteps().find((s) => s.id === id)!;
  const i = chartInput(step);
  const tp = tripPoint(DEMO_ACCOUNT, paired, rule, DEMO_RULE_OPTIONS.step);
  const now = evaluate(DEMO_ACCOUNT, paired, step.sol).buffer;
  const w = tp !== null ? withRule(DEMO_ACCOUNT, paired, step.sol, rule, tp, DEMO_RULE_OPTIONS) : null;
  return stressChart(i, finding(i), evaluate(DEMO_ACCOUNT, paired, 0).buffer, now, w?.buffer ?? null, tp);
}

/**
 * SPEC 8b "Comparison" (H25): three cards at the chosen step, each naming its value "Collateral value". "Without a
 * rule": the value, "Can be liquidated" where the liquidation level was reached, the buffer and where the level was
 * reached. "With the rule": the value, "Still open" where the account is open while the one without a rule is not,
 * the buffer and where the liquidation level comes. The difference of the two values as shown, on the pale green
 * only in favour of the rule (H39), with a ⓘ for the note on the calculated continuation where it applies. Before
 * the outcome the state sentences are today's (H33).
 */
function cardsHtml(id: CompareStepId): string {
  const steps = comparison();
  const st = steps.find((s) => s.id === id)!;
  const outcome = steps[2]!;
  const state = (buffer: number, sold: string, liqWord: string, liqAt: number | undefined): string =>
    id === "start" ? "Both positions are open." : id === "sale" ? sold : `The liquidation level ${liqWord} at SOL ${moveLabel(liqAt!)}.`;
  const withoutState = id === "outcome" && st.without > 1 ? "The account is still open." : state(st.without, "Nothing is sold.", "was reached", outcome.withoutLiquidationAt);
  const withState = id === "outcome" && st.with <= 1 ? `The liquidation level was reached at SOL ${moveLabel(outcome.withLiquidationAt!)}.` : state(st.with, `Breaker sold ${st.soldUnits} SOL.`, "comes", outcome.withLiquidationAt);
  const card = (cls: string, title: string, ec: number, buffer: number, pill: string, text: string) =>
    `<section class="card colcard ${cls}" aria-labelledby="col${cls}"><h2 id="col${cls}">${title}</h2><p class="collabel">Collateral value</p>` +
    `<p class="colvalue"><b class="dollars${buffer <= 1 ? " critical" : ""}">${money(ec)}</b>${pill}</p><p class="colstate note">Buffer ${ratio(buffer)}. ${keep(text)}</p></section>`;
  const liquidable = id !== "start" && st.without <= 1;
  const d = shown(st.withEc) - shown(st.withoutEc);
  const when = id === "outcome" ? "in this simulation" : "at this moment, in this simulation";
  const note = id === "outcome" && st.without <= 1 ? `${money(st.withoutEc)} is a calculated continuation with unchanged positions.` : "";
  const diff =
    `<section class="card diffcard diff ${d > 0 ? "favour" : d < 0 ? "against" : "none"}" aria-labelledby="difftitle"><div class="diffhead"><h2 id="difftitle">Difference</h2>${note ? infoButton("diffinfo", "About the value without a rule", note) : ""}</div>` +
    (d === 0
      ? `<p class="diffvalue"><b>${money(0)}</b></p><p class="difftext">No difference at this step</p>`
      : `<p class="diffvalue"><b>${d > 0 ? "+" : "−"}${money(Math.abs(d))}</b></p><p class="difftext">${d > 0 ? "more" : "less"} collateral value with the rule ${when}</p>`) +
    `</section>`;
  return (
    `<p class="colat">${keep(`Collateral value at SOL ${moveLabel(st.sol)} (simulated)`)}</p><div class="cmpcards">` +
    card("without", "Without a rule", st.withoutEc, st.without, liquidable ? `<span class="pill liqpill">Can be liquidated</span>` : "", withoutState) +
    card("with", "With the rule", st.withEc, st.with, liquidable && st.with > 1 ? `<span class="pill openpill">Still open</span>` : "", withState) +
    diff +
    `</div>`
  );
}

/**
 * "The rule buys room; it does not rule out liquidation." (SPEC 8b: visible). Where the liquidation level comes
 * with the rule stands once, in the card "With the rule" at the outcome and in the chart's events (said once).
 */
function roomLine(): string {
  return `<p class="roomline">The rule buys room; it does not rule out liquidation.</p>`;
}

/**
 * The cost of the sale. REPORT-H11 task 4 (H57), SPEC 8.1 (draft 25): in the start step the sale has
 * not happened yet, so the block is worded for one still to come; in Sale and Outcome it is unchanged.
 * The NVDA test does not show it (REPORT-H14 task 6, H76): its sale happens at another point.
 */
function saleCostHtml(step: CompareStepId): string {
  const c = saleCost();
  const ahead = step === "start";
  const row = (k: string, v: string, cls = "") => `<div class="pair${cls}"><dt>${k}</dt><dd>${v}</dd></div>`;
  const back = shown(c.backAtStart.without) - shown(c.backAtStart.with);
  return (
    `<section aria-labelledby="costtitle" class="card salecost"><h2 id="costtitle">${ahead ? "What the sale will cost" : "What the sale cost"}</h2><dl class="costs">` +
    row(keep(`${ahead ? "Sells" : "Sold"} at SOL ${moveLabel(comparison()[1]!.sol)}`), `${c.soldUnits} SOL`) +
    row("Taker fee", usd(c.fee)) +
    row(ahead ? "Sells below the mark" : "Sold below the mark", `${money(c.belowMark)} (${pct(c.fillOfMark)} of the mark)`) +
    row("Minimum sale price", `${pct(c.minSaleOfMark)} of the mark`) +
    row("If SOL returns to its start", `${money(Math.abs(back))} ${back >= 0 ? "less" : "more"}`, " recover") +
    `</dl></section>`
  );
}

/** The sample account's charges: read for SOL and NVDA (docs/MAINNET-FACTS.md, date in the constant). */
export const sampleFee = (): LiquidationCharges => liquidationCharges(LIQUIDATION_FEE, DEMO_ACCOUNT.positions.map((p) => p.symbol));

/** H96 (SPEC 8.1, draft 32): where the haircut was observed. A fixed observation, not a read; its date stays. */
export const HAIRCUT_OBSERVED =
  "Phoenix's public source does not say what the haircut applies to; in three transfers on 4 December 2026 it was 1% of the loss realised by the transfer.";

/**
 * SPEC 8.1 and 9 (draft 32), H96 (was REPORT-H7 task 5): the fee on a liquidation by market order and
 * the haircut on a transfer to the backstop as its lowest and highest tier, with the date they were
 * read; at 0 the fee is named as 0 and nothing speaks of it being charged; a value not read for every
 * market of the account (or different between them) is not named; never a dollar amount.
 */
export function liquidationCostText(c: LiquidationCharges): string {
  const s: string[] = [];
  s.push(
    c.fee
      ? `By market order: fee ${c.fee.percent}${c.fee.bps > 0 ? " of the liquidated value" : ""}.`
      : "No fee for a liquidation by market order is named here: it was not read from chain for every market in this account.",
  );
  s.push(
    !c.haircut
      ? "No haircut on a transfer to the backstop is named here: it was not read from chain for every market in this account."
      : c.haircut.lowBps === c.haircut.highBps
        ? `By transfer to the backstop: haircut ${c.haircut.low} in every size tier.`
        : `By transfer to the backstop: haircut ${c.haircut.low} in the lowest size tier, up to ${c.haircut.high} in the highest.`,
  );
  if (c.readOn) s.push(`Read from chain on ${c.readOn}.`);
  if (c.haircut) s.push(HAIRCUT_OBSERVED);
  s.push("No dollar amount is given for a liquidation: how much Phoenix closes, and at what price, is not modelled.");
  return s.join(" ");
}
function liquidationCostHtml(c: LiquidationCharges): string {
  // SPEC 8b: "How Phoenix liquidates" is a row that opens today's text (H96; was the block "Liquidation on Phoenix").
  return `<section aria-label="How Phoenix liquidates" class="card liqcost"><details class="liqrow"><summary>How Phoenix liquidates</summary><p>${keep(liquidationCostText(c))}</p></details></section>`;
}

/** The stops below the chart, in path order, with their state at the step in words. */
function stopStatesHtml(id: CompareStepId): string {
  const step = compareSteps().find((s) => s.id === id)!;
  const events = finding(chartInput(step)).events.filter((e) => e.kind === "stop");
  const rows = stopRows(demoLegs(), paired, step.sol, false);
  return events
    .map((e) => {
      const r = rows.find((x) => x.symbol === e.symbol)!;
      const now = `${r.reached ? "Reached" : "Not reached"} at this step (${r.symbol} ${r.move}).`;
      return `<div class="card stopstate"><div class="stopbody"><b>${esc(r.symbol)} stop at ${usd(r.stopPrice!)}</b><p class="note">${keep(now)} Its level is reached at ${keep(e.at)}.${r.reached ? " A reached level is not a fill." : ""}</p></div></div>`;
    })
    .join("");
}

/**
 * Below 700 px the stops under the chart are one sentence with the list folded behind it (REPORT-H15
 * task 6, H82; SPEC 8.1 draft 29): "Neither stop level is reached at this step.", otherwise the stops
 * that are reached.
 */
function stopsSentence(r: { names: string[]; of: number }, where: string): string {
  if (!r.names.length) return `${r.of === 2 ? "Neither stop level is" : "No stop level is"} reached ${where}.`;
  if (r.names.length === 1) return `The ${r.names[0]} stop level is reached ${where}.`;
  return `The ${r.names.slice(0, -1).join(", ")} and ${r.names.at(-1)} stop levels are reached ${where}.`;
}

export interface ComparePageInput {
  step: CompareStepId;
  nvdaTest: boolean;
  /** What Phoenix charges in a liquidation for the account's markets (H96); the sample's if left out. */
  fee?: LiquidationCharges;
  /** Whether the visitor opened the stops list below 700 px (REPORT-H15 task 6, H82). */
  stopsOpen?: boolean;
}

export const ASSUMPTIONS =
  "Fixed sample (SPEC.md section 10): 350 NVDA at $150.84 and 400 SOL at $72.07 long, 5,900 USDC collateral, maintenance rates 2.5% and 2%. Both markets fall, NVDA by 5/7 of SOL's move. The trigger is checked in SOL steps of 0.1 percentage points; the one sale fills at 99.8% of the mark plus the 0.035% taker fee. Positions are otherwise held fixed. Stop levels are shown as reached or not; the model does not simulate stop fills. No network requests.";

const BACK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5"/></svg>';

/**
 * SPEC 8b "Comparison" (H25): the head with the way back ("Account" from 900 px, a back arrow labelled "Back to
 * account" below), the title "With and without a rule", today's step control and the scenario line (H81's line);
 * three cards; the chart with both lines and its legend, the stops and the NVDA test below it (section 8.1);
 * "What the sale cost" and the row "How Phoenix liquidates"; the sentence that the rule buys room; the way to the
 * rule page. From 1100 px the cards stand in one row, the chart on the left and the costs on the right.
 */
export function comparePageHtml(i: ComparePageInput): string {
  const steps = compareSteps();
  const chosen = steps.find((s) => s.id === i.step)!;
  const test = i.nvdaTest ? nvdaAtStop() : null;
  const head =
    `<div class="cmphead"><button type="button" class="backlink" data-nav="stress">${BACK}<span>Account</span></button>` +
    `<div class="cmptitle"><button type="button" class="backarrow" data-nav="stress" aria-label="Back to account">${BACK}</button><h1 id="finding" class="finding">With and without a rule</h1></div>` +
    `<p class="lede">The same fall in SOL and NVDA, with and without one sale of ${DEMO_RULE.maxUnits} SOL. The page opens on the outcome; steps 1 and 2 show how it got there.</p></div>`;
  const stepRow =
    `<div class="steps" role="group" aria-label="Comparison steps">` +
    steps
      .map(
        (s) =>
          `<button class="step" data-step="${s.id}"${!test && s.id === i.step ? ' aria-current="step"' : ""}><span class="stepnum" aria-hidden="true">${s.n}</span><span class="steptext"><span class="stepname">${s.name}</span><span class="stepline">${esc(s.line)}</span></span></button>`,
      )
      .join("") +
    `</div><p class="stepnow note">${keep(test ? test.context : chosen.line)}</p>`;
  const chartPanel = test
    ? `<section class="card nvdatest" aria-labelledby="testtitle"><p class="context">${keep(test.context)}</p><h2 id="testtitle">${esc(test.heading)}</h2><div class="colpair">` +
      ([["Without the rule", test.without], ["With the rule", test.with]] as const)
        .map(([label, side]) => `<div class="colside"><span class="collabel">${label}</span><b class="dollars">${side.value}</b><p class="colstate note">${keep(side.text)}</p></div>`)
        .join("") +
      `</div><p>${keep(test.sentence)}</p></section>`
    : `<section class="stresspanel cmpchart" aria-labelledby="charttitle"><div class="charthead"><h2 id="charttitle">${esc(chartTitle(paired))}</h2></div>` +
      `<p class="bufferline">The buffer is the collateral value divided by the maintenance margin.</p><div id="cchart"></div>` +
      `<ul class="linelegend" aria-label="Lines"><li><i class="lg l-with" aria-hidden="true"></i>With the rule</li><li><i class="lg l-without" aria-hidden="true"></i>Without a rule</li></ul>` +
      `<ol class="events" id="events" aria-label="Along this path">${eventsHtml(finding(chartInput(chosen)).events)}</ol>` +
      `<p class="contline note">The dashed part below 1.00× is a calculated continuation with unchanged positions.</p></section>`;
  const withStops = (test ? test.stops : stopRows(demoLegs(), paired, chosen.sol, false)).filter((r) => r.stopPrice !== null);
  const reached = { names: withStops.filter((r) => r.reached).map((r) => r.symbol), of: withStops.length };
  const stops = test
    ? test.stops
        .map(
          (r) =>
            `<div class="card stopstate"><div class="stopbody"><b>${esc(r.symbol)} stop at ${usd(r.stopPrice!)}</b><p class="note">${keep(r.reached ? `Stop level reached (${r.symbol} ${r.move}). A reached level is not a fill.` : `Stop not reached (${r.symbol} ${r.move}).`)}</p></div></div>`,
        )
        .join("")
    : stopStatesHtml(i.step);
  const left =
    `<div class="cmpmain">${chartPanel}<div class="stopsfold fold${i.stopsOpen ? " open" : ""}">${foldButton("foldcstops", "cstops", "cstopsline", stopsSentence(reached, test ? "in this test" : "at this step"), !!i.stopsOpen)}<div class="foldbody" id="cstops"><div class="stopstates">${stops}</div></div></div>` +
    `<div class="cmpactions"><button class="lightbtn" id="nvdatest" aria-pressed="${i.nvdaTest}">${i.nvdaTest ? "Back to the comparison path" : "Test NVDA at its stop"}</button>` +
    `<details class="foot-details"><summary>Simulation assumptions</summary><p class="note">${esc(ASSUMPTIONS)}</p></details></div></div>`;
  const right =
    `<aside class="cmpside" aria-label="What the sale cost and the way to the rule"><div class="costgroup">${test ? "" : saleCostHtml(i.step)}${liquidationCostHtml(i.fee ?? sampleFee())}</div>${test ? "" : roomLine()}` +
    `<div class="sideactions"><button class="darkbtn torule" data-nav="rule">${ruleAction(false)}</button></div></aside>`;
  return `<div class="cmp${test ? " cmptest" : ""}">${head}${stepRow}${test ? "" : cardsHtml(i.step)}<div class="cmpgrid">${left}${right}</div></div>`;
}

export interface Side {
  value: string;
  text: string;
  buffer: number;
}

/** The separate test: NVDA at its stop level, SOL unchanged (SPEC 8.1). A state of its own, with this path's values. */
export function nvdaAtStop(): { stops: StopRow[]; buffer: number; sentence: string; context: string; heading: string; without: Side; with: Side } {
  const sc = DEMO_SCENARIOS.find((s) => s.id === "NVDA")!;
  const s = DEMO_STOPS.NVDA;
  const without = evaluate(DEMO_ACCOUNT, sc, s).buffer;
  const tripAt = tripPoint(DEMO_ACCOUNT, sc, rule, DEMO_RULE_OPTIONS.step);
  const w = tripAt !== null && tripAt <= s ? withRule(DEMO_ACCOUNT, sc, s, rule, tripAt, DEMO_RULE_OPTIONS) : null;
  const below = (b: number) => (b <= 1 ? "Liquidation level crossed" : b < DEMO_RULE.threshold ? "Below the trigger, nothing sold" : "Above the trigger");
  return {
    stops: stopRows(demoLegs(), sc, s, false),
    buffer: without,
    sentence: `NVDA reaches its stop level at NVDA ${moveLabel(s)}; SOL's stop is not reached. A reached level is not a fill: the model does not simulate stop fills.`,
    context: `NVDA ${moveLabel(s)} / SOL 0.0%, simulated`,
    heading: "NVDA reaches its stop level; SOL does not",
    without: { value: ratio(without), text: below(without), buffer: without },
    with: w
      ? { value: ratio(w.buffer), text: `After selling ${w.soldUnits} of ${SOL_UNITS} SOL at NVDA ${moveLabel(tripAt!)}`, buffer: w.buffer }
      : { value: ratio(without), text: below(without), buffer: without },
  };
}
