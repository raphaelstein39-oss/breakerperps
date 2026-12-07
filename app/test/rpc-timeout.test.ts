import { expect, test } from "bun:test";
import { confirmSignature, getAccount, rpcCall, RequestError, RPC_TIMEOUT_MS, type Transport } from "../src/rpc";
import { awaitConfirmation, NOT_CONFIRMED, outcomeOf } from "../src/send-outcome";

// Auftrag Stufe C 3 (REVIEW-GESAMT A6 + B15): every RPC request of the app has a time limit, 30 s as in the keeper
// (packages/keeper/src/rpc.ts). A request that hangs or a network error ends as a RequestError in the app's words,
// not as a raw TypeError; while a sent transaction is confirmed it is outcome 4 of SPEC 8d (unknown, read again).
// The transport below answers like fetch does: it rejects when its signal aborts, or with fetch's own TypeError.

const URL = "https://rpc.example/secure";
const hanging = (signals: (AbortSignal | undefined)[], timeoutMs?: number): Transport => ({
  timeoutMs,
  sleep: async () => undefined,
  fetch: ((_u: string, init?: RequestInit) => {
    signals.push(init?.signal ?? undefined);
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
  }) as Transport["fetch"],
});
const offline: Transport = { sleep: async () => undefined, fetch: (async () => { throw new TypeError("Failed to fetch"); }) as Transport["fetch"] };
const fails = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

test("the limit is 30 s, as in the keeper", () => {
  expect(RPC_TIMEOUT_MS).toBe(30_000);
});

test("a request that does not answer within the limit ends as a RequestError naming the method", async () => {
  const signals: (AbortSignal | undefined)[] = [];
  const e = await fails(getAccount(URL, "Acc", hanging(signals, 30)));
  expect(signals.length).toBe(1);
  expect(signals[0]).toBeInstanceOf(AbortSignal);
  expect(e).toBeInstanceOf(RequestError);
  expect((e as Error).message).toBe("Solana RPC getAccountInfo did not answer within 0.03 seconds."); // this test's limit; 30 seconds in the app
});

test("a network error ends as a RequestError, not a raw TypeError", async () => {
  const e = await fails(rpcCall(URL, "getSlot", [], offline));
  expect(e).toBeInstanceOf(RequestError);
  expect(e).not.toBeInstanceOf(TypeError);
  expect((e as Error).message).toBe("Solana RPC getSlot could not be reached.");
});

test("while a sent transaction is confirmed: outcome 4 of 8d, read again", async () => {
  for (const t of [hanging([], 30), offline]) {
    const e = await fails(awaitConfirmation(() => confirmSignature(URL, "5ig", 10n, t)));
    expect(outcomeOf(e, "arm")).toEqual({ message: NOT_CONFIRMED, reread: true });
  }
});
