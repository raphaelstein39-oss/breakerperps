// Phoenix public API (CORS allows any origin, checked 2 December 2026).

import type { MarketInfo } from "./account";
import { RequestError } from "./rpc";

export const PHOENIX_API = "https://perp-api.phoenix.trade";

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(PHOENIX_API + path);
  if (res.status === 429) throw new RequestError("The Phoenix API is rate limiting requests. Wait a minute and try again.", 429);
  if (res.status === 404) throw new RequestError("No Phoenix trader account for this address.", 404);
  if (!res.ok) throw new RequestError(`The Phoenix API returned HTTP ${res.status}.`, res.status);
  return (await res.json()) as T;
}

export function fetchTraderState(authority: string): Promise<unknown> {
  return apiGet(`/v1/trader/state/${encodeURIComponent(authority)}`);
}

export async function fetchMarkets(): Promise<MarketInfo[]> {
  const raw = await apiGet<{ symbol: string; assetId: number; tickSize: number; baseLotsDecimals: number }[]>("/v1/view/exchange/markets");
  return raw.map((m) => ({ symbol: m.symbol, assetId: m.assetId, tickSize: m.tickSize, baseLotsDecimals: m.baseLotsDecimals }));
}
