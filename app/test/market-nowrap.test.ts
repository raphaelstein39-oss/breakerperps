import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { comparePageHtml } from "../src/compare-view";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H14 task 5 (H75), SPEC 8.1 (draft 28): no line break between a market and its value
// ("SOL −7.6%", "markets −17.3%") in the headline, the finding, the events and the comparison's
// cells. Each pair stands in one element that does not wrap; the text itself is unchanged.
const paired = DEMO_SCENARIOS[0]!;
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: true,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
const nw = (s: string) => `<span class="nw">${s}</span>`;
const between = (html: string, open: string, close: string) => html.split(open)[1]!.split(close)[0]!;
const bare = (html: string) => html.replace(/<[^>]*>/g, "");
const PAIR = /\b(?:markets|[A-Z][A-Z0-9]{1,9}) [−+-]?\d[\d,]*(?:\.\d+)?%/g;
/** Every market-value pair in the element's text sits inside a no-wrap span. */
const allKept = (html: string) => {
  const pairs = bare(html).match(PAIR) ?? [];
  for (const p of pairs) expect(html).toContain(nw(p));
  return pairs.length;
};

// H108 (draft 34): no sentence on places any more; the finding and the events as before.
test("H75: the finding and the events keep market and value together", () => {
  const html = stressPageHtml(input());
  const h1 = between(html, '<h1 id="finding" class="finding">', "</h1>");
  expect(bare(h1)).toBe("With the rule, the liquidation level moves from SOL −6.2% to SOL −7.6%.");
  expect(h1).toContain(nw("SOL −7.6%"));
  allKept(h1);
  allKept(between(html, '<ol class="events" id="events"', "</ol>"));
});

test("H75: the comparison's headline and cells keep market and value together", () => {
  for (const step of ["start", "sale", "outcome"] as const) {
    const html = comparePageHtml({ step, nvdaTest: false });
    expect(allKept(between(html, '<h1 id="finding" class="finding">', "</h1>"))).toBe(1);
    expect(allKept(between(html, '<section aria-labelledby="coltitle" class="card collateral">', "</section>"))).toBeGreaterThan(0);
    expect(allKept(between(html, '<div class="stopstates">', '<div class="cmpactions">'))).toBe(4);
    allKept(between(html, '<p class="stepnow note">', "</p>"));
  }
  const test = comparePageHtml({ step: "outcome", nvdaTest: true });
  expect(allKept(between(test, '<section class="card nvdatest"', "</section>"))).toBeGreaterThan(2);
});
