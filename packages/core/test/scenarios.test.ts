import { expect, test } from "bun:test";
import { accountScenarios, axisTop, openingScenario, scenarioEffect, sliderMax } from "../src/scenarios";
import { evaluate, type StressAccount } from "../src/stress";

// SPEC.md section 8.1, real accounts: markets fall, markets rise, and the
// largest position moves against the trader. The page opens on whichever of
// the first two lowers the buffer more.

const pos = (symbol: string, units: number, mark: number, rate = 0.0125) => ({ symbol, units, mark, maintenanceRate: rate });
const mm = (ps: ReturnType<typeof pos>[]) => ps.reduce((s, p) => s + p.maintenanceRate * Math.abs(p.units) * p.mark, 0);
const account = (ec: number, ps: ReturnType<typeof pos>[]): StressAccount => ({ ec, mm: mm(ps), positions: ps });

const longOnly = account(20_000, [pos("BTC", 1, 90_000), pos("SOL", 100, 140, 0.02)]);
const shortOnly = account(20_000, [pos("ETH", -10, 3_000, 0.02), pos("SOL", -50, 140, 0.02)]);
// BTC long (45,000) is the largest position, but the two shorts (30,000 + 21,000)
// are larger together, so a rise hurts more than a fall.
const mixed = account(30_000, [pos("BTC", 0.5, 90_000), pos("ETH", -10, 3_000, 0.02), pos("SOL", -150, 140, 0.02)]);

test("three scenarios: markets fall, markets rise, the largest position moves against the trader", () => {
  expect(accountScenarios(longOnly.positions).map((s) => [s.id, s.label])).toEqual([
    ["fall", "Markets fall"],
    ["rise", "Markets rise"],
    ["against", "BTC falls (largest position)"],
  ]);
  expect(accountScenarios(shortOnly.positions)[2]).toMatchObject({ label: "ETH rises (largest position)", factors: { ETH: -1 } });
  const fall = accountScenarios(mixed.positions)[0]!;
  expect(fall.factors).toEqual({ BTC: 1, ETH: 1, SOL: 1 });
  expect(accountScenarios(mixed.positions)[1]!.factors).toEqual({ BTC: -1, ETH: -1, SOL: -1 });
  expect(accountScenarios(mixed.positions)[2]).toMatchObject({ label: "BTC falls (largest position)", factors: { BTC: 1 } });
  // The largest by notional, not the first listed.
  expect(accountScenarios([pos("SOL", 100, 140), pos("BTC", -1, 90_000)])[2]).toMatchObject({ label: "BTC rises (largest position)", primary: "BTC" });
});

test("the opening scenario is whichever of fall and rise lowers the buffer more", () => {
  expect(openingScenario(longOnly, accountScenarios(longOnly.positions)).id).toBe("fall");
  expect(openingScenario(shortOnly, accountScenarios(shortOnly.positions)).id).toBe("rise");
  const sc = accountScenarios(mixed.positions);
  const fallB = evaluate(mixed, sc[0]!, 5).buffer;
  const riseB = evaluate(mixed, sc[1]!, 5).buffer;
  expect(openingScenario(mixed, sc).id).toBe(fallB < riseB ? "fall" : "rise");
  expect(openingScenario(mixed, sc).id).toBe("rise");
});

test("a scenario that raises the buffer says so in words", () => {
  const sc = accountScenarios(longOnly.positions);
  expect(scenarioEffect(longOnly, sc[1]!)).toBe("In this scenario the buffer rises: the positions gain.");
  expect(scenarioEffect(longOnly, sc[0]!)).toBe("");
  expect(scenarioEffect(shortOnly, accountScenarios(shortOnly.positions)[0]!)).toBe("In this scenario the buffer rises: the positions gain.");
});

test("slider maximum: the move to the liquidation level plus a quarter, at least 9%, at most 50%", () => {
  // Liquidation of a 10x-ish account near -8%: 8 x 1.25 = 10.
  const tight = account(1_000, [pos("SOL", 100, 100, 0.02)]);
  const liq = (a: StressAccount) => sliderMax(a, accountScenarios(a.positions)[0]!);
  // EC 1000, MM 200: buffer 1 when 1000 - 100s = 2(100 - s) -> s = 8.16...
  expect(liq(tight)).toBe(Math.ceil(8.163265306 * 1.25));
  expect(liq(account(10_000, [pos("SOL", 100, 100, 0.02)]))).toBe(50); // no liquidation within reach
  expect(liq(account(240, [pos("SOL", 100, 100, 0.02)]))).toBe(9); // liquidation at about 0.8%
  expect(liq(account(4_500, [pos("SOL", 100, 100, 0.02)]))).toBe(50); // 44.9% x 1.25 > 50
});

test("vertical axis follows the starting buffer up to 12x; above that the line is cut off", () => {
  expect(axisTop(3.11, 2.2)).toEqual({ top: expect.closeTo(3.45, 2), cut: false });
  expect(axisTop(8, 2.2).cut).toBe(false);
  expect(axisTop(8, 2.2).top).toBeGreaterThanOrEqual(8);
  expect(axisTop(30, 2.2)).toEqual({ top: 12, cut: true });
  expect(axisTop(12.5, 2.2)).toEqual({ top: 12, cut: true });
});
