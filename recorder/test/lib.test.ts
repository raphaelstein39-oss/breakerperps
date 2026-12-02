import { describe, expect, test } from "bun:test";
import {
  backoffMs,
  bufferRatio,
  maxMarketsInOneSubaccount,
  openMarkets,
  parseRetryAfterMs,
  planMarkets,
  rotate,
  selectAccounts,
  type Candidate,
} from "../src/lib";

function traderState(subaccounts: { symbol: string; lots: string }[][]): unknown {
  return {
    authority: "A",
    snapshot: {
      subaccounts: subaccounts.map((positions, i) => ({
        subaccountIndex: i,
        positions: positions.map((p) => ({ symbol: p.symbol, basePositionLots: p.lots })),
      })),
    },
  };
}

describe("openMarkets", () => {
  test("collects symbols with non-zero positions across subaccounts", () => {
    const state = traderState([
      [
        { symbol: "SOL", lots: "400" },
        { symbol: "BTC", lots: "0" },
      ],
      [{ symbol: "NVDA", lots: "-35" }],
    ]);
    expect(openMarkets(state)).toEqual(["NVDA", "SOL"]);
  });

  test("counts a market held in two subaccounts once", () => {
    const state = traderState([[{ symbol: "SOL", lots: "1" }], [{ symbol: "SOL", lots: "2" }]]);
    expect(openMarkets(state)).toEqual(["SOL"]);
  });

  test("returns an empty list for unexpected shapes", () => {
    expect(openMarkets(null)).toEqual([]);
    expect(openMarkets({ snapshot: {} })).toEqual([]);
    expect(openMarkets({ snapshot: { subaccounts: [{ positions: "x" }] } })).toEqual([]);
  });
});

describe("maxMarketsInOneSubaccount", () => {
  test("counts open markets per subaccount and returns the largest count", () => {
    const state = traderState([
      [{ symbol: "SOL", lots: "1" }],
      [
        { symbol: "BTC", lots: "-2" },
        { symbol: "ETH", lots: "3" },
        { symbol: "XRP", lots: "0" },
      ],
    ]);
    expect(maxMarketsInOneSubaccount(state)).toBe(2);
  });

  test("two subaccounts with one market each do not count as two", () => {
    const state = traderState([[{ symbol: "SOL", lots: "1" }], [{ symbol: "BTC", lots: "1" }]]);
    expect(maxMarketsInOneSubaccount(state)).toBe(1);
  });

  test("is 0 for unexpected shapes", () => {
    expect(maxMarketsInOneSubaccount(null)).toBe(0);
  });
});

describe("bufferRatio", () => {
  const withMargin = (subs: [number, number][]): unknown => ({
    snapshot: {
      subaccounts: subs.map(([ec, mm]) => ({
        margin: { effectiveCollateral: { value: ec }, maintenanceMargin: { value: mm } },
      })),
    },
  });

  test("is effective collateral over maintenance margin", () => {
    expect(bufferRatio(withMargin([[3000, 1000]]))).toBe(3);
  });

  test("takes the weakest subaccount and ignores subaccounts without margin", () => {
    expect(bufferRatio(withMargin([[5000, 1000], [10, 0], [2200, 1000]]))).toBe(2.2);
  });

  test("is null when no subaccount has maintenance margin", () => {
    expect(bufferRatio(withMargin([[10, 0]]))).toBeNull();
    expect(bufferRatio(null)).toBeNull();
  });
});

describe("selectAccounts", () => {
  const c = (authority: string, rank: number, maxInOneSubaccount: number): Candidate => ({
    authority,
    rank,
    markets: [],
    maxInOneSubaccount,
  });

  test("keeps only accounts with two or more markets in one subaccount, by rank", () => {
    const candidates = [c("a", 3, 2), c("b", 1, 1), c("c", 2, 4), c("d", 4, 0)];
    expect(selectAccounts(candidates, 5).map((p) => p.authority)).toEqual(["c", "a"]);
  });

  test("caps at the requested count", () => {
    const candidates = [c("a", 1, 2), c("b", 2, 2), c("c", 3, 2)];
    expect(selectAccounts(candidates, 2).map((p) => p.authority)).toEqual(["a", "b"]);
  });
});

describe("planMarkets", () => {
  test("riskiest accounts' markets first, the rest round-robin", () => {
    const plan = planMarkets(["SOL", "BTC"], ["BTC", "ETH", "HYPE", "SOL", "ZEC"], 0, 4);
    expect(plan.picked).toEqual(["SOL", "BTC", "ETH", "HYPE"]);
    expect(plan.nextCursor).toBe(2);
  });

  test("priority takes at most half the budget, rounded up", () => {
    const plan = planMarkets(["A", "B", "C", "D"], ["A", "B", "C", "D", "E", "F"], 0, 4);
    expect(plan.picked).toEqual(["A", "B", "C", "D"].slice(0, 2).concat(["C", "D"]));
  });

  test("continues the round-robin at the cursor", () => {
    const plan = planMarkets(["A"], ["A", "B", "C", "D"], 2, 3);
    expect(plan.picked).toEqual(["A", "D", "B"]);
    expect(plan.nextCursor).toBe(1);
  });

  test("never returns a market twice and handles a budget larger than the list", () => {
    const plan = planMarkets(["B"], ["A", "B"], 0, 10);
    expect(plan.picked).toEqual(["B", "A"]);
  });
});

describe("parseRetryAfterMs", () => {
  test("reads seconds", () => {
    expect(parseRetryAfterMs("7", 0)).toBe(7000);
  });

  test("reads an HTTP date relative to now", () => {
    const now = Date.parse("2026-12-02T20:00:00Z");
    expect(parseRetryAfterMs("Wed, 02 Dec 2026 20:00:10 GMT", now)).toBe(10000);
  });

  test("returns null for missing or invalid values", () => {
    expect(parseRetryAfterMs(null, 0)).toBeNull();
    expect(parseRetryAfterMs("soon", 0)).toBeNull();
  });
});

describe("rotate", () => {
  test("starts at the cursor and wraps around", () => {
    expect(rotate(["A", "B", "C", "D"], 2)).toEqual(["C", "D", "A", "B"]);
  });

  test("wraps a cursor past the end", () => {
    expect(rotate(["A", "B", "C"], 7)).toEqual(["B", "C", "A"]);
  });

  test("handles an empty list", () => {
    expect(rotate([], 3)).toEqual([]);
  });
});

describe("backoffMs", () => {
  test("doubles from 5 s and caps at 60 s", () => {
    expect(backoffMs(0)).toBe(5000);
    expect(backoffMs(1)).toBe(10000);
    expect(backoffMs(3)).toBe(40000);
    expect(backoffMs(10)).toBe(60000);
  });
});
