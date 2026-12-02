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
| 2026-12-02 | Allowlist of asset IDs is {0, 1, 2} | Mainnet: SOL 0, BTC 1, ETH 2 (perp-api markets, 2 Dec). The fixture has the same three IDs in another order (BTC 0, ETH 1, SOL 2, `tests/fixture_facts.rs`), so one list serves both |
| 2026-12-02 | Slippage cap reads max leverage on-chain: leverage tier 0 of the market in Phoenix's perp asset map; fee fixed at 0.035 % | SPEC section 9 left the source open. Tier 0 is the highest leverage, so the tightest cap; no per-market table to keep in sync. Spec gap filled by the agent, owner to confirm |
| 2026-12-02 | `rent_recipient` is the wallet that signs `arm` | SPEC section 4 only says "set at arm time"; no separate payer in v1 |
| 2026-12-02 | `trip` checks GTI and ATB header keys against Phoenix's global configuration, takes the arena count from the header and checks further arenas at their PDAs | Every trip account is untrusted (CLAUDE.md); Hawkeye's margin read depends on them |
| 2026-12-02 | The trip order's `last_valid_slot` is the current slot + 2 | SPEC asks for a short window; the order is a CPI inside one transaction |
| 2026-12-02 | `trip_probe` stays in the repo behind the `gate-probe` feature instead of being deleted | The gate tests remain reproducible; `tests/probe_absent.rs` proves the default build rejects it and contains no probe code |
| 2026-12-02 | The instructions inherited from the close-position-and-withdraw example compile only with `upstream-example`; `test-only` = both test features, built into `target/test-only` | Not in SPEC.md, and the default (deployable) build should contain only arm, disarm and trip |
| open | Self-trade behaviour of the trip order: `Abort` (current) or `CancelProvide` | With `Abort`, a resting order of the trader on the opposite side within the price limit makes Phoenix reject the trip with `OrderSelfTradeAbort` (`tests/program.rs`, `trip_with_own_resting_bid_above_best_bid`). `CancelProvide` would cancel the trader's own order instead. Owner decides |
| 2026-12-02 | The keeper sets the trip's compute unit limit to the simulated use plus 20 %, at least 300,000 and at most 1,400,000 | SPEC section 7 (draft 5). Measured in LiteSVM: 176,865 CU with two open positions, 193,094 with three (`trip_cost_with_three_open_positions`), so about 16,000 more per position; a fixed 300,000 would run out near nine positions (extrapolated, not measured) |
