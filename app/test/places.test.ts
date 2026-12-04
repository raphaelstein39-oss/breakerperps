import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { accountScenarios, sliderMax } from "../../packages/core/src/scenarios";
import type { Leg } from "../src/account";
import { stressFinding } from "../src/findings";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H7 task 2 (H32), SPEC 8.1 (draft 19): below the finding one sentence
// gives the two places in the scenario's move, from the same calculation as the
// chart: where the liquidation level is reached and where the first stop level
// is reached. Left out where the account has no stop or the liquidation level
// is not reached within the slider's range. In a scenario that moves every
// market alike the move is the markets' move (H25).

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
const placesOf = (html: string) => html.match(/<p class="places" id="places">([^<]*)<\/p>/)?.[1] ?? null;

test("H32: the sample's two places, the owner's sentence, below the finding", () => {
  const want = "The account reaches liquidation when SOL is down 6.2%. Your first stop would only trigger at −7.0%.";
  expect(find().places).toBe(want);
  const html = stressPageHtml(input());
  expect(placesOf(html)).toBe(want);
  // Directly below the finding's heading.
  expect(html).toMatch(/<h1 id="finding" class="finding">[^<]*<\/h1><p class="places" id="places">/);
});

test("H32: the places come from the events of the same calculation", () => {
  const f = find();
  const liq = f.events.find((e) => e.kind === "liq")!;
  const stop = f.events.find((e) => e.kind === "stop")!;
  expect(f.places).toContain(`down ${liq.at.replace(/^SOL −/, "")}`);
  expect(f.places).toContain(`at ${stop.at.replace(/^SOL /, "")}.`);
});

test("H32: the rule's effect does not change the account's two places", () => {
  expect(find({ ruleOn: true }).places).toBe(find().places);
});

test("H32: left out without a stop", () => {
  const legs = demoLegs().map((l) => ({ ...l, stops: [] }));
  expect(find({ legs }).places).toBeNull();
  expect(placesOf(stressPageHtml(input({ legs })))).toBeNull();
  expect(stressPageHtml(input({ legs }))).not.toContain('id="places"');
});

test("H32: left out when the liquidation level is not reached within the slider's range", () => {
  expect(find({ max: 3 }).liq).toBeNull();
  expect(find({ max: 3 }).places).toBeNull();
  expect(stressPageHtml(input({ max: 3 }))).not.toContain('id="places"');
});

test("H32, H49: a stop reached before liquidation is named as earlier (\"would trigger earlier\")", () => {
  // The SOL stop moved to 1% below the mark: reached at SOL −1.0%, before liquidation.
  const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, stops: l.stops.map((s) => ({ ...s, triggerPrice: l.mark * 0.99 })) } : l));
  expect(find({ legs }).places).toBe("The account reaches liquidation when SOL is down 6.2%. Your first stop would trigger earlier, at −1.0%.");
});

test("H32: in a scenario that moves every market alike, the move is the markets'", () => {
  const sc = accountScenarios(DEMO_ACCOUNT.positions)[0]!;
  const f = stressFinding({ account: DEMO_ACCOUNT, scenario: sc, legs: demoLegs(), max: sliderMax(DEMO_ACCOUNT, sc), rule, ruleOn: false, opts: DEMO_RULE_OPTIONS });
  expect(f.places).toMatch(/^The account reaches liquidation when markets are down \d+\.\d%\. Your first stop (would only trigger at|would trigger earlier, at) −\d+\.\d%\.$/);
});
