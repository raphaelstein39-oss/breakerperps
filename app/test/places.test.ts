import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { accountScenarios, sliderMax } from "../../packages/core/src/scenarios";
import type { Leg } from "../src/account";
import { stressFinding } from "../src/findings";
import { stressPageHtml as stressMarkup, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H14 task 5 (H75): the page keeps each market with its value in a no-wrap span. These tests
// read the text, so the spans are taken out before matching; every expectation is unchanged.
const unkeep = (h: string) => h.replace(/<span class="nw">([^<]*)<\/span>/g, "$1");
const stressPageHtml = (i: StressPageInput) => unkeep(stressMarkup(i));

// H108 (SPEC 8.1, draft 34, owner decision 5 December): below the finding the stress test adds no sentence
// on places; the numbered events below the chart give them. The H32/H49/H55/H79 tests of that sentence are
// taken out with it (REPORT-H20, ledger). What they checked of the finding and the events stays here,
// unchanged; first-visit.test.ts checks that the page and the finding carry no such sentence.

const paired = DEMO_SCENARIOS[0]!;
const rule = { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const max = scenarioSlider(DEMO_ACCOUNT, paired, true);
const find = (over: { legs?: Leg[]; max?: number; ruleOn?: boolean; scenario?: typeof paired } = {}) => {
  const scenario = over.scenario ?? paired;
  return stressFinding({ account: DEMO_ACCOUNT, scenario, legs: over.legs ?? demoLegs(), max: over.max ?? max, rule, ruleOn: over.ruleOn ?? false, opts: DEMO_RULE_OPTIONS });
};
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max, shock: 4.2, ruleOn: false, rule,
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});







test("H32: in a scenario that moves every market alike, the move is the markets'", () => {
  const sc = accountScenarios(DEMO_ACCOUNT.positions)[0]!;
  const f = stressFinding({ account: DEMO_ACCOUNT, scenario: sc, legs: demoLegs(), max: sliderMax(DEMO_ACCOUNT, sc), rule, ruleOn: false, opts: DEMO_RULE_OPTIONS });
  // NVDA's stop at −5.00%, liquidation at −5.02%: both show as 5.0 (H52).
  // REPORT-H12 task 4 (H65), SPEC 8.1 (draft 27): the finding names the shared value once, and so does the event.
  expect(f.sentence).toBe("The NVDA stop level is reached at about the same point as the liquidation level, at markets −5.0%.");
  expect(f.events.find((e) => e.kind === "stop" && e.symbol === "NVDA")!.text).toMatch(/^NVDA stop at \$[\d.,]+, at about the same point as the liquidation level\.$/);
});

// REPORT-H10 task 3 (H52), SPEC 8.1 (draft 23): where both places show the same value after rounding,
// the second sentence says the first stop sits at about the same point, without "only" or "earlier",
// and the events list gives no difference of 0.0 points.
test("H52: a first stop just beyond liquidation, the same value after rounding", () => {
  // The SOL stop moved to −6.18%: just after liquidation at −6.16%, both shown as −6.2%.
  const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, stops: l.stops.map((s) => ({ ...s, triggerPrice: l.mark * (1 - 0.0618) })) } : l));
  const off = find({ legs });
  const sol = off.events.find((e) => e.kind === "stop" && e.symbol === "SOL")!;
  expect(sol.at).toBe("SOL −6.2%");
  expect(sol.text).toMatch(/^SOL stop at \$[\d.,]+, at about the same point as the liquidation level\.$/);
  for (const e of off.events) expect(e.text).not.toContain("0.0 percentage points");
});

