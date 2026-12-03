import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { accountScenarios } from "../../packages/core/src/scenarios";
import { evaluate, type StressAccount } from "../../packages/core/src/stress";
import type { Leg } from "../src/account";
import { badge, clampShock, DEMO_OPENING_SHOCK, demoLegs, moveLabel, movesLine, scenarioSlider, stopRows, stopSentence, triggerChip } from "../src/stress-view";

// SPEC 8.1 and the design handoff, screen 1.
const r2 = (n: number) => Number(n.toFixed(2));
const paired = DEMO_SCENARIOS[0]!;
const nvdaOnly = DEMO_SCENARIOS.find((s) => s.id === "NVDA")!;

test("the sample opens at SOL −4.2%: starting 3.11×, in this scenario 1.69×, neither position reaches its stop", () => {
  expect(DEMO_OPENING_SHOCK).toBe(4.2);
  expect(r2(evaluate(DEMO_ACCOUNT, paired, 0).buffer)).toBe(3.11);
  expect(r2(evaluate(DEMO_ACCOUNT, paired, DEMO_OPENING_SHOCK).buffer)).toBe(1.69);
  const rows = stopRows(demoLegs(), paired, DEMO_OPENING_SHOCK);
  expect(rows.map((r) => [r.symbol, r.move, r.status])).toEqual([
    ["NVDA", "−3.0%", "Stop not reached"],
    ["SOL", "−4.2%", "Stop not reached"],
  ]);
  expect(stopSentence(rows)).toBe("Neither position reaches its stop.");
  expect(movesLine(demoLegs(), paired, DEMO_OPENING_SHOCK)).toBe("NVDA −3.0% / SOL −4.2%");
});

test("stop rows: the sample's stop prices and the reached state when NVDA alone falls 5%", () => {
  const rows = stopRows(demoLegs(), nvdaOnly, 5);
  expect(rows.map((r) => [r.symbol, r.stopPrice?.toFixed(2), r.stopMove, r.status])).toEqual([
    ["NVDA", "143.30", "−5.0%", "Stop level reached"],
    ["SOL", "66.30", "−8.0%", "Stop not reached"],
  ]);
  expect(stopSentence(rows)).toBe("One of 2 stop levels is reached. A reached level is not a fill.");
});

test("a position without a stop says so; no stops at all says so", () => {
  const legs = demoLegs().map((l) => (l.symbol === "SOL" ? { ...l, stops: [] } : l));
  const rows = stopRows(legs, paired, 1);
  expect(rows.find((r) => r.symbol === "SOL")!.status).toBe("No stop set");
  expect(stopSentence(stopRows(demoLegs().map((l) => ({ ...l, stops: [] })), paired, 1))).toBe("No position has a stop in the account data.");
});

test("moves are signed: a rise shows plus, a fall minus", () => {
  expect(moveLabel(4.2)).toBe("−4.2%");
  expect(moveLabel(-3)).toBe("+3.0%");
  expect(moveLabel(0)).toBe("0.0%");
  const legs: Leg[] = demoLegs();
  const rise = accountScenarios(DEMO_ACCOUNT.positions)[1]!;
  expect(movesLine(legs, rise, 5)).toBe("NVDA +5.0% / SOL +5.0%");
  expect(stopRows(legs, rise, 5).map((r) => r.move)).toEqual(["+5.0%", "+5.0%"]);
});

test("the trigger chip follows the phase and the buffer", () => {
  expect(triggerChip(1.69, 2.2, "proposed")).toEqual({ text: "Below the proposed trigger of 2.20×", tone: "trigger" });
  expect(triggerChip(2.5, 2.2, "armed")).toEqual({ text: "Above the armed trigger of 2.20×", tone: "with" });
  expect(triggerChip(0.95, 2.2, "proposed")).toEqual({ text: "Liquidation level crossed at 1.00×", tone: "liq" });
});

test("the slider maximum belongs to the selected scenario; switching clamps the move", () => {
  const acct: StressAccount = { ec: 1_000, mm: 200, positions: [{ symbol: "SOL", units: 100, mark: 100, maintenanceRate: 0.02 }] };
  const [fall, rise] = accountScenarios(acct.positions);
  expect(scenarioSlider(acct, fall!)).toBe(11); // liquidation at about −8.2%, plus a quarter
  expect(scenarioSlider(acct, rise!)).toBe(50); // a rise only gains
  expect(clampShock(30, 11)).toBe(11);
  expect(clampShock(4.2, 11)).toBe(4.2);
  // Owner decision, 3 December (REPORT-H5): the sample follows SPEC 8.1 too, liquidation plus a
  // quarter, at least 9%: both markets fall 9% (as drawn), SOL only 18%, NVDA only 10%.
  expect(scenarioSlider(DEMO_ACCOUNT, paired, true)).toBe(9);
  expect(scenarioSlider(DEMO_ACCOUNT, DEMO_SCENARIOS.find((s) => s.id === "SOL")!, true)).toBe(18);
  expect(scenarioSlider(DEMO_ACCOUNT, nvdaOnly, true)).toBe(10);
});

test("ticker badges are neutral initials, no logo", () => {
  expect(badge("SOL")).toBe('<span class="badge" aria-hidden="true">SO</span>');
  expect(badge("NVDA")).toBe('<span class="badge" aria-hidden="true">NV</span>');
  expect(badge("<x>")).not.toContain("<x>");
});

test("with several stops, the row shows the one a move against the position reaches first", () => {
  const sol = demoLegs().find((l) => l.symbol === "SOL")!;
  const stops = [60, 68, 64].map((triggerPrice) => ({ triggerPrice, status: "active", kind: "stop" as const }));
  const long = stopRows([{ ...sol, stops }], paired, 1)[0]!;
  expect(long.stopPrice).toBe(68);
  const short = stopRows([{ ...sol, side: "short", units: -400, stops: [80, 76, 90].map((triggerPrice) => ({ triggerPrice, status: "active", kind: "stop" as const })) }], paired, 1)[0]!;
  expect(short.stopPrice).toBe(76);
});
