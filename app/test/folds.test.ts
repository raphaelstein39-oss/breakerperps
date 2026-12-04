import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { comparePageHtml } from "../src/compare-view";
import { refreshStressPage, stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H15 task 6 (H82), SPEC 8.1 (draft 29): below 700 px the scenario controls and the positions are
// each folded behind one line that shows their state while closed and follows the slider; the buffer
// now and the buffer in the scenario stay outside the folds. The comparison's stops list is one sentence
// with the list folded behind it. A fold is a button with aria-expanded; what the visitor opened is
// passed back in, so it stays open across a re-render. From 700 px the CSS shows everything (measured).
const paired = DEMO_SCENARIOS[0]!;
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
const button = (html: string, id: string) => html.match(new RegExp(`<button type="button" class="foldbtn" id="${id}"[^>]*>`))?.[0] ?? null;
// The line keeps a market with its value (H75): the no-wrap spans are taken out before comparing.
const unkeep = (h: string) => h.replace(/<span class="nw">([^<]*)<\/span>/g, "$1");
const lineOf = (html: string, id: string) => unkeep(html).match(new RegExp(`<span class="foldline" id="${id}">([^<]*)</span>`))?.[1] ?? null;
/** The markup between an element's opening tag with this id and the end of the page section it is in. */
const region = (html: string, id: string) => html.split(`id="${id}"`)[1]?.split("</section>")[0] ?? "";

test("H82: the scenario and the positions each fold behind one line with their state", () => {
  const html = stressPageHtml(input());
  expect(button(html, "foldscenario")).toBe('<button type="button" class="foldbtn" id="foldscenario" aria-expanded="false" aria-controls="scfold">');
  expect(button(html, "foldstops")).toBe('<button type="button" class="foldbtn" id="foldstops" aria-expanded="false" aria-controls="stfold">');
  expect(lineOf(html, "scline")).toBe("Scenario: both markets fall, SOL −4.2%");
  expect(lineOf(html, "stline")).toBe("Positions and stops: 0 of 2 stops reached");
  // The controls and the table are inside the folds; the two buffers are not.
  const sc = region(html, "scfold").split('<div class="inscenario">')[0]!;
  for (const id of ['id="mode"', 'id="shock"', 'id="moves"']) expect(sc).toContain(id);
  expect(sc).not.toContain('id="b1"');
  expect(region(html, "stfold")).toContain('id="rows"');
  expect(region(html, "scfold")).toContain('id="b1"'); // after the fold, in the same card
  expect(html.split('id="scfold"')[0]).toContain('id="b0"');
});

test("H82: a fold the visitor opened is rendered open", () => {
  const html = stressPageHtml(input({ folds: { scenario: true, stops: false } }));
  expect(button(html, "foldscenario")).toContain('aria-expanded="true"');
  expect(button(html, "foldstops")).toContain('aria-expanded="false"');
  expect(html).toMatch(/<section class="card scenariocard fold open"/);
  expect(html).toMatch(/<section class="card stopscard fold"/);
});

test("H82: the state lines follow the slider and the scenario", () => {
  const i = input({ shock: 7.5 });
  const html = stressPageHtml(i);
  const doc = new Map<string, { textContent: string; innerHTML: string; className: string; setAttribute: () => void }>();
  const el = (id: string) => {
    if (!html.includes(`id="${id}"`)) return null;
    if (!doc.has(id)) doc.set(id, { textContent: "", innerHTML: "", className: "", setAttribute() {} });
    return doc.get(id) as unknown as HTMLElement;
  };
  refreshStressPage(i, el);
  expect(doc.get("scline")!.innerHTML).toBe('Scenario: both markets fall, <span class="nw">SOL −7.5%</span>');
  expect(doc.get("stline")!.textContent).toBe("Positions and stops: 1 of 2 stops reached");
  expect(lineOf(stressPageHtml(input({ scenario: DEMO_SCENARIOS[1]!, shock: 3 })), "scline")).toBe("Scenario: SOL only, SOL −3.0%");
});

test("H82: the comparison's stops are one sentence with the list folded behind it", () => {
  const out = comparePageHtml({ step: "outcome", nvdaTest: false });
  expect(button(out, "foldcstops")).toBe('<button type="button" class="foldbtn" id="foldcstops" aria-expanded="false" aria-controls="cstops">');
  expect(lineOf(out, "cstopsline")).toBe("Neither stop level is reached at this step.");
  expect(out.split('id="cstops"')[1]!.split('<div class="cmpactions">')[0]).toMatch(/^[^]*<div class="stopstates">[^]*NVDA stop at[^]*SOL stop at/);
  for (const step of ["start", "sale"] as const) expect(lineOf(comparePageHtml({ step, nvdaTest: false }), "cstopsline")).toBe("Neither stop level is reached at this step.");
  // The NVDA test reaches one stop; the sentence names it.
  expect(lineOf(comparePageHtml({ step: "outcome", nvdaTest: true }), "cstopsline")).toBe("The NVDA stop level is reached in this test.");
  expect(button(comparePageHtml({ step: "outcome", nvdaTest: false, stopsOpen: true }), "foldcstops")).toContain('aria-expanded="true"');
});
