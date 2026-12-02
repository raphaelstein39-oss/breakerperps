import { describe, expect, test } from "bun:test";
import { crossing, evaluate, withRule, worstAccepted, type StressAccount } from "../src/stress";
import { DEMO_ACCOUNT, DEMO_SCENARIOS } from "../src/demo";

// Every expected number below is from SPEC.md section 10 (reference scenario).
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const paired = DEMO_SCENARIOS.find((s) => s.id === "paired")!;
const solOnly = DEMO_SCENARIOS.find((s) => s.id === "SOL")!;

describe("demo account at rest", () => {
  test("IM 3,793, MM 1,896, buffer 3.11x", () => {
    const at0 = evaluate(DEMO_ACCOUNT, paired, 0);
    expect(Math.round(at0.mm)).toBe(1896);
    expect(Math.round(at0.mm * 2)).toBe(3793);
    expect(round(at0.buffer, 2)).toBe(3.11);
    expect(at0.ec).toBe(5900);
  });
});

describe("risk-off day without Breaker", () => {
  test("liquidatable at NVDA -4.4%, SOL -6.2%", () => {
    const s = crossing(DEMO_ACCOUNT, paired, 1, 20)!;
    expect(round(s, 1)).toBe(6.2);
    expect(round(s * paired.factors.NVDA!, 1)).toBe(4.4);
  });
  test("at the full scenario EC 1,242, MM 1,790", () => {
    const r = evaluate(DEMO_ACCOUNT, paired, 7);
    expect(Math.round(r.ec)).toBe(1242);
    expect(Math.round(r.mm)).toBe(1790);
    expect(round(7 * paired.factors.NVDA!, 1)).toBe(5);
  });
});

describe("rule below 2.2x, sell up to 175 NVDA", () => {
  const rule = { symbol: "NVDA", maxUnits: 175, threshold: 2.2 };
  test("trip at NVDA -2.0%, SOL -2.7%, NVDA mark 147.89, buffer after 3.4x", () => {
    const r = withRule(DEMO_ACCOUNT, paired, 7, rule)!;
    expect(round(r.tripAt, 1)).toBe(2.7);
    expect(round(r.tripAt * paired.factors.NVDA!, 1)).toBe(2.0);
    expect(round(r.tripPrice, 2)).toBe(147.89);
    expect(round(r.bufferAfterTrip, 1)).toBe(3.4);
    expect(r.soldUnits).toBe(175);
  });
  test("price limit at trip 145.68 (1.5%)", () => {
    const r = withRule(DEMO_ACCOUNT, paired, 7, rule)!;
    expect(round(r.tripPrice * (1 - 0.015), 2)).toBe(145.68);
  });
  test("at the full scenario EC 2,038, MM 1,163", () => {
    const r = withRule(DEMO_ACCOUNT, paired, 7, rule)!;
    expect(Math.round(r.ec)).toBe(2038);
    expect(Math.round(r.mm)).toBe(1163);
  });
  test("liquidatable at NVDA -6.3%, SOL -8.9%", () => {
    const s = crossing(DEMO_ACCOUNT, paired, 1, 20, rule)!;
    expect(round(s, 1)).toBe(8.9);
    expect(round(s * paired.factors.NVDA!, 1)).toBe(6.3);
  });
  test("a precomputed trip point gives the same reading", () => {
    const tripAt = crossing(DEMO_ACCOUNT, paired, 2.2, 99);
    expect(withRule(DEMO_ACCOUNT, paired, 7, rule, tripAt)).toEqual(withRule(DEMO_ACCOUNT, paired, 7, rule)!);
    expect(withRule(DEMO_ACCOUNT, paired, 7, rule, null)).toBeNull();
    expect(withRule(DEMO_ACCOUNT, paired, 7, rule, 5)!.tripAt).toBe(5);
  });
  test("before the trip point there is no rule effect", () => {
    expect(withRule(DEMO_ACCOUNT, paired, 2.5, rule)).toBeNull();
  });
});

