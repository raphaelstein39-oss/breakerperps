import { expect, test } from "bun:test";
import { Rpc } from "../src/rpc";

const URL = "https://rpc.example/?api-key=K";
const ok = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));

test("429 is retried with growing backoff, then the result is returned", async () => {
  const sleeps: number[] = [];
  let n = 0;
  const rpc = new Rpc(URL, {
    fetch: async () => (++n < 3 ? new Response("", { status: 429 }) : ok(42)),
    sleep: async (ms) => void sleeps.push(ms),
  });
  expect(await rpc.call<number>("getSlot", [])).toBe(42);
  expect(n).toBe(3);
  expect(sleeps).toEqual([500, 1000]);
});

test("persistent 429, other HTTP errors, JSON-RPC errors and network failures give messages without the URL", async () => {
  const sleeps: number[] = [];
  const persistent = new Rpc(URL, { fetch: async () => new Response("", { status: 429 }), sleep: async (ms) => void sleeps.push(ms) });
  await expect(persistent.call("getSlot", [])).rejects.toThrow("rate limited (HTTP 429)");
  expect(sleeps).toEqual([500, 1000, 2000, 4000, 8000]);

  let calls = 0;
  const http500 = new Rpc(URL, { fetch: async () => (calls++, new Response("", { status: 500 })), sleep: async () => undefined });
  await expect(http500.call("getSlot", [])).rejects.toThrow("RPC getSlot failed: HTTP 500");
  expect(calls).toBe(1);

  const rpcErr = new Rpc(URL, {
    fetch: async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Transaction simulation failed" } })),
    sleep: async () => undefined,
  });
  await expect(rpcErr.call("sendTransaction", [])).rejects.toThrow("RPC sendTransaction error -32002: Transaction simulation failed");

  const down = new Rpc(URL, {
    fetch: async () => {
      throw new Error(`Unable to connect to ${URL}`);
    },
    sleep: async () => undefined,
  });
  const e = await down.call("getSlot", []).catch((x: Error) => x);
  expect((e as Error).message).toBe("RPC getSlot failed: no response");
});

test("requests are JSON-RPC 2.0 POSTs to the URL", async () => {
  let seen: { url: string; body: unknown } | null = null;
  const rpc = new Rpc(URL, {
    fetch: async (url, init) => {
      seen = { url, body: JSON.parse(String(init?.body)) };
      return ok("hash");
    },
    sleep: async () => undefined,
  });
  await rpc.call("getGenesisHash", []);
  expect(seen!).toEqual({ url: URL, body: { jsonrpc: "2.0", id: 1, method: "getGenesisHash", params: [] } });
});
