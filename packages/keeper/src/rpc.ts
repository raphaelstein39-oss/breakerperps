// JSON-RPC over HELIUS_RPC_URL. Backs off on 429 (500 ms, doubling, six
// tries). Error messages never contain the URL; the logger redacts it too.

import { sleepMs, withRetry } from "../../core/src/retry";

export interface Transport {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
}

export const defaultTransport: Transport = { fetch: (input, init) => globalThis.fetch(input, init), sleep: sleepMs };

class RateLimited extends Error {}

export class Rpc {
  constructor(
    private readonly url: string,
    readonly transport: Transport = defaultTransport,
  ) {}

  async call<T>(method: string, params: unknown[]): Promise<T> {
    const once = async (): Promise<T> => {
      let res: Response;
      try {
        res = await this.transport.fetch(this.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: AbortSignal.timeout(30_000),
        });
      } catch {
        throw new Error(`RPC ${method} failed: no response`);
      }
      if (res.status === 429) throw new RateLimited(`RPC ${method} rate limited (HTTP 429)`);
      if (!res.ok) throw new Error(`RPC ${method} failed: HTTP ${res.status}`);
      const body = (await res.json()) as { result?: T; error?: { code: number; message: string } };
      if (body.error) throw new Error(`RPC ${method} error ${body.error.code}: ${body.error.message}`);
      return body.result as T;
    };
    return withRetry(once, { attempts: 6, retryable: (e) => e instanceof RateLimited, sleep: this.transport.sleep });
  }
}

export interface AccountData {
  data: Uint8Array;
  owner: string;
}

type RawAccount = { data: [string, string]; owner: string } | null;
const decode = (a: RawAccount): AccountData | null => (a ? { data: new Uint8Array(Buffer.from(a.data[0], "base64")), owner: a.owner } : null);

export async function getAccount(rpc: Rpc, address: string, slice?: { offset: number; length: number }): Promise<AccountData | null> {
  const cfg: Record<string, unknown> = { encoding: "base64", commitment: "confirmed" };
  if (slice) cfg.dataSlice = slice;
  const r = await rpc.call<{ value: RawAccount }>("getAccountInfo", [address, cfg]);
  return decode(r.value);
}

export async function getProgramAccounts(rpc: Rpc, program: string, filters: unknown[]): Promise<{ pubkey: string; account: AccountData }[]> {
  const r = await rpc.call<{ pubkey: string; account: RawAccount }[]>("getProgramAccounts", [program, { encoding: "base64", commitment: "confirmed", filters }]);
  return r.flatMap((x) => {
    const account = decode(x.account);
    return account ? [{ pubkey: x.pubkey, account }] : [];
  });
}
