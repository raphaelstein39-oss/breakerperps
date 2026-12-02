# Decisions

One line per decision: date, decision, reason. Newest at the bottom. See `CLAUDE.md`.

| Date | Decision | Reason |
|---|---|---|
| 2026-12-02 | rise-public is a git submodule at `vendor/rise-public`, pinned to `930d600`, never edited | Pin and "unchanged" are verifiable from the submodule hash; keeps 24 MB of upstream code out of our history |
| 2026-12-02 | `programs/breaker` is a standalone Cargo package (no root workspace) with the example's `Cargo.lock` | Same dependency versions as the tested upstream example |
| 2026-12-02 | The fork keeps the example's program ID for now | A new ID needs a keypair that the owner holds; decided before deploy |
| 2026-12-02 | Provisional, owner to decide: recorder takes trader states every 30 s, market stats and order books round-robin in the remaining time of each window | 20 accounts hold 45 markets; at about 1 request per second sustained the API cannot serve all markets every 30 s (each market about every 4.5 min) |
