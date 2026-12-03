import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { crossing, evaluate, tripPoint } from "../../packages/core/src/stress";
import { stressFinding } from "../src/findings";
import { stressChart, stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs } from "../src/stress-view";

// REPORT-H6 H28, SPEC 8.1 (draft 17): a line ends where the buffer reaches
// zero, instead of running on along the axis; below the chart one line says
// that the dashed part beyond 1.00× is a calculated continuation with
// unchanged positions.

const paired = DEMO_SCENARIOS[0]!;
const rule = { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "Phoenix", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: 20, shock: 4.2, ruleOn: false, rule,
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
const chart = (i: StressPageInput) => {
  const f = stressFinding({ account: i.account, scenario: i.scenario, legs: i.legs, max: i.max, rule: i.rule, ruleOn: i.ruleOn, opts: i.opts });
  const tp = i.ruleOn ? tripPoint(i.account, i.scenario, i.rule!, i.opts.step) : null;
  return stressChart(i, f, evaluate(i.account, i.scenario, 0).buffer, evaluate(i.account, i.scenario, i.shock).buffer, null, tp);
};

test("H28: the line without the rule ends where the buffer reaches zero", () => {
  // The sample reaches 1.00× at SOL −6.2% and zero at about SOL −8.9%.
  const zero = crossing(DEMO_ACCOUNT, paired, 0, 20)!;
  expect(zero).toBeGreaterThan(crossing(DEMO_ACCOUNT, paired, 1, 20)!);
  expect(zero).toBeLessThan(9);
  const past = chart(input()).lines.find((l) => l.cls === "l-past")!;
  expect(past.pts.at(-1)!.s).toBeCloseTo(zero, 6);
  for (const p of past.pts) expect(p.s).toBeLessThanOrEqual(zero + 1e-9);
});

test("H28: so does the line with the rule", () => {
  const zero = crossing(DEMO_ACCOUNT, paired, 0, 20, rule, DEMO_RULE_OPTIONS)!;
  expect(zero).toBeLessThan(20);
  const c = chart(input({ ruleOn: true }));
  const withLine = c.lines.find((l) => l.cls === "l-with")!;
  expect(withLine.pts.at(-1)!.s).toBeCloseTo(zero, 6);
  for (const l of c.lines) for (const p of l.pts) expect(p.b).toBeGreaterThan(-1e-6);
});

test("H28: within the slider's range a line that stays above zero runs to its end", () => {
  const past = chart(input({ max: 8 })).lines.find((l) => l.cls === "l-past")!;
  expect(past.pts.at(-1)!.s).toBeCloseTo(8, 9);
});

test("H28: the continuation line stands below the chart when a dashed part is drawn", () => {
  const line = '<p class="contline note">The dashed part below 1.00× is a calculated continuation with unchanged positions.</p>';
  const html = stressPageHtml(input({ max: 9 }));
  expect(html).toContain(line);
  expect(html.indexOf('id="chart"')).toBeLessThan(html.indexOf(line));
  expect(html.indexOf(line)).toBeLessThan(html.indexOf("</section>", html.indexOf('id="chart"')));
  // No liquidation within the range: no dashed part, no line.
  expect(stressPageHtml(input({ max: 4 }))).not.toContain("calculated continuation");
});
