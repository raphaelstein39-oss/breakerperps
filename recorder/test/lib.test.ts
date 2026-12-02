import { describe, expect, test } from "bun:test";
import {
  backoffMs,
  openMarkets,
  parseRetryAfterMs,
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

describe("selectAccounts", () => {
  const c = (authority: string, rank: number, markets: string[]): Candidate => ({
    authority,
    rank,
    markets,
  });

  test("prefers accounts with two or more markets, then fills by rank", () => {
    const candidates = [
      c("a", 1, ["SOL"]),
      c("b", 2, ["SOL", "BTC"]),
      c("c", 3, []),
      c("d", 4, ["ETH", "NVDA", "SOL"]),
      c("e", 5, ["BTC"]),
    ];
    const picked = selectAccounts(candidates, 3);
    expect(picked.map((p) => p.authority)).toEqual(["b", "d", "a"]);
  });

  test("never picks accounts without open positions", () => {
    const picked = selectAccounts([c("a", 1, []), c("b", 2, ["SOL"])], 5);
    expect(picked.map((p) => p.authority)).toEqual(["b"]);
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
