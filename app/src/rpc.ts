// Minimal Solana JSON-RPC over VITE_RPC_URL (key-less Helius secure URL).
// A 429 is retried with backoff (packages/core/src/retry.ts); error messages
// never contain the URL.

import { waitForConfirmation, type SignatureStatus } from "../../packages/core/src/confirm";
import { sleepMs, withRetry } from "../../packages/core/src/retry";

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** H147 (SPEC 8d): the transaction landed and failed on chain; `err` is the chain's reason. */
export class ChainFailure extends RequestError {
  constructor(readonly err: unknown) {
    super(`The transaction failed on chain: ${JSON.stringify(err)}`);
  }
}

export interface Transport {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
  /** The time limit of one request in ms; RPC_TIMEOUT_MS when not given (tests give a short one). */
  timeoutMs?: number;
}

/** Auftrag Stufe C 3: the limit of one RPC request, 30 s as in the keeper (packages/keeper/src/rpc.ts). */
export const RPC_TIMEOUT_MS = 30_000;

export const defaultTransport: Transport = { fetch: (input, init) => globalThis.fetch(input, init), sleep: sleepMs };

export const isRateLimited = (e: unknown) => e instanceof RequestError && e.status === 429;

let nextId = 1;

export async function rpcCall<T>(url: string, method: string, params: unknown[], t: Transport = defaultTransport): Promise<T> {
  return withRetry(
    async () => {
      const limit = t.timeoutMs ?? RPC_TIMEOUT_MS;
      let res: Response;
      try {
        res = await t.fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
          signal: AbortSignal.timeout(limit),
        });
      } catch (e) {
        // Auftrag Stufe C 3, SPEC 8d "Texts for errors without a reason of their own" (draft 54): a hanging request or a
        // network error, in the app's words. The method's name goes to the console, not into the page; never the URL.
        const timedOut = e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError");
        console.warn(`Solana RPC ${method}: ${timedOut ? `no answer within ${limit} ms` : "not reached"}`);
        if (timedOut) throw new RequestError(`The Solana RPC did not answer within ${limit / 1000} seconds.`);
        throw new RequestError("The Solana RPC could not be reached.");
      }
      if (res.status === 429) throw new RequestError("The Solana RPC is rate limiting requests. Wait a few seconds and try again.", 429);
      // B1 (Auftrag Stufe D 1, SPEC 8d draft 60): the texts on the page name no method; the method goes to the console.
      if (!res.ok) {
        console.warn(`Solana RPC ${method}: HTTP ${res.status}`);
        throw new RequestError(`The Solana RPC answered with HTTP ${res.status}.`, res.status);
      }
      const body = (await res.json()) as { result?: T; error?: { message: string } };
      if (body.error) {
        const reason = String(body.error.message ?? "").trim();
        console.warn(`Solana RPC ${method}: ${reason}`);
        throw new RequestError(`The Solana RPC returned an error: ${reason.replace(/\.$/, "")}.`);
      }
      return body.result as T;
    },
    { retryable: isRateLimited, sleep: t.sleep },
  );
}

/**
 * H98: simulates exactly these bytes (sigVerify false, so the empty signature slot is fine;
 * replaceRecentBlockhash false, so the transaction's own blockhash is used). Nothing is sent.
 */
export async function simulateTransaction(
  url: string,
  tx: Uint8Array,
  t: Transport = defaultTransport,
): Promise<{ err: unknown; logs: string[]; unitsConsumed: number | null }> {
  let bin = "";
  for (const b of tx) bin += String.fromCharCode(b);
  const r = await rpcCall<{ value: { err: unknown; logs: string[] | null; unitsConsumed?: number } }>(
    url,
    "simulateTransaction",
    [btoa(bin), { encoding: "base64", sigVerify: false, replaceRecentBlockhash: false, commitment: "confirmed" }],
    t,
  );
  return { err: r.value.err ?? null, logs: r.value.logs ?? [], unitsConsumed: r.value.unitsConsumed ?? null };
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface AccountData {
  data: Uint8Array;
  owner: string;
  executable: boolean;
}

export async function getAccount(url: string, address: string, t: Transport = defaultTransport): Promise<AccountData | null> {
  const r = await rpcCall<{ value: null | { data: [string, string]; owner: string; executable: boolean } }>(
    url,
    "getAccountInfo",
    [address, { encoding: "base64", commitment: "confirmed" }],
    t,
  );
  if (!r.value) return null;
  return { data: base64ToBytes(r.value.data[0]), owner: r.value.owner, executable: r.value.executable };
}

export interface SignatureInfo {
  signature: string;
  slot: number;
  err: unknown;
  blockTime: number | null;
  confirmationStatus: "processed" | "confirmed" | "finalized" | null;
}

export function getSignatures(url: string, address: string, limit: number, t: Transport = defaultTransport): Promise<SignatureInfo[]> {
  return rpcCall(url, "getSignaturesForAddress", [address, { limit, commitment: "confirmed" }], t);
}

export interface TransactionInfo {
  slot: number;
  blockTime: number | null;
  meta: { err: unknown; logMessages: string[] | null } | null;
}

export function getTransaction(url: string, signature: string, t: Transport = defaultTransport): Promise<TransactionInfo | null> {
  return rpcCall(url, "getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }], t);
}

export async function getLatestBlockhash(url: string, t: Transport = defaultTransport): Promise<{ blockhash: string; lastValidBlockHeight: bigint }> {
  const r = await rpcCall<{ value: { blockhash: string; lastValidBlockHeight: number } }>(url, "getLatestBlockhash", [{ commitment: "confirmed" }], t);
  return { blockhash: r.value.blockhash, lastValidBlockHeight: BigInt(r.value.lastValidBlockHeight) };
}

/** Waits until the signature is confirmed; throws if it failed on chain or its blockhash expired before it landed. */
export async function confirmSignature(url: string, signature: string, lastValidBlockHeight: bigint, t: Transport = defaultTransport): Promise<void> {
  const outcome = await waitForConfirmation({
    signature,
    lastValidBlockHeight,
    getStatus: async (sig) =>
      (await rpcCall<{ value: (SignatureStatus | null)[] }>(url, "getSignatureStatuses", [[sig], { searchTransactionHistory: false }], t)).value[0] ?? null,
    getBlockHeight: async () => BigInt(await rpcCall<number>(url, "getBlockHeight", [{ commitment: "confirmed" }], t)),
    sleep: t.sleep,
  });
  if (outcome.status === "failed") throw new ChainFailure(outcome.err);
  if (outcome.status === "expired")
    throw new RequestError("The transaction expired before it was confirmed: its blockhash is no longer valid, so it will not land. Nothing changed; you can try again.");
}
