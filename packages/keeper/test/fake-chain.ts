// A JSON-RPC endpoint answering from fixed state, for the keeper's own logic
// (discovery, account resolution, send and confirm loop). It does not stand in
// for Phoenix or Breaker behaviour: simulation results are what the test says
// they are, and the validator runs (REPORT-A) cover the real programs.

import { Rpc } from "../src/rpc";

export interface FakeChainOptions {
  programAccounts?: { pubkey: string; data: Uint8Array }[];
  accounts?: Record<string, Uint8Array>;
  header?: (numArenas: number) => Uint8Array;
  simulate?: (txBase64: string) => { err: unknown; logs: string[]; unitsConsumed: number };
  send?: (txBase64: string) => string;
  statuses?: (signature: string, poll: number) => { err: unknown; confirmationStatus: string | null } | null;
  blockHeight?: (poll: number) => number;
  lastValidBlockHeight?: number;
  /** getRecentPrioritizationFees values, one per slot. */
  fees?: number[];
}

export function fakeChain(o: FakeChainOptions) {
  const requests: { method: string; params: unknown[] }[] = [];
  const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
  let statusPolls = 0;
  let heightPolls = 0;
  const rpc = new Rpc("https://rpc.example/?api-key=FAKE", {
    sleep: async () => undefined,
    fetch: async (_url, init) => {
      const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
      requests.push({ method, params });
      let result: unknown;
      switch (method) {
        case "getProgramAccounts":
          result = (o.programAccounts ?? []).map((a) => ({ pubkey: a.pubkey, account: { data: [b64(a.data), "base64"], owner: params[0], executable: false, lamports: 1 } }));
          break;
        case "getAccountInfo": {
          const addr = params[0] as string;
          const cfg = params[1] as { dataSlice?: { offset: number; length: number } };
          const data = cfg?.dataSlice && o.header ? o.header(1) : o.accounts?.[addr];
          result = { context: { slot: 7 }, value: data ? { data: [b64(data), "base64"], owner: "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih", executable: false, lamports: 1 } : null };
          break;
        }
        case "simulateTransaction":
          result = { context: { slot: 9 }, value: { accounts: null, returnData: null, ...o.simulate!(params[0] as string) } };
          break;
        case "getLatestBlockhash":
          result = { context: { slot: 9 }, value: { blockhash: "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N", lastValidBlockHeight: o.lastValidBlockHeight ?? 100 } };
          break;
        case "sendTransaction":
          result = o.send!(params[0] as string);
          break;
        case "getSignatureStatuses":
          result = { context: { slot: 9 }, value: [o.statuses ? o.statuses((params[0] as string[])[0]!, statusPolls++) : null] };
          break;
        case "getBlockHeight":
          result = o.blockHeight ? o.blockHeight(heightPolls++) : 50;
          break;
        case "getRecentPrioritizationFees":
          result = (o.fees ?? []).map((f, i) => ({ slot: 1000 + i, prioritizationFee: f }));
          break;
        case "getGenesisHash":
          result = "LocaLGenesis1111111111111111111111111111111";
          break;
        default:
          throw new Error(`fake chain: unexpected ${method}`);
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
    },
  });
  return { rpc, requests };
}
