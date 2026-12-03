// bun run src/main.ts [--once] [--send]
//   HELIUS_RPC_URL       required, never printed
//   KEEPER_KEYPAIR_PATH  required with --send, never opened without it
//   KEEPER_PUBLIC_KEY    optional, dry run: the simulation's fee payer (an address)
//   KEEPER_PRIORITY_FEE_MIN / _MAX  optional, micro-lamports per CU (10,000 / 2,000,000)
//
// Default is a dry run: find armed rules, simulate trip, log. No Telegram.

import { sleepMs } from "../../core/src/retry";
import { logCluster, start } from "./start";

const PASS_INTERVAL_MS = 5_000;

const s = await start(process.argv.slice(2), process.env, {
  readFile: (p) => Bun.file(p).text(),
  write: (line) => console.log(line),
}).catch((e: Error) => {
  // start() errors carry no URL (env.ts, mode.ts); keypair parse errors carry no key bytes.
  console.error(e.message);
  process.exit(2);
});

await logCluster(s);
for (;;) {
  try {
    await s.keeper.tick();
  } catch (e) {
    s.log.info("pass failed", { error: (e as Error).message });
  }
  if (s.mode.once) {
    // --once: wait for a transaction still in flight, so its outcome is logged.
    await s.keeper.settle();
    break;
  }
  await sleepMs(PASS_INTERVAL_MS);
}
