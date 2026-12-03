import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { accountScenarios, sliderMax } from "../../packages/core/src/scenarios";
import { stressFinding } from "../src/findings";
import { refreshStressPage, stressChart, stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, moveSubject } from "../src/stress-view";
import { evaluate } from "../../packages/core/src/stress";

// REPORT-H6 H25, SPEC 8.1 (draft 17): in a scenario that moves every market by
// the slider value, the finding, the events, the slider and the axis name the
// move as the markets' move ("markets −17.3%"), not as one market's.

const fall = accountScenarios(DEMO_ACCOUNT.positions)[0]!;
const rule = { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "account", trail: "", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: accountScenarios(DEMO_ACCOUNT.positions), scenario: fall,
  max: sliderMax(DEMO_ACCOUNT, fall), shock: 3, ruleOn: false, rule,
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});

test("H25: the subject of a move: markets when every market moves alike, else the market", () => {
  expect(moveSubject(fall)).toBe("markets");
  expect(moveSubject(accountScenarios(DEMO_ACCOUNT.positions)[1]!)).toBe("markets");
  expect(moveSubject(accountScenarios(DEMO_ACCOUNT.positions)[2]!)).toBe("NVDA");
  // The sample's paired scenario moves NVDA by 5/7 of SOL: SOL's move names it.
  expect(moveSubject(DEMO_SCENARIOS[0]!)).toBe("SOL");
  expect(moveSubject(DEMO_SCENARIOS[1]!)).toBe("SOL");
});

test("H25: finding and events name the markets' move", () => {
  for (const ruleOn of [false, true]) {
    const f = stressFinding({ account: DEMO_ACCOUNT, scenario: fall, legs: demoLegs(), max: input().max, rule, ruleOn, opts: DEMO_RULE_OPTIONS });
    expect(f.events.length).toBeGreaterThan(0);
    for (const e of f.events) expect(e.at).toMatch(/^markets −\d+\.\d%$/);
    expect(f.sentence).not.toMatch(/\b(SOL|NVDA) [−+]\d/);
  }
  const f = stressFinding({ account: DEMO_ACCOUNT, scenario: fall, legs: demoLegs(), max: 4, rule, ruleOn: false, opts: DEMO_RULE_OPTIONS });
  expect(f.sentence).toBe("The buffer stays above 1.00× up to markets −4.0%, the end of this scenario's range.");
});

test("H25: the axis and the marker name the markets' move", () => {
  const i = input();
  const f = stressFinding({ account: i.account, scenario: fall, legs: i.legs, max: i.max, rule, ruleOn: false, opts: DEMO_RULE_OPTIONS });
  const c = stressChart(i, f, evaluate(DEMO_ACCOUNT, fall, 0).buffer, evaluate(DEMO_ACCOUNT, fall, 3).buffer, null, null);
  expect(c.xTick(i.max)).toMatch(/^markets −\d+\.\d%$/);
  expect(c.vline!.label).toBe("Scenario: markets −3.0%");
});

test("H25: the slider's label and value text name the markets' move", () => {
  const html = stressPageHtml(input());
  const doc = new Map<string, { textContent: string; innerHTML: string; className: string; attrs: Record<string, string>; setAttribute: (k: string, v: string) => void }>();
  const el = (id: string) => {
    if (!html.includes(`id="${id}"`)) return null;
    if (!doc.has(id)) {
      const e = { textContent: "", innerHTML: "", className: "", attrs: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v; } };
      doc.set(id, e);
    }
    return doc.get(id) as unknown as HTMLElement;
  };
  refreshStressPage(input(), el);
  expect(doc.get("rangelabel")!.textContent).toBe("Markets price move");
  expect(doc.get("shock")!.attrs["aria-valuetext"]).toMatch(/^markets −3\.0%, buffer /);
});
