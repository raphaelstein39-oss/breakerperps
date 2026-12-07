# Setup

How to build and test Breaker, and the toolchain the baseline ran with.

## In ten minutes: the TypeScript part

With Bun 1.4.5 and git, the shared code, the keeper and the web app build and test without Solana tools:

```sh
git clone --recurse-submodules https://github.com/raphaelstein39-oss/Breaker.git breaker
cd breaker
bun install --frozen-lockfile
bun --no-env-file test --cwd packages/core
bun --no-env-file test --cwd packages/keeper
bun --no-env-file test --cwd app
bun run --cwd app typecheck
```

Or, from the root, all three packages at once: `bun --no-env-file run test` and `bun --no-env-file run typecheck`. Keep `--no-env-file` there too: Bun loads a `.env` from the working directory before it runs a script, and the tests need none.

The program is a different matter: it needs the Solana toolchain below, and its tests read the Phoenix programs from mainnet (section Program); installing the toolchain and the first compile of the test binaries take longer than the tests themselves. To check that mainnet runs this repository's build, see `docs/VERIFY.md`.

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
# test-only build with the gate probe and the inherited example instructions.
# Both SBPF v3 (SPEC 11e); tests/sbpf_version.rs fails on any other format.
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3 --features test-only --sbf-out-dir programs/breaker/target/test-only

# program tests: run both. Without --features test-only the gate and inherited
# tests are not compiled (required-features) and nextest does not list them,
# not even as skipped. Both read mainnet: PHOENIX_MAINNET_BPF_PROGRAMS=1
# downloads the Phoenix programs over Solana's public RPC (see below).
# Measured on 7 December, once compiled: about 55 s and 75 s.
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture --features test-only

# mainnet facts, read-only. Reads HELIUS_RPC_URL from the environment only
# (it does not load .env): export it first.
cargo run --manifest-path programs/breaker/Cargo.toml --example mainnet_facts -- docs/MAINNET-FACTS.md

# app, packages/core and packages/keeper: one bun workspace, one install at the root
bun install --frozen-lockfile
bun --no-env-file test --cwd packages/core
bun --no-env-file test --cwd packages/keeper
bun --no-env-file test --cwd app
bun run --cwd packages/core typecheck
bun run --cwd packages/keeper typecheck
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
- Check that tests ran: the nextest summary must list every test as passed with `0 skipped`. The run without `--features test-only` lists fewer tests, because the inherited and gate tests are not built. The output must contain no line with `skipping`, and it must show `Program FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro invoke` lines. The counts the owner's run on the deployed file must show are in `docs/DEPLOY.md` (section c, lines 299-311; table at line 90).
- Check the build log for `overflows`: a function over the 4 KB stack frame prints `Error: Function ... overflows the maximum allowed frame space` but `cargo build-sbf` still exits 0.

Cached mainnet binaries as of 2 December 2026 (sha256):

| Program | ID | sha256 |
|---|---|---|
| Phoenix Eternal | `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` | `302004ae6d89b08f905ecda265d3fca77ed43ab30475396c150b3b70b91162f4` |
| Hawkeye | `RiSeVw3ZjNfsaXPRb4mgaqYaEEt41pNNJoDvVh7pgQj` | `20ce7b3580d8ead7000778c7f1622c9d1e4df0525e68b39bb34ff6822795dd84` |
| Ember | `EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy` | `cbf33bb02b0f6b30dcc8083e80ee7e3e9565647236b084074fc754aa6753ded0` |
| Flight | `F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W` | `67a53143990b2af3f024c370e34b3faaa9f71ce7936d48574dc4a7881020e615` |
| Flicker | `FLickryJ5sBSyBRj7sSzMnsP93jvPxEqNKjvG49q9CEU` | `54dd251a33a678519163264249160ab6f3d7d0ef1b93ec576483aa364e4c4208` |

Phoenix has updated Eternal and Flight since. Their program data was last deployed on 2 December 2026 at 20:42 UTC (Eternal, slot 476,706,611) and 22:59 UTC (Flight, slot 476,744,910), after this table was committed (`0add1af`, 19:14 UTC); read with `getAccountInfo` and `getBlockTime` on Solana's public RPC on 7 December. The binaries fetched on 4 December 2026 have Eternal `de072ffb995179fc20629f9eed1537ae43e02521edc0cba3d4c724d2409f4698` and Flight `4346e812ddcd996c2d924a462099f73e27a61e0416ee181343b4621c47f27b08`; Ember, Hawkeye and Flicker are unchanged. With these 4 December binaries, both test runs on the deployed commit `ba378ea` passed on 7 December, 0 skipped.

