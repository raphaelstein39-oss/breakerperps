import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { legsFromTraderState, traderIdentity, type MarketInfo } from "../src/account";

// REPORT-H4 item 5: the recorded /v1/trader/state response of the owner's
// demo account. The file holds the response body, the time of the recording
// and the slot; no RPC address, no request or response headers.

const raw = readFileSync(new URL("../measure/fixtures/demo-trader-state.json", import.meta.url), "utf8");
const rec = JSON.parse(raw) as { recordedAtUtc: string; slot: number; body: { slot: number; authority: string } };
// Lot decimals are not part of the response; these are set (as in test/account.test.ts).
const MARKETS: MarketInfo[] = [
  { symbol: "SOL", assetId: 0, tickSize: 100, baseLotsDecimals: 2 },
  { symbol: "ETH", assetId: 2, tickSize: 100, baseLotsDecimals: 3 },
];

test("item 5: the fixture is the response body with its date and slot, nothing else", () => {
  expect(Object.keys(rec).sort()).toEqual(["body", "recordedAtUtc", "slot"]);
  expect(rec.recordedAtUtc).toMatch(/^2026-12-03T\d\d:\d\d:\d\dZ$/);
  expect(rec.slot).toBe(rec.body.slot);
  expect(raw).not.toMatch(/https?:\/\/|api-key|helius|content-type|user-agent/i);
});

test("item 5: the recorded response is the demo account with 2.26 SOL and 0.096 ETH long in trader account 0", () => {
  expect(traderIdentity(rec.body)).toEqual({ authority: "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU", traderPdaIndex: 0 });
  const { legs, skipped } = legsFromTraderState(rec.body, MARKETS);
  expect(skipped).toEqual([]);
  expect(legs.map((l) => [l.symbol, l.side, l.lots, l.units])).toEqual([
    ["ETH", "long", 96n, 0.096],
    ["SOL", "long", 226n, 2.26],
  ]);
  expect(legs.every((l) => l.reducible)).toBe(true);
});
