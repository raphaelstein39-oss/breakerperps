// Startup: mode, RPC URL, and (send mode only) the keypair. In dry run the
// keypair file is never opened, even when KEEPER_KEYPAIR_PATH is set.

import { createKeyPairSignerFromBytes, type KeyPairSigner } from "@solana/kit";
import { keeperRpcUrl, type Env } from "./env";
import { Keeper } from "./keeper";
import { createLogger, type Logger } from "./log";
import { parseMode, type Mode } from "./mode";
import { Rpc, type Transport } from "./rpc";

const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

export interface StartDeps {
  readFile: (path: string) => Promise<string>;
  write: (line: string) => void;
  transport?: Transport;
}

export interface Started {
  mode: Mode;
  rpc: Rpc;
  log: Logger;
  signer: KeyPairSigner | null;
  keeper: Keeper;
}

export async function start(argv: readonly string[], env: Env, deps: StartDeps): Promise<Started> {
  const mode = parseMode(argv, env);
  const url = keeperRpcUrl(env);
  const log = createLogger([url], deps.write);
  const rpc = new Rpc(url, deps.transport);
  let signer: KeyPairSigner | null = null;
  if (mode.send) {
    const bytes = JSON.parse(await deps.readFile(mode.keypairPath)) as number[];
    if (!Array.isArray(bytes) || bytes.length !== 64) throw new Error("KEEPER_KEYPAIR_PATH must hold a 64-byte keypair as a JSON array.");
    signer = await createKeyPairSignerFromBytes(new Uint8Array(bytes));
    log.info("start", { mode: "send", keeper: signer.address });
  } else {
    log.info("start", { mode: "dry run", note: "no keypair; simulate and log only" });
  }
  return { mode, rpc, log, signer, keeper: new Keeper({ rpc, log, signer }) };
}

/** Logs which cluster the RPC serves, by genesis hash. */
export async function logCluster(s: Started): Promise<void> {
  const genesis = await s.rpc.call<string>("getGenesisHash", []);
  s.log.info("cluster", { genesisHash: genesis, mainnet: genesis === MAINNET_GENESIS });
}