### Baseline: the unmodified example

To re-run the upstream example inside the submodule (writes only to its ignored `target/`):

```sh
cd vendor/rise-public
cargo build-sbf --manifest-path programs/close-position-and-withdraw/Cargo.toml
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 \
cargo nextest run --manifest-path programs/close-position-and-withdraw/Cargo.toml --no-capture
git status --porcelain   # must print nothing
```

## Browser checks

The scripts in `app/scripts/*-check.mjs` (and the layout scripts beside them) drive the built app in a headless Chromium. They are run by hand; the repository has no CI configuration.

- They need `playwright-core` 1.49.1 with its Chromium (build 1148), which is not a dependency of this repository. The scripts load it from the path in `PLAYWRIGHT_CORE` (the file `index.mjs`), by default `~/breaker-tools/node_modules/playwright-core/index.mjs` (for example `app/scripts/arm-check.mjs:50`; `app/scripts/measure-layout.mjs:25-26`). On the machine the checks ran on, `~/breaker-tools/package.json` lists only `"playwright-core": "1.49.1"`, and the browser lies in `~/.cache/ms-playwright/chromium-1148`.
- Build first. The checks that read mainnet serve a measurement build whose RPC is the placeholder `http://127.0.0.1:9`, so no real RPC address is bundled (`app/scripts/measure-layout.mjs:20-23`). Then run a check from `app/` with the usage line in its header:

  ```sh
  cd app && VITE_RPC_URL=http://127.0.0.1:9 bunx vite build --config measure/vite.config.ts --outDir <dist> --emptyOutDir
  node scripts/arm-check.mjs <dist> <out dir> [scenarios]          # arm-check.mjs:31
  node scripts/armed-check.mjs <dist> <out dir>                    # armed-check.mjs:33
  node scripts/ids-check.mjs <dist> <out dir>                      # ids-check.mjs:17
  node scripts/activity-check.mjs <dist> <out dir> <screens dir>   # activity-check.mjs:39
  node scripts/wallet-check.mjs <dist> <screens dir>               # wallet-check.mjs:22
  ```

- `arm-check`, `armed-check`, `ids-check` and `activity-check` read mainnet and send nothing. The page's RPC requests go to Solana's public RPC (reading methods only), its Phoenix API requests to the Phoenix API, one at a time 1.1 s apart; any other method or address fails the run. Every request and its raw answer is written as JSON lines to `<out dir>` (headers of the four scripts: `arm-check.mjs:1-12`, `armed-check.mjs:4-8`, `ids-check.mjs:1-5`, `activity-check.mjs:1-14`).
- `wallet-check` reads nothing outside: it answers the page's Phoenix API and RPC requests with stubs and aborts every other outside request (`wallet-check.mjs:13-20`).
- `activity-check` and `wallet-check` also import `@solana/kit` from the path in `SOLANA_KIT`, by default `~/breaker/app/node_modules/@solana/kit/dist/index.node.mjs` (`activity-check.mjs:56`, `wallet-check.mjs:37`). In another clone, set `SOLANA_KIT` to that clone's `app/node_modules/...`.
- Where a check needs a wallet, it is the test wallet `app/scripts/fixtures/fakewallet.js`, which holds no key and refuses every signature (`arm-check.mjs:9-13`, `wallet-check.mjs:14-15`). The five scripts read no env file; the only environment variables they read are the paths above and switches of the check itself.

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

## RPC

The owner keeps `.env` in the repo root (git-ignored); `.env.example` lists the names with empty values.

- `HELIUS_RPC_URL`: keeper only, contains the API key. Any Solana JSON-RPC endpoint; the name stays because the keeper's code is frozen until after the submission, and since 7 December the keeper's endpoint is Alchemy (SPEC section 7). Read in `packages/keeper/src/env.ts`; the keeper stops with "HELIUS_RPC_URL is not set" if it is missing. The keeper's package scripts load it from `.env` (`bun --env-file=../../.env`, `packages/keeper/package.json`). On Fly.io it comes from a Fly secret.
- `VITE_RPC_URL`: web app only, the key-less secure URL (5 req/s per IP). Read in `app/src/env.ts`; Vite bundles it into the client. The Vite config must set `envDir: ".."`.

Neither falls back to the other or to a default URL. Connection check, one `getSlot` per variable, prints only ok or failed:

```sh
cd packages/keeper
bun install
bun run check-rpc
```
