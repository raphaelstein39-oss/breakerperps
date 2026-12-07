import { expect, test } from "bun:test";
import { confirmSignature, getAccount, rpcCall, RequestError, type Transport } from "../src/rpc";

const URL = "https://rpc.example/secure";

/** A transport whose fetch answers from a queue and whose sleep only records. */
function transport(responses: (() => Response)[]) {
  const slept: number[] = [];
  const bodies: { method: string; params: unknown[] }[] = [];
  let i = 0;
  const t: Transport = {
    fetch: (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      const next = responses[Math.min(i++, responses.length - 1)]!;
      return next();
    }) as unknown as typeof fetch,
    sleep: async (ms) => void slept.push(ms),
  };
  return { t, slept, bodies };
}
const json = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });
const limited = () => new Response("Too Many Requests", { status: 429 });

test("a 429 is retried with backoff and the result is returned", async () => {
  const x = transport([limited, limited, json({ jsonrpc: "2.0", id: 1, result: 42 })]);
  expect(await rpcCall<number>(URL, "getSlot", [], x.t)).toBe(42);
  expect(x.slept).toEqual([500, 1000]);
  expect(x.bodies.map((b) => b.method)).toEqual(["getSlot", "getSlot", "getSlot"]);
});

test("after four 429s the user gets the rate-limit message, without the URL", async () => {
  const x = transport([limited]);
  const err = await rpcCall(URL, "getSlot", [], x.t).catch((e) => e);
  expect(err).toBeInstanceOf(RequestError);
  expect((err as RequestError).status).toBe(429);
  expect((err as Error).message).toContain("rate limiting");
  expect((err as Error).message).not.toContain("rpc.example");
  expect(x.bodies.length).toBe(4);
});

test("other HTTP errors and JSON-RPC errors are not retried", async () => {
  const a = transport([() => new Response("", { status: 503 })]);
  await expect(rpcCall(URL, "getSlot", [], a.t)).rejects.toThrow("The Solana RPC answered with HTTP 503.");
  expect(a.bodies.length).toBe(1);
  const b = transport([json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Invalid param" } })]);
  await expect(rpcCall(URL, "getSlot", [], b.t)).rejects.toThrow("The Solana RPC returned an error: Invalid param."); // B1: SPEC 8d draft 60, no method
  expect(b.bodies.length).toBe(1);
});

test("getAccount decodes base64 data and reports a missing account as null", async () => {
  const x = transport([
    json({ result: { value: { data: ["AQID", "base64"], owner: "Owner1111", executable: false } } }),
    json({ result: { value: null } }),
  ]);
  expect(await getAccount(URL, "Addr", x.t)).toEqual({ data: new Uint8Array([1, 2, 3]), owner: "Owner1111", executable: false });
  expect(await getAccount(URL, "Missing", x.t)).toBeNull();
  expect(x.bodies[0]!.params[1]).toEqual({ encoding: "base64", commitment: "confirmed" });
});

test("confirmSignature returns on confirmed and throws on failed or expired", async () => {
  const ok = transport([json({ result: { value: [{ err: null, confirmationStatus: "confirmed" }] } })]);
  await confirmSignature(URL, "sig", 100n, ok.t);

  const failed = transport([json({ result: { value: [{ err: { InstructionError: [2, { Custom: 7001 }] }, confirmationStatus: "confirmed" }] } })]);
  await expect(confirmSignature(URL, "sig", 100n, failed.t)).rejects.toThrow("failed on chain");

  const expired = transport([json({ result: { value: [null] } }), json({ result: 101 }), json({ result: { value: [null] } })]);
  await expect(confirmSignature(URL, "sig", 100n, expired.t)).rejects.toThrow("expired");
});

test("confirmSignature keeps asking for 15 s after the blockhash expired before it gives up (review F3)", async () => {
  const late = transport([json({ result: { value: [null] } }), json({ result: 101 }), ...Array(5).fill(json({ result: { value: [null] } })), json({ result: { value: [{ err: null, confirmationStatus: "confirmed" }] } })]);
  await confirmSignature(URL, "sig", 100n, late.t);
  const expired = transport([json({ result: { value: [null] } }), json({ result: 101 }), json({ result: { value: [null] } })]);
  await expect(confirmSignature(URL, "sig", 100n, expired.t)).rejects.toThrow("expired");
  expect(expired.slept.reduce((a, b) => a + b, 0)).toBe(15_000);
});
