# Keeper

Finds armed Breaker rules on chain, simulates `trip` for each, and in send
mode sends it when the simulation succeeds (SPEC.md section 7).

```sh
cd packages/keeper
bun run dry-run                 # one pass, simulate and log only
bun run start                   # dry run, a pass every 5 seconds
KEEPER_KEYPAIR_PATH=/path/keeper.json bun run start -- --send
```

- `HELIUS_RPC_URL` (from `../../.env`): required, never printed. Log lines
  are JSON; every line is redacted for the URL and any `api-key=`.
- Dry run is the default. It never opens a keypair file. The simulation's fee
  payer is the rule's own wallet (nothing is signed); if that wallet holds no
  SOL the simulation reports `AccountNotFound`.
- Send mode needs both `--send` and `KEEPER_KEYPAIR_PATH`; with one missing it
  refuses to start. The keeper key holds only SOL for fees.
- Compute unit limit: simulated use plus 20%, at least 300,000, at most
  1,400,000. No priority fee is set.
- After a send the keeper waits until the transaction is confirmed, failed,
  or its blockhash expired, before it touches anything else. At most 3 sends
  per rule per process (the count resets on restart).
- Reported outcomes are confirmed ones only: `tripped`, `trip failed`. Each
  pass logs a `status` line per rule with `lastObserved` (the latest
  simulation) and `lastConfirmedExecution` as separate values.
- Arena addresses are derived like the program does (`[seed, index as u16
  LE]`, packages/core/src/trip.ts). The TypeScript SDK 0.11.1 uses a one-byte
  index, which gives different addresses for any arena after the header.
- No Telegram.
