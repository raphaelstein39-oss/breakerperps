import { expect, test } from "bun:test";
import { fetchMarkets, fetchTraderState } from "../src/api";
import type { Transport } from "../src/rpc";

function transport(responses: (() => Response)[]) {
  const slept: number[] = [];
  const urls: string[] = [];
  let i = 0;
  const t: Transport = {
    fetch: (async (url: string) => {
      urls.push(url);
      return responses[Math.min(i++, responses.length - 1)]!();
    }) as unknown as typeof fetch,
    sleep: async (ms) => void slept.push(ms),
  };
  return { t, slept, urls };
}
const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });

test("trader state: 429 is retried, then the body is returned", async () => {
  const x = transport([() => new Response("", { status: 429 }), ok({ slot: 7 })]);
  expect(await fetchTraderState("Wallet111", x.t)).toEqual({ slot: 7 });
  expect(x.slept).toEqual([500]);
  expect(x.urls[0]).toBe("https://perp-api.phoenix.trade/v1/trader/state/Wallet111");
});

test("trader state: persistent 429 and 404 give user messages", async () => {
  await expect(fetchTraderState("W", transport([() => new Response("", { status: 429 })]).t)).rejects.toThrow("rate limiting");
  const nf = transport([() => new Response("", { status: 404 })]);
  await expect(fetchTraderState("W", nf.t)).rejects.toThrow("No Phoenix trader account for this address.");
  expect(nf.urls.length).toBe(1);
});

test("markets keep only the fields the app uses", async () => {
  const x = transport([ok([{ symbol: "SOL", assetId: 0, tickSize: 100, baseLotsDecimals: 2, extra: true }])]);
  expect(await fetchMarkets(x.t)).toEqual([{ symbol: "SOL", assetId: 0, tickSize: 100, baseLotsDecimals: 2 }]);
});
