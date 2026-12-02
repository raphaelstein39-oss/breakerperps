# Gate result

Brief: `GATE-TEST.md`. Status: not started.

## Environment

- Date run:
- Toolchain: see `docs/SETUP.md`
- rise-public commit:
- Cached mainnet binaries (program, hash, fetched at):

## Results

| ID | Test | Result (pass / fail / not run) | Error text or notes |
|---|---|---|---|
| G1 | PDA with permission places reduce-only market order | | |
| G2 | Hawkeye read after the order, same instruction | | |
| G3 | Fill below `min_base_lots_to_fill` | | |
| G4 | Order that would increase or flip the position | | |
| G5a | Post-check fails on purpose; permission still has 1 action | | |
| G5b | Valid call; order fills, remaining actions 0 | | |
| G5c | Second valid call; rejected by Phoenix | | |
| G6 | Call after permission expired | | |
| G7 | Call after permission revoked | | |
| G8 | Account already below maintenance margin | | |
| G9 | Other trader account or other subaccount | | |
| G10 | Price outside execution band or closed market | | |

## Proof of the permission path

- Primary position authority of the trader account during the tests (must be the trader wallet):
- Transactions assembled with compute budget instruction, real signatures, default LiteSVM limits:

## Cost and size of `trip_probe`

- Compute units:
- Number of accounts:
- Serialized transaction size (bytes):
- Address lookup table needed:

## Assumptions

Each marked as: verified by test, read in source (file and line), or guessed.

## Logs
