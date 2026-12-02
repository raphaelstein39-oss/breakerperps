# Decisions

One line per decision: date, decision, reason. Newest at the bottom. See `CLAUDE.md`.

| Date | Decision | Reason |
|---|---|---|
| 2026-12-02 | rise-public is a git submodule at `vendor/rise-public`, pinned to `930d600`, never edited | Pin and "unchanged" are verifiable from the submodule hash; keeps 24 MB of upstream code out of our history |
| 2026-12-02 | `programs/breaker` is a standalone Cargo package (no root workspace) with the example's `Cargo.lock` | Same dependency versions as the tested upstream example |
| 2026-12-02 | The fork keeps the example's program ID for now | A new ID needs a keypair that the owner holds; decided before deploy |
| 2026-12-02 | Recorder watches only the 14 accounts (of the first 20) with two or more open markets in one subaccount, trader state every 30 s | Only these are two-leg cross-margin cases that Shadow can replay |
| 2026-12-02 | Recorder fetches mark stats and order books only for the crypto markets of those accounts: first the markets of the accounts with the lowest effective collateral / maintenance margin (up to half the window), the rest round-robin | v1 reduces only crypto legs; the riskiest accounts are the ones likely to cross a threshold |
| 2026-12-02 | Mark stats stay a separate request | Trader state has no mark price per position (only `positionValue` and `liquidationPrice`); the order book has `mid`, not mark |
| 2026-12-02 | Recorder spaces requests at least 1.1 s apart | API sustains about 1 request per second; owner asked to stay below that |
| 2026-12-02 | Breaker is MIT licensed; the rise-public notice stays with the derived code | Owner's decision |
| 2026-12-02 | Repo stays private for now; Breaker's program ID comes from the owner later | Owner's decision |
| 2026-12-02 | Go: build the on-chain program (`arm`, `disarm`, `trip`) on the Phoenix permission path | Gate passed (`GATE-RESULT.md`): the single-use permission works for orders; DelegateTrader path dropped |
