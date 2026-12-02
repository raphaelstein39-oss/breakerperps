// Minimal Solana JSON-RPC over VITE_RPC_URL (key-less Helius secure URL).

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

let nextId = 1;

export async function rpcCall<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  if (res.status === 429) throw new RequestError("The Solana RPC is rate limiting requests. Wait a few seconds and try again.", 429);
  if (!res.ok) throw new RequestError(`Solana RPC ${method} failed with HTTP ${res.status}.`, res.status);
  const body = (await res.json()) as { result?: T; error?: { message: string } };
  if (body.error) throw new RequestError(`Solana RPC ${method}: ${body.error.message}`);
  return body.result as T;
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

export async function getAccount(url: string, address: string): Promise<AccountData | null> {
  const r = await rpcCall<{ value: null | { data: [string, string]; owner: string; executable: boolean } }>(url, "getAccountInfo", [
    address,
    { encoding: "base64", commitment: "confirmed" },
  ]);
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

export function getSignatures(url: string, address: string, limit: number): Promise<SignatureInfo[]> {
  return rpcCall(url, "getSignaturesForAddress", [address, { limit, commitment: "confirmed" }]);
}

export interface TransactionInfo {
  slot: number;
  blockTime: number | null;
  meta: { err: unknown; logMessages: string[] | null } | null;
}

export function getTransaction(url: string, signature: string): Promise<TransactionInfo | null> {
  return rpcCall(url, "getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
}

export async function getLatestBlockhash(url: string): Promise<{ blockhash: string; lastValidBlockHeight: bigint }> {
  const r = await rpcCall<{ value: { blockhash: string; lastValidBlockHeight: number } }>(url, "getLatestBlockhash", [{ commitment: "confirmed" }]);
  return { blockhash: r.value.blockhash, lastValidBlockHeight: BigInt(r.value.lastValidBlockHeight) };
}

/** Waits until the signature is confirmed; throws if it failed or did not land in time. */
export async function confirmSignature(url: string, signature: string, timeoutMs = 90_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const r = await rpcCall<{ value: ({ err: unknown; confirmationStatus: string | null } | null)[] }>(url, "getSignatureStatuses", [[signature]]);
    const status = r.value[0];
    if (status?.err) throw new RequestError(`The transaction failed on chain: ${JSON.stringify(status.err)}`);
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new RequestError("The transaction was not confirmed in time. Check it in the explorer before trying again.");
}
