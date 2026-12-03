// Measurement only (REPORT-H5 H23). The recorded Phoenix API responses of
// GET /v1/view/exchange/market/SOL and /ETH (fixtures/demo-market-*.json:
// body only, with the time and the slot of the recording; the response has no
// top-level slot, so the slot is its stats snapshot's). Pure functions, so the
// unit tests read them without the measurement build.

import type { MarketInfo } from "../src/account";

export interface MarketRecording {
  recordedAtUtc: string;
  slot: number;
  body: { symbol: string; assetId: number; tickSize: number; baseLotsDecimals: number; statsSnapshot: { slot: number }; metadata: { logoUri: string } };
}

export const marketInfo = (r: MarketRecording): MarketInfo => ({ symbol: r.body.symbol, assetId: r.body.assetId, tickSize: r.body.tickSize, baseLotsDecimals: r.body.baseLotsDecimals });

const utc = (iso: string) => iso.replace("T", " ").replace("Z", " UTC");

export const marketsNote = (rs: MarketRecording[]): string =>
  `Lot decimals recorded from the Phoenix API (${rs.map((r) => `/v1/view/exchange/market/${r.body.symbol} at ${utc(r.recordedAtUtc)}, slot ${r.slot}`).join("; ")}): ${rs.map((r) => `${r.body.symbol} ${r.body.baseLotsDecimals}`).join(", ")}.`;
