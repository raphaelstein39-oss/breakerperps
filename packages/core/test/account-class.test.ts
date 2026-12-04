import { expect, test } from "bun:test";
import type { Leg } from "../../../app/src/account";
import { classifyAccount, sentenceAgrees, type AccountClass } from "../src/account-class";

// REPORT-H9: an account's class for the count of the largest Phoenix accounts. The class is read
// from the stress test's own finding (stressFinding) in the scenario the page opens on for a real
// account: every market moves alike, in the direction that lowers the buffer more, at most 50%.
// Synthetic accounts only; no address and no real account in the repo.

const leg = (symbol: string, units: number, mark: number, stops: number[] = []): Leg => ({
  symbol,
  assetId: symbol === "SOL" ? 1 : symbol === "ETH" ? 2 : 3,
  side: units > 0 ? "long" : "short",
  lots: BigInt(Math.round(units * 100)),
  units,
  baseLotsDecimals: 2,
  mark,
  maintenanceRate: 0.02,
  notional: Math.abs(units) * mark,
  stops: stops.map((triggerPrice) => ({ triggerPrice, status: "active", kind: "stop" as const })),
  reducible: true,
});
// Two longs: 28,800 + 30,000 of notional, maintenance 2%: mm 1,176. With ec 3,000 the buffer is
// 2.55x and both markets falling together reach 1.00x at about −3.2%.
const sol = (stops: number[] = []) => leg("SOL", 400, 72, stops);
const eth = (stops: number[] = []) => leg("ETH", 10, 3000, stops);
const mm = 1176;

const cases: { name: string; legs: Leg[]; ec: number; mm: number; want: AccountClass }[] = [
  { name: "no stop", legs: [sol(), eth()], ec: 3000, mm, want: "noStop" },
  { name: "stops further away than liquidation", legs: [sol([72 * 0.9]), eth([3000 * 0.85])], ec: 3000, mm, want: "stopsBeyond" },
  { name: "a stop first", legs: [sol([72 * 0.99]), eth([3000 * 0.85])], ec: 3000, mm, want: "stopFirst" },
  { name: "liquidation not reached within 50%", legs: [sol([72 * 0.99]), eth()], ec: 40_000, mm, want: "notReached" },
  { name: "only one market", legs: [sol([72 * 0.99])], ec: 3000, mm: 576, want: "singleMarket" },
  { name: "no position", legs: [], ec: 3000, mm: 0, want: "noPosition" },
  // Long SOL 28,800 and short ETH 45,000: rising markets lower the buffer more, so the account
  // opens on "Markets rise". The short's stop 2% above its mark is reached first; the long's stop
  // below its mark is on the far side of the move and never reached.
  { name: "long and short mixed, the short's stop first", legs: [leg("SOL", 400, 72, [72 * 0.95]), leg("ETH", -15, 3000, [3000 * 1.02])], ec: 3000, mm: 1476, want: "stopFirst" },
  { name: "long and short mixed, only a stop on the far side", legs: [leg("SOL", 400, 72, [72 * 0.95]), leg("ETH", -15, 3000)], ec: 3000, mm: 1476, want: "stopsBeyond" },
];

for (const c of cases) {
  test(`H9: ${c.name} -> ${c.want}`, () => {
    const r = classifyAccount(c.legs, { ec: c.ec, mm: c.mm });
    expect(r.cls).toBe(c.want);
    // The same calculation as the finding on the stress test: the class agrees with its sentence.
    if (r.finding) expect(sentenceAgrees(r.cls, r.finding.sentence)).toBe(true);
  });
}

test("H9: the places behind each class", () => {
  const beyond = classifyAccount([sol([72 * 0.9]), eth([3000 * 0.85])], { ec: 3000, mm });
  expect(beyond.liq).not.toBeNull();
  expect(beyond.firstStop!).toBeGreaterThan(beyond.liq!);
  const first = classifyAccount([sol([72 * 0.99]), eth([3000 * 0.85])], { ec: 3000, mm });
  expect(first.firstStop!).toBeLessThanOrEqual(first.liq!);
  expect(first.firstStop!).toBeCloseTo(1, 6);
  const none = classifyAccount([sol(), eth()], { ec: 3000, mm });
  expect(none.firstStop).toBeNull();
  expect(none.stops).toBe(0);
  const far = classifyAccount([sol([72 * 0.99]), eth()], { ec: 40_000, mm });
  expect(far.liq).toBeNull();
  expect(far.buffer).toBeCloseTo(40_000 / mm, 9);
});

test("H9: the mixed account opens on rising markets", () => {
  const r = classifyAccount([leg("SOL", 400, 72), leg("ETH", -15, 3000, [3000 * 1.02])], { ec: 3000, mm: 1476 });
  expect(r.scenario).toBe("Markets rise");
  expect(r.markets).toBe(2);
});

test("H9: maintenance margin of zero with an open position is not classed", () => {
  expect(() => classifyAccount([sol(), eth()], { ec: 3000, mm: 0 })).toThrow(/maintenance margin/);
});

// REPORT-H12 tasks 3 and 4 (H64, H65): the finding's wording changed; the classes did not. The class
// still agrees with the sentence the stress test shows.
test("H12: a first stop at about the same point as the liquidation level is still stopFirst", () => {
  const liq = classifyAccount([sol(), eth()], { ec: 3000, mm }).liq!;
  // The SOL stop 0.002 points before the level: both show the same value after rounding.
  const r = classifyAccount([sol([72 * (1 - (liq - 0.002) / 100)]), eth([3000 * 0.85])], { ec: 3000, mm });
  expect(r.cls).toBe("stopFirst");
  expect(r.finding!.sentence).toMatch(/^The SOL stop level is reached at about the same point as the liquidation level, at markets −\d+\.\d%\.$/);
  expect(sentenceAgrees(r.cls, r.finding!.sentence)).toBe(true);
});

test("H12: the rising buffer's sentence is notReached", () => {
  expect(sentenceAgrees("notReached", "In this scenario the buffer rises, so the account does not reach the liquidation level.")).toBe(true);
});

// REPORT-H14 task 1 (H71): a first stop just after the liquidation level with the same shown value.
// The class stays stopsBeyond (classOf unchanged, H9's method); the sentence is the same-point one.
test("H71: a first stop just after the level with the same shown value is stopsBeyond, at about the same point", () => {
  const liq = classifyAccount([sol(), eth()], { ec: 3000, mm }).liq!;
  const r = classifyAccount([sol([72 * (1 - (liq + 0.002) / 100)]), eth([3000 * 0.85])], { ec: 3000, mm });
  // Precondition: the stop comes after the level and shows the same value.
  const ev = r.finding!.events;
  const level = ev.find((e) => e.kind === "liq")!;
  const stop = ev.find((e) => e.kind === "stop" && e.symbol === "SOL")!;
  expect(stop.s).toBeGreaterThan(level.s);
  expect(stop.at).toBe(level.at);
  expect(r.cls).toBe("stopsBeyond");
  expect(r.finding!.sentence).toMatch(/^The SOL stop level is reached at about the same point as the liquidation level, at markets −\d+\.\d%\.$/);
  expect(sentenceAgrees(r.cls, r.finding!.sentence)).toBe(true);
});