describe("v1 allowlist: the SOL leg instead", () => {
  const rule = { symbol: "SOL", maxUnits: 400, threshold: 2.2 };
  test("selling all 400 SOL at the same trip point gives 3.15x", () => {
    const r = withRule(DEMO_ACCOUNT, paired, 3, rule)!;
    expect(round(r.bufferAfterTrip, 2)).toBe(3.15);
  });
  test("a maximum above the position sells the whole position, no more", () => {
    const big = withRule(DEMO_ACCOUNT, paired, 3, { symbol: "SOL", maxUnits: 1000, threshold: 2.2 })!;
    expect(big.soldUnits).toBe(400);
    expect(round(big.bufferAfterTrip, 2)).toBe(3.15);
  });
  test("and moves liquidation to NVDA -7.3%, SOL -10.3%", () => {
    const s = crossing(DEMO_ACCOUNT, paired, 1, 20, rule)!;
    expect(round(s, 1)).toBe(10.3);
    expect(round(s * paired.factors.NVDA!, 1)).toBe(7.3);
  });
});

test("reducing a leg that is not moving: 118 NVDA while only SOL falls, -14.2% to -15.7%", () => {
  expect(round(crossing(DEMO_ACCOUNT, solOnly, 1, 30)!, 1)).toBe(14.2);
  const rule = { symbol: "NVDA", maxUnits: 118, threshold: 2.2 };
  expect(round(crossing(DEMO_ACCOUNT, solOnly, 1, 30, rule)!, 1)).toBe(15.7);
});

describe("worst accepted outcome (SPEC.md section 8)", () => {
  test("minimum quantity at exactly the price limit still raises the buffer", () => {
    const at = evaluate(DEMO_ACCOUNT, paired, 2.734);
    const w = worstAccepted(DEMO_ACCOUNT, paired, 2.734, { symbol: "SOL", minUnits: 320, limitBps: 150 });
    // 320 SOL at mark x (1 - 1.5%), taker fee 0.035% on the fill.
    const mark = 72.07 * (1 - 0.02734);
    const floor = mark * (1 - 0.015);
    const ec = at.ec - 320 * (mark - floor) - 320 * floor * 0.00035;
    const mm = at.mm - 320 * mark * 0.02;
    expect(w.ec).toBeCloseTo(ec, 6);
    expect(w.mm).toBeCloseTo(mm, 6);
    expect(w.buffer).toBeGreaterThan(at.buffer);
  });
  test("a short buys back at the price limit above mark", () => {
    const acct: StressAccount = {
      ec: 1000,
      mm: 100,
      positions: [{ symbol: "BTC", units: -2, mark: 100, maintenanceRate: 0.0125 }],
    };
    const all = { id: "all", label: "All markets fall", primary: "BTC", factors: { BTC: 1 } };
    const w = worstAccepted(acct, all, 0, { symbol: "BTC", minUnits: 1, limitBps: 120 });
    expect(w.ec).toBeCloseTo(1000 - 1 * (101.2 - 100) - 101.2 * 0.00035, 9);
    expect(w.mm).toBeCloseTo(100 - 100 * 0.0125, 9);
  });
});

test("the 0% reading is the snapshot's EC and MM, whatever the per-position rates", () => {
  const acct: StressAccount = {
    ec: 412_247.01,
    mm: 1_234.5,
    positions: [
      { symbol: "SOL", units: 10, mark: 70, maintenanceRate: 0.02 },
      { symbol: "BTC", units: -0.5, mark: 90_000, maintenanceRate: 0.0125 },
    ],
  };
  const all = { id: "all", label: "All markets fall", primary: "SOL", factors: { SOL: 1, BTC: 1 } };
  const r = evaluate(acct, all, 0);
  expect(r.ec).toBe(412_247.01);
  expect(r.mm).toBe(1_234.5);
  // A short gains when prices fall.
  expect(evaluate(acct, all, 10).ec).toBeCloseTo(412_247.01 - 10 * 7 + 0.5 * 9_000, 6);
  // Maintenance margin falls with notional on both sides.
  expect(evaluate(acct, all, 10).mm).toBeCloseTo(1_234.5 - 0.02 * 10 * 7 - 0.0125 * 0.5 * 9_000, 6);
});
