import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { accountScenarios } from "../../packages/core/src/scenarios";
import { evaluate, withRule, type StressAccount } from "../../packages/core/src/stress";
import type { Leg } from "../src/account";
import { pointsBetween, stressFinding, type FindingInput } from "../src/findings";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H5 H20, SPEC 8.1 (draft 15): the finding as one sentence and the
// events along the scenario's path, from the same calculation as the chart
// line (evaluate, tripPoint, withRule, crossing). Expected values for the
// sample account are SPEC section 10's, as the order states them.

const [paired, solOnly, nvdaOnly] = DEMO_SCENARIOS as [typeof DEMO_SCENARIOS[0], typeof DEMO_SCENARIOS[0], typeof DEMO_SCENARIOS[0]];
const rule = { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const sample = (over: Partial<FindingInput> = {}): FindingInput => ({
  account: DEMO_ACCOUNT,
  scenario: paired,
  legs: demoLegs(),
  max: scenarioSlider(DEMO_ACCOUNT, over.scenario ?? paired, true),
  rule,
  ruleOn: false,
  opts: DEMO_RULE_OPTIONS,
  ...over,
});
const brief = (f: ReturnType<typeof stressFinding>) => f.events.map((e) => [e.n, e.kind, e.at, e.text]);

test("H20: sample, rule effect off: liquidated before either stop; liquidation, NVDA stop 0.8 points later, SOL stop", () => {
  const f = stressFinding(sample());
  expect(f.sentence).toBe("This account can be liquidated before either stop triggers.");
  expect(brief(f)).toEqual([
    [1, "liq", "SOL −6.2%", "Liquidation level. The buffer reaches 1.00×."],
    [2, "stop", "SOL −7.0%", "NVDA stop at $143.30, 0.8 percentage points after the liquidation level."],
    [3, "stop", "SOL −8.0%", "SOL stop at $66.30, 1.8 percentage points after the liquidation level."],
  ]);
});

test("H20: sample, rule effect on: liquidation moves from −6.2% to −7.6%; sale at −2.8% from 2.18× to 2.54×", () => {
  const f = stressFinding(sample({ ruleOn: true }));
  expect(f.sentence).toBe("With the rule, the liquidation level moves from SOL −6.2% to SOL −7.6%.");
  expect(brief(f)).toEqual([
    [1, "sale", "SOL −2.8%", "Breaker sells 200 SOL: buffer 2.18× to 2.54×."],
    [2, "liq", "SOL −6.2%", "Liquidation level without the rule. The buffer reaches 1.00×."],
    [3, "stop", "SOL −7.0%", "NVDA stop at $143.30 is reached."],
    [4, "liqWith", "SOL −7.6%", "Liquidation level with the rule, instead of SOL −6.2%."],
    [5, "stop", "SOL −8.0%", "SOL stop at $66.30, 0.4 percentage points after the liquidation level with the rule."],
  ]);
});

test("H20: a stop level is reached first (sample, NVDA only, range 10% by SPEC 8.1)", () => {
  const f = stressFinding(sample({ scenario: nvdaOnly }));
  expect(f.sentence).toBe("The NVDA stop level is reached first, at NVDA −5.0%, before the liquidation level at NVDA −7.8%.");
  expect(brief(f)).toEqual([
    [1, "stop", "NVDA −5.0%", "NVDA stop at $143.30 is reached."],
    [2, "liq", "NVDA −7.8%", "Liquidation level. The buffer reaches 1.00×."],
  ]);
});

test("H20: the liquidation level is not reached within the slider range", () => {
  const f = stressFinding(sample({ scenario: solOnly, max: 9 }));
  expect(f.sentence).toBe("The buffer stays above 1.00× up to SOL −9.0%, the end of this scenario's range.");
  expect(brief(f)).toEqual([[1, "stop", "SOL −8.0%", "SOL stop at $66.30 is reached."]]);
  expect(f.liq).toBeNull();
});

test("H20: an account without stops", () => {
  const f = stressFinding(sample({ legs: demoLegs().map((l) => ({ ...l, stops: [] })) }));
  expect(f.sentence).toBe("This account has no stops and can be liquidated at SOL −6.2%.");
  expect(brief(f)).toEqual([[1, "liq", "SOL −6.2%", "Liquidation level. The buffer reaches 1.00×."]]);
  expect(f.stopsInAccount).toBe(0);
});

test("H20: a scenario that raises the buffer says so, with and without the rule's effect", () => {
  const rise = accountScenarios(DEMO_ACCOUNT.positions)[1]!;
  for (const ruleOn of [false, true]) {
    const f = stressFinding(sample({ scenario: rise, max: 50, ruleOn }));
    expect(f.sentence).toBe("In this scenario the buffer rises, so the account does not reach the liquidation level.");
    expect(f.events).toEqual([]);
  }
});

test("H20: the sentence is worded for the number of stops", () => {
  const one = demoLegs().map((l) => (l.symbol === "NVDA" ? { ...l, stops: [] } : l));
  // SOL alone with its stop at −8.0% and liquidation at −6.2%: liquidated before its one stop.
  expect(stressFinding(sample({ legs: one })).sentence).toBe("This account can be liquidated before its stop triggers.");
  // Four positions with stops beyond the liquidation level: "any of its 4 stops", and only the first three are events.
  const extra = (symbol: string, pct: number): Leg => ({ ...demoLegs()[0]!, symbol, units: 1, lots: 1n, mark: 100, notional: 100, maintenanceRate: 0, stops: [{ triggerPrice: 100 * (1 - pct / 100), status: "active", kind: "stop" }], reducible: false });
  // Listed out of path order (ETH before BTC, SOL before NVDA): events follow the path.
  const legs = [...demoLegs(), extra("ETH", 8.9), extra("BTC", 8.5)];
  const account: StressAccount = { ...DEMO_ACCOUNT, positions: [...DEMO_ACCOUNT.positions, { symbol: "BTC", units: 1, mark: 100, maintenanceRate: 0 }, { symbol: "ETH", units: 1, mark: 100, maintenanceRate: 0 }] };
  const scenario = { ...paired, factors: { ...paired.factors, BTC: 1, ETH: 1 } };
  const f = stressFinding(sample({ legs, account, scenario }));
  expect(f.sentence).toBe("This account can be liquidated before any of its 4 stops triggers.");
  expect(f.events.filter((e) => e.kind === "stop").map((e) => e.symbol)).toEqual(["NVDA", "SOL", "BTC"]);
  expect(f.stopsInAccount).toBe(4);
});

test("H20: with the rule's effect, a trigger not reached in range and a liquidation beyond the range", () => {
  expect(stressFinding(sample({ scenario: solOnly, max: 5, ruleOn: true })).sentence).toBe(
    "The buffer stays above the trigger of 2.20× up to SOL −5.0%, so the rule does not act in this range.",
  );
  // Without the effect, nothing lies in a range that short: the SOL stop (−8.0%) is beyond it.
  expect(stressFinding(sample({ scenario: solOnly, max: 5 })).events).toEqual([]);
  const f = stressFinding(sample({ scenario: solOnly, max: 18, ruleOn: true }));
  expect(f.sentence).toBe("With the rule, the account stays above the liquidation level up to SOL −18.0%; without it, it reaches the liquidation level at SOL −14.2%.");
  expect(f.events.map((e) => e.kind)).toEqual(["sale", "stop", "liq"]);
  expect(stressFinding(sample({ rule: null, ruleOn: true })).sentence).toBe("The rule has no position in this account to reduce.");
});

test("H20: every event sits on the chart's own line", () => {
  const off = stressFinding(sample());
  const on = stressFinding(sample({ ruleOn: true }));
  const liq = off.events.find((e) => e.kind === "liq")!;
  expect(liq.s).toBe(off.liq!);
  expect(evaluate(DEMO_ACCOUNT, paired, liq.s).buffer).toBeCloseTo(1, 6);
  expect(liq.b).toBe(1);
  const lw = on.events.find((e) => e.kind === "liqWith")!;
  expect(withRule(DEMO_ACCOUNT, paired, lw.s, rule, undefined, DEMO_RULE_OPTIONS)!.buffer).toBeCloseTo(1, 6);
  const sale = on.events.find((e) => e.kind === "sale")!;
  const w = withRule(DEMO_ACCOUNT, paired, sale.s, rule, undefined, DEMO_RULE_OPTIONS)!;
  expect([sale.s, sale.b]).toEqual([w.tripAt, w.bufferAfterTrip]);
  // A stop event is where the scenario's price of its market meets the stop level.
  const nvda = off.events.find((e) => e.symbol === "NVDA")!;
  expect(evaluate(DEMO_ACCOUNT, paired, nvda.s).prices.NVDA).toBeCloseTo(143.298, 3);
  // Its marker sits on the axis, below its vertical line.
  expect(nvda.b).toBe(0);
  for (const e of [...off.events, ...on.events]) expect(e.text + e.at).not.toMatch(/trip/i);
});

test("H20: points between two events are the difference of the values shown, not of the exact ones", () => {
  // Shown: −7.0% and −6.2%, so 0.8 points; the exact difference, 0.88, would round to 0.9.
  expect(pointsBetween(7.04, 6.16)).toBe("0.8");
  expect(pointsBetween(7, 6.157598684316776)).toBe("0.8");
});

test("H20: a stop the path moves away from is no event (a short's stop above the mark while prices fall)", () => {
  const short = demoLegs().map((l) => (l.symbol === "NVDA" ? { ...l, side: "short" as const, stops: [{ triggerPrice: 160, status: "active", kind: "stop" as const }] } : l));
  const f = stressFinding(sample({ legs: short }));
  expect(f.events.filter((e) => e.kind === "stop").map((e) => e.symbol)).toEqual(["SOL"]);
});

// REPORT-H10 task 2 (H51), SPEC 8.1 (draft 23): below 1.00x Phoenix can liquidate; the model does not
// simulate a liquidation, so no wording of the finding says "is liquidated".
test("H51: no finding source says the account is liquidated", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(import.meta.dir, "../src/findings.ts"), "utf8");
  expect(src).not.toMatch(/\bis (not )?liquidated\b/);
  // REPORT-H12 task 3 (H64), SPEC 8.1 (draft 27): no finding says the account cannot be liquidated.
  expect(src).not.toMatch(/cannot be liquidated/);
});
