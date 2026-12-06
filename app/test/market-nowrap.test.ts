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
// H25 ledger (SPEC 8b "Account page"): the heading is the finding without the rule at every visit (sample: "This
// account can be liquidated before either stop triggers."); the line with the rule is always drawn and the page
// names where the liquidation level moves in the row "With Breaker" and the card beside the chart. Those, the
// levels and the legend keep market and value together. The rule-on finding stays kept (findings, comparison).
test("H75: the finding and the events keep market and value together", () => {
  const html = stressPageHtml(input());
  const h1 = between(html, '<h1 id="finding" class="finding">', "</h1>");
  expect(bare(h1)).toBe("This account can be liquidated before either stop triggers.");
  allKept(h1);
  expect(allKept(between(html, '<ol class="events" id="events"', "</ol>"))).toBe(3);
  // Each level's move is one kept pair (the name and the move stand in separate elements).
  expect(between(html, '<ol class="levellist">', "</ol>").match(/<b class="levelat"><span class="nw">SOL −\d\.\d%<\/span><\/b>/g)?.length).toBe(3);
  const row = between(html, '<button type="button" class="withbreaker"', "</button>");
  expect(row).toContain(nw("SOL −7.6%"));
  expect(allKept(row)).toBe(2);
  expect(allKept(between(html, '<p class="greentext">', "</p>"))).toBe(3);
});

test("H75: the comparison's headline and cells keep market and value together", () => {
  for (const step of ["start", "sale", "outcome"] as const) {
    const html = comparePageHtml({ step, nvdaTest: false });
    // H25 ledger (SPEC 8b): the title "With and without a rule" has no market; the cards keep theirs (only the outcome names a move).
    expect(between(html, '<h1 id="finding" class="finding">', "</h1>")).toBe("With and without a rule");
    if (step === "outcome") expect(allKept(between(html, '<div class="cmpcards">', '<div class="cmpgrid">'))).toBeGreaterThan(0);
    expect(allKept(between(html, '<div class="stopstates">', '<div class="cmpactions">'))).toBe(4);
    allKept(between(html, '<p class="stepnow note">', "</p>"));
  }
  const test = comparePageHtml({ step: "outcome", nvdaTest: true });
  expect(allKept(between(test, '<section class="card nvdatest"', "</section>"))).toBeGreaterThan(2);
});
