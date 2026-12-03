# Setup

How to build and test Breaker, and the toolchain the baseline ran with.

## Toolchain (baseline run, 2 December 2026)

| Tool | Version |
|---|---|
| OS | Windows 11 Pro with WSL2, Ubuntu 24.04.5 LTS (kernel 6.18.33.2-microsoft-standard-WSL2) |
| git | 2.43.0 |
| rustc / cargo | 1.98.1 / 1.98.1 (stable) |
| Solana CLI (Agave) | 4.1.2 |
| cargo build-sbf | 4.1.0, platform-tools v1.54 |
| cargo-nextest | 0.9.152 |
| bun | 1.4.5 |
| node | 24.21.0 (not needed by the build) |

rise-public is pinned at `930d60041906c64eb388d74dfdccb1fe70138db6` ("sync: Rise Rust v0.14.0", 1 December 2026). Its Rust workspace declares `rust-version = "1.89.0"`; the example declares `1.85.0`. Both built with stable 1.98.1 here.

Work on the Linux filesystem (e.g. `~/breaker` in WSL), not under `/mnt/c`.

## Clone

```sh
git clone --recurse-submodules https://github.com/raphaelstein39-oss/Breaker.git breaker
cd breaker
git -C vendor/rise-public log -1 --format=%H   # must print 930d6004...
```

If you cloned without `--recurse-submodules`: `git submodule update --init`.

## Program

From the repo root:

```sh
# program: default build (the only one that may be deployed), then the
# test-only build with the gate probe and the inherited example instructions
cargo build-sbf --manifest-path programs/breaker/Cargo.toml
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --features test-only   --sbf-out-dir programs/breaker/target/test-only

# program tests: run both. Without --features test-only the gate and inherited
# tests are not compiled (required-features) and nextest does not list them,
# not even as skipped.
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture --features test-only
# 2 December: 47 passed (default) and 62 passed (test-only), 0 skipped both times

# mainnet facts, read-only, needs HELIUS_RPC_URL from .env in the environment
cargo run --manifest-path programs/breaker/Cargo.toml --example mainnet_facts -- docs/MAINNET-FACTS.md

# app, packages/core and packages/keeper: one bun workspace, one install at the root
bun install
bun test --cwd packages/core      # 49 tests on 2 December
bun run --cwd packages/core typecheck
bun run --cwd app typecheck

# regenerate the TS golden vectors after changing an instruction or the rule layout
BREAKER_WRITE_VECTORS=1 PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml -E 'binary(ts_vectors)'
```

- `packages/core/test/vectors.json` is written by `tests/ts_vectors.rs` from the same instruction helpers the LiteSVM tests send to the mainnet Phoenix programs; it also holds a rule account written by `Rule::encode` and permission-account bytes written by Phoenix itself (granted, then after revoke). The Rust test fails when the committed file drifts; the TS tests in `packages/core/test/instructions.test.ts` and `accounts.test.ts` compare byte for byte.
- `packages/core/test/trip-logs.json` is the log of one successful LiteSVM trip, the fixture for the receipt parser.
- The recorder (`recorder/`) stays outside the workspace and keeps its own `bun.lock`.

- `trip_probe` exists only with the `gate-probe` feature; the inherited `close_position_and_withdraw`, `close_position_and_withdraw_with_builders` and `withdraw_all_collateral` only with `upstream-example`. `test-only` turns on both. `tests/gate.rs` and `tests/close_position_and_withdraw.rs` declare `required-features`, so without `--features test-only` nextest does not build or list them at all. `tests/probe_absent.rs` checks that `target/deploy/breaker.so` rejects all four instructions as unknown and contains no probe code.
- `PHOENIX_MAINNET_BPF_PROGRAMS=1` fetches Phoenix Eternal, Ember, Hawkeye, Flight and Flicker from mainnet over public RPC and caches them for 24 hours under `programs/breaker/target/deploy/.cache`.
- `RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1` makes the tests fail instead of silently returning when a program binary is missing.
- Check that tests ran: the nextest summary must list every test as passed with `0 skipped`. On 2 December: `62 passed` with `--features test-only` = 1 inherited example test, 14 gate tests, 3 probe-absence tests, 1 fixture-facts test, 1 program-ID test, 5 slippage-cap tests, 2 arena-PDA tests, 3 market-risk tests, 1 TS-vector test (`tests/ts_vectors.rs`, compares `packages/core/test/vectors.json`), 31 program tests in `tests/program.rs`; `47 passed` without the feature (the 15 inherited and gate tests are not built). The output must contain no line with `skipping`, and it must show `Program FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro invoke` lines.
- Check the build log for `overflows`: a function over the 4 KB stack frame prints `Error: Function ... overflows the maximum allowed frame space` but `cargo build-sbf` still exits 0.

