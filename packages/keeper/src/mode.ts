// Dry run is the default: no keypair, simulate and log only. Sending needs
// both --send and KEEPER_KEYPAIR_PATH (SPEC.md section 7, owner's rule of
// 3 December). A keypair path without --send stays a dry run and the file is
// not opened.

import type { Env } from "./env";

export type Mode = { send: false; once: boolean } | { send: true; once: boolean; keypairPath: string };

export function parseMode(argv: readonly string[], env: Env): Mode {
  let send = false;
  let once = false;
  for (const a of argv) {
    if (a === "--send") send = true;
    else if (a === "--once") once = true;
    else throw new Error(`Unknown argument ${a}. Use --once for a single pass, --send to send (needs KEEPER_KEYPAIR_PATH).`);
  }
  if (!send) return { send: false, once };
  const keypairPath = env.KEEPER_KEYPAIR_PATH?.trim();
  if (!keypairPath) throw new Error("Refusing to start in send mode: KEEPER_KEYPAIR_PATH is not set. Without --send the keeper runs as a dry run.");
  return { send: true, once, keypairPath };
}
