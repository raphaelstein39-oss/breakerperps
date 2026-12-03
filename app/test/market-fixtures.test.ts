import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { legsFromTraderState } from "../src/account";
import { marketInfo, marketsNote, type MarketRecording } from "../measure/recorded-markets";

// REPORT-H5 H23: GET /v1/view/exchange/market/SOL and /ETH, recorded under the
// same conditions as the trader state (REPORT-H4 item 5): the response body,
// the time and the slot; no request URL, no headers. The measurement fixtures
// take their lot decimals from these recordings.

const read = (m: string) => readFileSync(new URL(`../measure/fixtures/demo-market-${m}.json`, import.meta.url), "utf8");
const raws = { SOL: read("SOL"), ETH: read("ETH") };
const recs = { SOL: JSON.parse(raws.SOL) as MarketRecording, ETH: JSON.parse(raws.ETH) as MarketRecording };

test("H23: each fixture is the response body with its time and slot, nothing else", () => {
  for (const [sym, r] of Object.entries(recs)) {
    expect(Object.keys(r).sort()).toEqual(["body", "recordedAtUtc", "slot"]);
    expect(r.recordedAtUtc).toMatch(/^2026-12-03T\d\d:\d\d:\d\dZ$/);
    expect(r.body.symbol).toBe(sym);
    // The response carries no top-level slot; its stats snapshot does.
    expect(r.slot).toBe(r.body.statsSnapshot.slot);
  }
});

test("H23: no request URL, RPC address, key or header in the files; the only links are the markets' logo addresses in the body", () => {
  for (const [sym, raw] of Object.entries(raws)) {
    expect([sym, /perp-api|\/v1\/|api-key|api_key|helius|rpc|content-type|user-agent|authorization/i.test(raw)]).toEqual([sym, false]);
    const links = raw.match(/https?:\/\/[^"]*/g) ?? [];
    expect(links).toEqual([(recs as Record<string, MarketRecording>)[sym]!.body.metadata.logoUri]);
  }
});

test("H23: recorded lot decimals SOL 2, ETH 3; the recorded trader state reads as 2.26 SOL and 0.096 ETH with them", () => {
  const markets = [recs.SOL, recs.ETH].map(marketInfo);
  expect(markets).toEqual([
    { symbol: "SOL", assetId: 0, tickSize: 100, baseLotsDecimals: 2 },
    { symbol: "ETH", assetId: 2, tickSize: 100, baseLotsDecimals: 3 },
  ]);
  const state = JSON.parse(readFileSync(new URL("../measure/fixtures/demo-trader-state.json", import.meta.url), "utf8")).body;
  const { legs, skipped } = legsFromTraderState(state, markets);
  expect(skipped).toEqual([]);
  expect(legs.map((l) => [l.symbol, l.lots, l.units, l.baseLotsDecimals])).toEqual([
    ["ETH", 96n, 0.096, 3],
    ["SOL", 226n, 2.26, 2],
  ]);
});

test("H23: the fixture's note labels the lot decimals as recorded, with time and slot", () => {
  expect(marketsNote([recs.SOL, recs.ETH])).toBe(
    `Lot decimals recorded from the Phoenix API (/v1/view/exchange/market/SOL at 2026-12-03 17:13:45 UTC, slot ${recs.SOL.slot}; /v1/view/exchange/market/ETH at 2026-12-03 17:13:48 UTC, slot ${recs.ETH.slot}): SOL 2, ETH 3.`,
  );
});