Cached mainnet binaries used on 2 December 2026 (sha256):

| Program | ID | sha256 |
|---|---|---|
| Phoenix Eternal | `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` | `302004ae6d89b08f905ecda265d3fca77ed43ab30475396c150b3b70b91162f4` |
| Hawkeye | `RiSeVw3ZjNfsaXPRb4mgaqYaEEt41pNNJoDvVh7pgQj` | `20ce7b3580d8ead7000778c7f1622c9d1e4df0525e68b39bb34ff6822795dd84` |
| Ember | `EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy` | `cbf33bb02b0f6b30dcc8083e80ee7e3e9565647236b084074fc754aa6753ded0` |
| Flight | `F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W` | `67a53143990b2af3f024c370e34b3faaa9f71ce7936d48574dc4a7881020e615` |
| Flicker | `FLickryJ5sBSyBRj7sSzMnsP93jvPxEqNKjvG49q9CEU` | `54dd251a33a678519163264249160ab6f3d7d0ef1b93ec576483aa364e4c4208` |

### Baseline: the unmodified example

To re-run the upstream example inside the submodule (writes only to its ignored `target/`):

```sh
cd vendor/rise-public
cargo build-sbf --manifest-path programs/close-position-and-withdraw/Cargo.toml
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 \
cargo nextest run --manifest-path programs/close-position-and-withdraw/Cargo.toml --no-capture
git status --porcelain   # must print nothing
```

## Recorder

Polls the public Phoenix API and writes JSON lines to `data/` (ignored by git).

```sh
cd recorder
bun install
bun test
bun run start
```

- Accounts come from `data/accounts.json`. Without that file it scans the `pnl1d` leaderboard and keeps up to 14 accounts that hold two or more open markets in one subaccount. Set `RECORDER_RESELECT=1` to pick again. The current list (2 December) is the 14 such accounts among the first 20 picked.
- Every 30 s it records all trader states. In the rest of the window it records mark stats and order books of the crypto markets of those accounts (asset class from `/v1/view/exchange/markets`): first the markets of the accounts with the lowest effective collateral / maintenance margin, then the others round-robin.
- Output: `data/YYYY-MM-DD/{trader_state,market_stats,orderbook,events}.jsonl`, one object per line with `recorded_at`.
- Settings via environment: `RECORDER_INTERVAL_MS`, `RECORDER_PACE_MS` (minimum and default 1100), `RECORDER_ACCOUNTS`, `RECORDER_SCAN_LIMIT`, `RECORDER_DATA_DIR`, `PHOENIX_API_BASE`.
- Rate limit seen on 2 December 2026: about 1 request per second sustained; faster gets HTTP 429 with `Retry-After: 2`. The recorder waits for `Retry-After` and retries.
- To keep it running after the terminal closes: `setsid nohup bash -c 'cd ~/breaker/recorder && exec bun run src/main.ts >> ~/breaker-logs/recorder.log 2>&1' < /dev/null > /dev/null 2>&1 &`. It stops when Windows restarts.

## RPC (Helius)

The owner keeps `.env` in the repo root (git-ignored); `.env.example` lists the names with empty values.

- `HELIUS_RPC_URL`: keeper only, contains the API key. Read in `packages/keeper/src/env.ts`; the keeper stops with "HELIUS_RPC_URL is not set" if it is missing.
- `VITE_RPC_URL`: web app only, the key-less secure URL (5 req/s per IP). Read in `app/src/env.ts`; Vite bundles it into the client. The Vite config must set `envDir: ".."`.

Neither falls back to the other or to a default URL. Connection check, one `getSlot` per variable, prints only ok or failed:

```sh
cd packages/keeper
bun install
bun run check-rpc
```