test("H52: a first stop just before liquidation, the same value after rounding", () => {
  // The SOL stop moved to −6.155%: just before liquidation at −6.158%, both shown as −6.2%.
  const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, stops: l.stops.map((s) => ({ ...s, triggerPrice: l.mark * (1 - 0.06155) })) } : l));
  const f = find({ legs });
  // REPORT-H12 task 4 (H65): the stop comes first, but both show −6.2%: one value, named once.
  expect(f.sentence).toBe("The SOL stop level is reached at about the same point as the liquidation level, at SOL −6.2%.");
  const sol = f.events.find((e) => e.kind === "stop" && e.symbol === "SOL")!;
  expect(sol.text).toMatch(/^SOL stop at \$[\d.,]+, at about the same point as the liquidation level\.$/);
});

// REPORT-H14 task 1 (H71), SPEC 8.1 (draft 28): a first stop just after the level with the same shown
// value gets the same finding as one just before it: the shown values carry no order, so the finding
// does not claim one ("can be liquidated before either stop triggers"). Replaces the H12 test that
// kept the old finding.
test("H71: a first stop just after the level, the same value after rounding, is at about the same point", () => {
  const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, stops: l.stops.map((s) => ({ ...s, triggerPrice: l.mark * (1 - 0.0618) })) } : l));
  const f = find({ legs });
  expect(f.sentence).toBe("The SOL stop level is reached at about the same point as the liquidation level, at SOL −6.2%.");
});

test("H71: a first stop after the level with another shown value keeps the finding", () => {
  // The SOL stop moved to −6.30%: after liquidation at −6.16%, shown as −6.3% and −6.2%.
  const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, stops: l.stops.map((s) => ({ ...s, triggerPrice: l.mark * (1 - 0.063) })) } : l));
  expect(find({ legs }).sentence).toBe("This account can be liquidated before either stop triggers.");
});

test("H52: values that differ after rounding keep their wording", () => {
  expect(find().events.find((e) => e.symbol === "NVDA")!.text).toBe("NVDA stop at $143.30, 0.8 percentage points after the liquidation level.");
});

// REPORT-H11 task 2 (H55), SPEC 8.1 (draft 25): both sentences name the move the way the slider does
// ("SOL −6.2%", "markets −5.0%"), and the second names the market of the first stop.

// REPORT-H14 task 3 (H73), SPEC 8.1 (draft 28): with the rule's effect, exactly the same level reads
// "stays at"; two levels that differ but show the same value read "stays at about"; never the same
// value twice ("moves from SOL −6.2% to SOL −6.2%").
const withRule = (maxUnits: number) =>
  stressFinding({ account: DEMO_ACCOUNT, scenario: paired, legs: demoLegs(), max, rule: { symbol: "SOL", maxUnits, threshold: DEMO_RULE.threshold }, ruleOn: true, opts: DEMO_RULE_OPTIONS });

test("H73: the rule acts but the level is exactly the same: stays at", () => {
  // A sale of 0 SOL: the line with the rule is the line without it.
  const f = withRule(0);
  expect(f.liqWith).toBe(f.liq);
  expect(f.sentence).toBe("The rule acts at SOL −2.8%, but the liquidation level stays at SOL −6.2%.");
});

test("H73: the level moves but shows the same value: stays at about, the value named once", () => {
  // A sale of 1 SOL moves the level from −6.158% to −6.163%: both show as −6.2%.
  const f = withRule(1);
  expect(f.liqWith).not.toBe(f.liq);
  expect(f.sentence).toBe("The rule acts at SOL −2.8%, but the liquidation level stays at about SOL −6.2%.");
});

test("H73: a move that shows another value still names both", () => {
  expect(withRule(DEMO_RULE.maxUnits).sentence).toBe("With the rule, the liquidation level moves from SOL −6.2% to SOL −7.6%.");
});

// REPORT-H15 task 3 (H79), SPEC 8.1 (draft 29): "The first stop", never "Your", since anyone can load any
// address. Where the stop's market is not the market the move is named after, the sentence adds that
// market's own move at that point, from the same function as the rows ("when NVDA is down 5.0%", "up"
// for a short); for "markets" it adds nothing.



test("H79: the events say percentage points", () => {
  for (const ruleOn of [false, true]) for (const e of find({ ruleOn }).events) expect(e.text).not.toMatch(/\d points/);
});
