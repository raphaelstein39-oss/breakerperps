import { expect, spyOn, test } from "bun:test";
import { rpcCall, RequestError, type Transport } from "../src/rpc";

// B1 (Auftrag Stufe D 1, N2 of review\i3\REVIEW-STUFE-AB.md; SPEC 8d, draft 60): "An HTTP error: "The Solana RPC
// answered with HTTP <status>." An error from the RPC itself: "The Solana RPC returned an error: <its message>." The
// RPC method's name is not shown to the visitor in any of them; it goes to the console."

const URL = "https://rpc.example/secure";
const answering = (status: number, body: unknown): Transport => ({
  sleep: async () => undefined,
  fetch: (async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as Transport["fetch"],
});
const fails = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

test("an HTTP error says the status without the method; the method only in the console", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  const e = await fails(rpcCall(URL, "getAccountInfo", [], answering(503, {})));
  expect(e).toBeInstanceOf(RequestError);
  expect((e as RequestError).message).toBe("The Solana RPC answered with HTTP 503.");
  expect((e as RequestError).status).toBe(503);
  expect(warn.mock.calls.map((c) => String(c[0]))).toEqual(["Solana RPC getAccountInfo: HTTP 503"]);
  warn.mockRestore();
});

test("an error from the RPC itself says its message without the method; the method only in the console", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  const e = await fails(rpcCall(URL, "getMultipleAccounts", [], answering(200, { jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Invalid param: WrongSize" } })));
  expect(e).toBeInstanceOf(RequestError);
  expect((e as RequestError).message).toBe("The Solana RPC returned an error: Invalid param: WrongSize.");
  expect(warn.mock.calls.map((c) => String(c[0]))).toEqual(["Solana RPC getMultipleAccounts: Invalid param: WrongSize"]);
  warn.mockRestore();
});

test("an RPC message that ends in a full stop gets no second one", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  const e = await fails(rpcCall(URL, "getSlot", [], answering(200, { jsonrpc: "2.0", id: 1, error: { code: -32005, message: "Node is behind." } })));
  expect((e as RequestError).message).toBe("The Solana RPC returned an error: Node is behind.");
  warn.mockRestore();
});

test("no text that reaches the page names an RPC method", async () => {
  const src = await Bun.file(new globalThis.URL("../src/rpc.ts", import.meta.url)).text();
  const thrown = src.split("\n").filter((l) => /throw new RequestError\(/.test(l));
  expect(thrown.length).toBeGreaterThan(3);
  expect(thrown.filter((l) => /\$\{method\}/.test(l))).toEqual([]);
});
