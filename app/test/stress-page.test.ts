import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { chartTitle, eventsHtml as eventsMarkup, stressPageHtml as stressMarkup, type StressPageInput } from "../src/stress-page";
import { stressFinding } from "../src/findings";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H14 task 5 (H75): the page keeps each market with its value in a no-wrap span. These tests
// read the text, so the spans are taken out before matching; every expectation is unchanged.
const unkeep = (h: string) => h.replace(/<span class="nw">([^<]*)<\/span>/g, "$1");
const stressPageHtml = (i: StressPageInput) => unkeep(stressMarkup(i));
const eventsHtml = (e: Parameters<typeof eventsMarkup>[0]) => unkeep(eventsMarkup(e));

// REPORT-H5 H20 (SPEC 8.1, design/wide/): the page's markup. The finding and
// the events come from stressFinding; this checks they are what the page shows.

const paired = DEMO_SCENARIOS[0]!;
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "Phoenix", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "Sample account, simulated.", ...over,
});
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("H20: the page leads with the finding, from the same calculation as the events", () => {
  for (const ruleOn of [false, true]) {
    const html = stressPageHtml(input({ ruleOn }));
    const f = stressFinding({ account: DEMO_ACCOUNT, scenario: paired, legs: demoLegs(), max: 9, rule: input().rule, ruleOn, opts: DEMO_RULE_OPTIONS });
    expect(html).toContain(`<h1 id="finding" class="finding">${f.sentence}</h1>`);
    expect(html).toContain(`<ol class="events" id="events" aria-label="Along this scenario">${eventsHtml(f.events)}</ol>`);
    expect(html.indexOf('id="finding"')).toBeLessThan(html.indexOf('id="chart"'));
    expect(html.indexOf('id="chart"')).toBeLessThan(html.indexOf('id="events"'));
  }
});

test("H20: the checkbox replaces the button, checked only with the effect on", () => {
  const off = stressPageHtml(input());
  expect(off).toContain('<input type="checkbox" id="ruleeffect" > Show the effect of the proposed rule</label>');
  expect(stressPageHtml(input({ ruleOn: true }))).toContain('<input type="checkbox" id="ruleeffect" checked> Show the effect of the proposed rule</label>');
  expect(off).not.toMatch(/rule's effect/);
  expect(off).not.toContain("ruletoggle");
});

test("H20: one line says what the buffer is; the right column holds buffer now, scenario, positions and stops, actions in that order", () => {
  const html = stressPageHtml(input());
  expect(text(html)).toContain("The buffer is the collateral value divided by the maintenance margin.");
  expect(text(html)).toContain("3.11× The collateral value is 3.11 times the maintenance margin.");
  const side = html.slice(html.indexOf("<aside"));
  const order = ["buffernow", "scenariocard", "stopscard", "sideactions"].map((c) => side.indexOf(c));
  expect(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!))).toBe(true);
  expect(html.indexOf("<aside")).toBeGreaterThan(html.indexOf('id="events"'));
});

test("H20: the events carry their numbers, the slider value and the text", () => {
  const f = stressFinding({ account: DEMO_ACCOUNT, scenario: paired, legs: demoLegs(), max: 9, rule: input().rule, ruleOn: false, opts: DEMO_RULE_OPTIONS });
  expect(text(eventsHtml(f.events))).toBe(
    "1 SOL −6.2% Liquidation level. The buffer reaches 1.00×. 2 SOL −7.0% NVDA stop at $143.30, 0.8 percentage points after the liquidation level. 3 SOL −8.0% SOL stop at $66.30, 1.8 percentage points after the liquidation level.",
  );
});

test("H20: the chart title names the moving market, or all markets", () => {
  expect(chartTitle(paired)).toBe("Account buffer as SOL falls");
  expect(chartTitle({ ...paired, factors: { SOL: 1, ETH: 1 } })).toBe("Account buffer as markets fall");
  // One market moving is that market, not "markets".
  expect(chartTitle({ ...paired, factors: { SOL: 1, NVDA: 0 } })).toBe("Account buffer as SOL falls");
  expect(chartTitle({ ...paired, factors: { SOL: -1, ETH: -1 } })).toBe("Account buffer as markets rise");
});

// REPORT-H11 task 1 (H54), SPEC 8.1 (draft 25): for the sample account the button that opens the
// comparison stands directly below the finding, before "Open your account", and is the page's main
// action; the right column keeps only the way to the rule page. A real account is unchanged.
// H108 (draft 34): the button reads "Load your account"; between the finding and the button row stands the line.
const OPEN = `<button class="lightbtn" id="openyouraccount">Load your account</button>`;
test("H54: the sample's comparison button below the finding, before Load your account", () => {
  const html = stressPageHtml(input({ action: OPEN }));
  expect(html).toContain('<button class="darkbtn" id="comparebtn" data-nav="compare">Compare with and without Breaker</button>');
  const at = (needle: string) => html.indexOf(needle);
  expect(at('id="findingline"')).toBeLessThan(at('id="comparebtn"'));
  expect(at('id="comparebtn"')).toBeLessThan(at('id="openyouraccount"'));
  expect(at('id="openyouraccount"')).toBeLessThan(at('id="chart"'));
  // Nothing but the line between the finding and the button row.
  expect(html).toMatch(/<\/h1><p class="findingline" id="findingline">[^<]*<\/p><div class="findactions"><button class="darkbtn" id="comparebtn"/);
  const side = html.slice(html.indexOf('<div class="sideactions">'));
  expect(side).not.toContain('data-nav="compare"');
  expect(side).toMatch(/^<div class="sideactions"><button class="lightbtn" data-nav="rule">Preview a rule<\/button><\/div>/);
  expect(html.match(/class="darkbtn"/g)!.length).toBe(1);
});

test("H54: a real account keeps its heading and right column", () => {
  const html = stressPageHtml(input({ kind: "account", action: OPEN }));
  expect(html).not.toContain("comparebtn");
  expect(html).not.toContain("findactions");
  expect(html).not.toContain('data-nav="compare"');
  // The action stays beside the heading's text block, as before; H108: with the link below it.
  expect(html).toMatch(/<\/h1><\/div><div class="headact"><button class="lightbtn" id="openyouraccount">Load your account<\/button><p class="howbelow">/);
  expect(html).toContain('<div class="sideactions"><button class="darkbtn" data-nav="rule">Preview a rule</button></div>');
});

// REPORT-H11 task 6 (H59), SPEC 8.1 (draft 25): the card with the buffer now says that at 1.00× the
// account can be liquidated, in the same 16 px text as the first sentence (not the note).
// H108 (draft 34): both sentences stay in the markup, each in its own span; from 1200 px CSS hides the second
// (first-visit.test.ts). The text below 1200 px is unchanged.
test("H59: Buffer now says where the account can be liquidated", () => {
  for (const kind of ["demo", "account"] as const) {
    const html = stressPageHtml(input({ kind }));
    expect(text(html.slice(html.indexOf('<p class="nowtext">')))).toStartWith("The collateral value is 3.11 times the maintenance margin. At 1.00× the account can be liquidated.");
  }
});
