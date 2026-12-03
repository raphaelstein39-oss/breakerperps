// Startup: mode, RPC URL, and (send mode only) the keypair. In dry run the
// keypair file is never opened, even when KEEPER_KEYPAIR_PATH is set.

import { createKeyPairSignerFromBytes, isAddress, type KeyPairSigner } from "@solana/kit";
import { DEFAULT_FEE_BOUNDS, type FeeBounds } from "./fee";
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
  /** Dry run: the simulation's fee payer from KEEPER_PUBLIC_KEY, or null for the rule's wallet. */
  simulationPayer: string | null;
  priorityFee: FeeBounds;
  keeper: Keeper;
}

function feeBounds(env: Env): FeeBounds {
  const read = (name: string, fallback: number) => {
    const v = env[name]?.trim();
    return v ? (/^\d+$/.test(v) ? Number(v) : NaN) : fallback;
  };
  const b = { min: read("KEEPER_PRIORITY_FEE_MIN", DEFAULT_FEE_BOUNDS.min), max: read("KEEPER_PRIORITY_FEE_MAX", DEFAULT_FEE_BOUNDS.max) };
  if (!Number.isSafeInteger(b.min) || !Number.isSafeInteger(b.max) || b.min > b.max)
    throw new Error("KEEPER_PRIORITY_FEE_MIN and KEEPER_PRIORITY_FEE_MAX must be whole numbers of micro-lamports per compute unit, minimum not above maximum.");
  return b;
}

export async function start(argv: readonly string[], env: Env, deps: StartDeps): Promise<Started> {
  const mode = parseMode(argv, env);
  const url = keeperRpcUrl(env);
  const log = createLogger([url], deps.write);
  const rpc = new Rpc(url, deps.transport);
  const priorityFee = feeBounds(env);
  const publicKey = env.KEEPER_PUBLIC_KEY?.trim() || null;
  if (publicKey && !isAddress(publicKey)) throw new Error("KEEPER_PUBLIC_KEY is not a Solana address.");
  let signer: KeyPairSigner | null = null;
  if (mode.send) {
    // Fixed messages only: a parse error could quote the file's content.
    let text: string;
    try {
      text = await deps.readFile(mode.keypairPath);
    } catch {
      throw new Error("KEEPER_KEYPAIR_PATH could not be read.");
    }
    let bytes: unknown;
    try {
      bytes = JSON.parse(text);
    } catch {
      bytes = null;
    }
    if (!Array.isArray(bytes) || bytes.length !== 64 || !bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255))
      throw new Error("KEEPER_KEYPAIR_PATH must hold a 64-byte keypair as a JSON array of numbers.");
    signer = await createKeyPairSignerFromBytes(new Uint8Array(bytes as number[]));
    log.info("start", { mode: "send", keeper: signer.address, priorityFee });
  } else {
    log.info("start", { mode: "dry run", note: "no keypair; simulate and log only", feePayer: publicKey ?? "each rule's wallet", priorityFee });
  }
  const simulationPayer = signer ? null : publicKey;
  return { mode, rpc, log, signer, simulationPayer, priorityFee, keeper: new Keeper({ rpc, log, signer, simulationPayer, priorityFee }) };
}

/** Logs which cluster the RPC serves, by genesis hash. */
export async function logCluster(s: Started): Promise<void> {
  const genesis = await s.rpc.call<string>("getGenesisHash", []);
  s.log.info("cluster", { genesisHash: genesis, mainnet: genesis === MAINNET_GENESIS });
}
