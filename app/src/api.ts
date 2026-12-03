// Phoenix public API (CORS allows any origin, checked 2 December 2026).
// A 429 is retried with backoff before the user sees a message.

import { withRetry } from "../../packages/core/src/retry";
import type { MarketInfo } from "./account";
import { defaultTransport, isRateLimited, RequestError, type Transport } from "./rpc";

export const PHOENIX_API = "https://perp-api.phoenix.trade";

function apiGet<T>(path: string, t: Transport): Promise<T> {
  return withRetry(
    async () => {
      const res = await t.fetch(PHOENIX_API + path);
      if (res.status === 429) throw new RequestError("The Phoenix API is rate limiting requests. Wait a minute and try again.", 429);
      if (res.status === 404) throw new RequestError("No Phoenix trader account for this address.", 404);
      if (!res.ok) throw new RequestError(`The Phoenix API returned HTTP ${res.status}.`, res.status);
      return (await res.json()) as T;
    },
    { retryable: isRateLimited, sleep: t.sleep },
  );
}

export function fetchTraderState(authority: string, t: Transport = defaultTransport): Promise<unknown> {
  return apiGet(`/v1/trader/state/${encodeURIComponent(authority)}`, t);
}

export async function fetchMarkets(t: Transport = defaultTransport): Promise<MarketInfo[]> {
  const raw = await apiGet<{ symbol: string; assetId: number; tickSize: number; baseLotsDecimals: number }[]>("/v1/view/exchange/markets", t);
  return raw.map((m) => ({ symbol: m.symbol, assetId: m.assetId, tickSize: m.tickSize, baseLotsDecimals: m.baseLotsDecimals }));
}
