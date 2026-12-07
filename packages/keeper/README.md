# Keeper

Finds armed Breaker rules on chain, simulates `trip` for each, and in send
mode sends it when the simulation succeeds (SPEC.md section 7).

```sh
cd packages/keeper
bun run dry-run                 # one pass, simulate and log only
bun run start                   # dry run, a pass every 5 seconds
KEEPER_KEYPAIR_PATH=/path/keeper.json bun run start -- --send
```

- `HELIUS_RPC_URL`: required, never printed. Any Solana JSON-RPC endpoint;
  the keeper uses its own, not the web app's (SPEC.md section 7). The
  package scripts load it from `../../.env`; on Fly.io it is a Fly secret.
  Log lines are JSON; every line is redacted for the URL and any `api-key=`.
- Dry run is the default. It never opens a keypair file. The simulation's fee
  payer is the address in `KEEPER_PUBLIC_KEY` if set (an address only, never
  a key), otherwise the rule's own wallet; nothing is signed. If the payer
  holds no SOL, the `observed` line says so in a sentence.
- Send mode needs both `--send` and `KEEPER_KEYPAIR_PATH`; with one missing it
  refuses to start. The keeper key holds only SOL for fees.
- Compute unit limit: simulated use plus 20%, at least 300,000, at most
  1,400,000.
- Priority fee: `getRecentPrioritizationFees` for the trip's writable
  accounts, 75th percentile (nearest rank) of the values above zero, clamped
  to `KEEPER_PRIORITY_FEE_MIN` and `KEEPER_PRIORITY_FEE_MAX` micro-lamports
  per compute unit (defaults 10,000 and 2,000,000). The simulation carries no
  price; the sent transaction does. On 3 December the BTC accounts' recent
  fees gave the floor, 10,000.
- After a send only that rule waits until its transaction is confirmed,
  failed or its blockhash expired; it is skipped until then. Other rules are
  simulated meanwhile.
- No rule is stopped for good. A send refused before it went out, or one that
  never landed, does not count: the next pass simulates again. After a
  transaction that landed and failed, the rule waits 30 seconds, then 60,
  doubling up to 10 minutes; it is still simulated meanwhile. A success or a
  new nonce resets the wait. The wait lives in memory; a restart resets it.
- Reported outcomes are confirmed ones only: `tripped`, `trip failed`. Each
  pass logs a `status` line per rule with `lastObserved` (the latest
  simulation), `secondsSinceSimulation` and `lastConfirmedExecution` as
  separate values.
- Arena addresses are derived like the program does (`[seed, index as u16
  LE]`, packages/core/src/trip.ts). The TypeScript SDK 0.11.1 uses a one-byte
  index, which gives different addresses for any arena after the header.
- No Telegram.
