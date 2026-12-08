# Breaker

[![ci](https://github.com/raphaelstein39-oss/breakerperps/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/raphaelstein39-oss/breakerperps/actions/workflows/ci.yml)

Breaker is an account-level stop for cross-margin perp accounts on Phoenix, the perpetuals exchange on Solana.

| | |
|---|---|
| Program (Solana mainnet) | `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro` |
| Upgrade authority | `88zqz3Bi4J7Xwcc4djFCQBB8VBR6Kx5mm5g6hQ8Ki5ar`, held by a single wallet |
| Web app | https://breakerperps.com |
| Deployed build | commit `ba378ea27131d7c94a2c575b219ef1a13d59954d`, sha256 `551b51b778d7192f4967261c3f87fe6d5c941060b20ac0a386e5772069aa831b` (`deployments/mainnet.json`) |
| Audit | unaudited |

Independent project. Not affiliated with Phoenix.

A price stop watches one position. Phoenix liquidates a cross-margin account as a whole (SPEC.md section 1), so on a day when several positions fall a little, no stop fires and the account can still become liquidatable. With Breaker the trader signs one rule for the whole account: when collateral falls below a chosen multiple of maintenance margin, reduce one chosen position once, by at most a signed quantity, at a bounded price.

An on-chain program enforces the rule. Anyone can call the trigger, but it acts only when the condition holds on chain. It can only reduce a position: it cannot open, increase or withdraw. The whole transaction fails unless the position shrank and the account's margin buffer improved.

![Design preview of the account page: a sample account, simulated, with the buffer as both markets fall, with and without a rule](design/app-2026-12-06/png/desktop-1-account.png)

*Design preview of the account page with a sample account, simulated (`design/app-2026-12-06/`). The live app follows `SPEC.md` section 8b where the two differ.*

## Verify on mainnet

The program on mainnet is byte for byte the default build of commit `ba378ea`. Build it, hash it and compare it with the program on chain:

```sh
git checkout 0c7463beb344c3bdb4bc771c90339c52941054e6 && git submodule update --init    # (ba378ea in the development repository, as recorded in deployments/mainnet.json)
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3
sha256sum programs/breaker/target/deploy/breaker.so    # 551b51b7…aa831b
solana program dump FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro breaker-mainnet.so -u https://api.mainnet-beta.solana.com
git checkout main
bun --no-env-file run scripts/compare-deployed.ts breaker-mainnet.so deployments/mainnet.json    # MATCH
solana program show FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro -u https://api.mainnet-beta.solana.com    # Authority: 88zqz3…Ki5ar
```

The toolchain that gives this hash (Agave 4.1.2, `cargo-build-sbf` 4.1.0 with platform-tools v1.54) is in `docs/SETUP.md`. On 5 December `solana program show` ran with `-k` and a throwaway keypair file; no key of the project is needed. Step by step, with the results of the checks on 5 and 7 December: `docs/VERIFY.md`.

CI builds `main` on every push and checks its sha256 against `deployments/mainnet.json` (`.github/workflows/ci.yml`).

## How it works

- `docs/HOW-IT-WORKS.md`, for readers who know Phoenix: what the trader signs, what `trip` checks step by step, what the gate test showed, the margin math, the keeper, one mainnet execution and the tests. Every statement points to a file and line or to a gate test.
- `docs/PROGRAM.md`: the program's instructions, accounts, addresses, checks and error codes, and the rules its code follows.
- `SPEC.md`: the full specification. `DECISIONS.md`: the decisions, with date and reason.

## Repository

| Path | What it is |
|---|---|
| `programs/breaker` | The Solana program: `arm`, `disarm`, `trip` |
| `packages/core` | Shared TypeScript: instructions, account layouts, receipts |
| `packages/keeper` | The keeper (Bun), which calls `trip` when a rule's condition holds |
| `app` | The web app (Vite) |
| `vendor/rise-public` | Ellipsis Labs' rise-public at commit `930d600`, as a git submodule, unchanged |
| `deployments/mainnet.json` | The record of the mainnet deploy: commit, sha256, date, slot, program ID, upgrade authority |
| `docs` | Setup, verification, deploy record, how it works, the program, mainnet facts, account scan |
| `docs/gate` | The gate test of 2 December: can a program address with a Phoenix permission reduce a position? |
| `scripts` | `compare-deployed.ts` (program on chain against the record), `check-dist.sh` (a built web app), `scan-accounts.ts` |
| `Dockerfile`, `fly.toml` | The keeper's image and its Fly.io configuration |
| `.github/workflows/ci.yml` | CI: TypeScript tests and typechecks, the web app build, the default program build with its sha256 against the deploy record |
| `design` | The design handoff and previews of the web app |
| `recorder` | A separate tool that polls the public Phoenix API and writes JSON lines (`docs/SETUP.md`, "Recorder"), written for the read-only fallback in SPEC.md section 12; not part of the product |
| `SPEC.md`, `DECISIONS.md`, `CLAUDE.md` | Specification, decisions, rules for the coding agents that work in this repository |

## Quick start

The TypeScript part installs and tests in a few minutes with Bun 1.4.5:

```sh
git clone --recurse-submodules https://github.com/raphaelstein39-oss/breakerperps.git breaker
cd breaker
bun install --frozen-lockfile
bun --no-env-file test --cwd packages/core
bun --no-env-file test --cwd packages/keeper
bun --no-env-file test --cwd app
```

Or from the root, all three packages at once: `bun --no-env-file run test` and `bun --no-env-file run typecheck` (`docs/SETUP.md`).

The program takes longer. It needs the Solana toolchain from `docs/SETUP.md` (Agave 4.1.2), and its tests read the Phoenix and Hawkeye programs from mainnet over public RPC, then run in LiteSVM, a local Solana runtime:

```sh
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3 --features test-only --sbf-out-dir programs/breaker/target/test-only
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture --features test-only
```

- Work on the Linux filesystem (in WSL: `~/breaker`, not under `/mnt/c`).
- CI runs the TypeScript part and the default program build with its sha256, not the program tests: they need the Phoenix programs from mainnet (`.github/workflows/ci.yml:1-10`).
- The nextest summary must list every test as passed with `0 skipped`. Without `RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1` the SDK fixtures return silently when a program binary is missing.
- RPC addresses come from the environment, never from the repository. `.env.example` lists the names. A `.env` file in the repository root is read by the keeper's package scripts and by the web app's build (`app/vite.config.ts`, `envDir: ".."`); the test commands above use `--no-env-file`. `docs/SETUP.md` has the details.

## Keeper

The keeper simulates `trip` for every armed rule and sends it when the simulation succeeds (`packages/keeper/README.md`). It runs as a dry run by default and sends only with `--send` and a keypair. Since 7 December 2026 one keeper runs on Fly.io in send mode, as one Machine without a standby: if it stops, nothing on chain happens until it runs again. Anyone else can call `trip` too; it needs no key of ours.

## Why the code has withdraw instructions that the deployed program lacks

The program started as a copy of the `close-position-and-withdraw` example in rise-public. The example's instructions are still in the source: `ClosePositionAndWithdraw`, `ClosePositionAndWithdrawWithBuilders` and `WithdrawAllCollateral` (`programs/breaker/src/lib.rs:75-80`). They compile only with the cargo feature `upstream-example`, which exists so that the inherited test still runs (`programs/breaker/Cargo.toml:16-18`). The gate instrument `trip_probe` compiles only with `gate-probe`. The default build, the only one that is deployed, has neither feature.

`programs/breaker/tests/probe_absent.rs` checks this on the default build: it rejects all three inherited instructions and `trip_probe` as unknown instructions (lines 12-43 and 87-96), and the built file contains no probe code (lines 45-55). `docs/PROGRAM.md` lists the features.

## Limits

- One rule per trader account, one trip per rule, one market and one direction per rule. After a trip the trader arms again.
- The position that gets reduced must be SOL, BTC or ETH. Other positions count toward the trigger.
- The rule buys room. It does not rule out liquidation: after its one order the account can still fall further.
- The Phoenix permission the trader signs is general trading authority for every subaccount of the wallet (gate test G9b). Market, direction, quantity and reduce-only are enforced only by Breaker's program code. That code is unaudited.
- The program's upgrade authority is kept by a single wallet. Whoever holds it can replace that code.
- If one of the trader's own resting orders in that market stands in the way of the sale, it is cancelled: the order uses Phoenix's self-trade behaviour `CancelProvide` (`programs/breaker/src/trip.rs:447`; `vendor/rise-public/rust/ix/src/types.rs:28`).
- The rule's price limit is the only bound on a bad fill. In the gate test (LiteSVM fixture), Phoenix rejected a very bad fill only on a thinly collateralized account; an execution price band was not hit.
- Anyone can trigger a rule whose condition holds, and whoever triggers it can also be the buyer, at any price up to the trader's limit.
- The program only accepts a sale that raises the buffer. If the account is already below its maintenance margin when the sale happens, a sale with slippage can fail that check, and then nothing is sold.
- Whether a third party can move Hawkeye's mark price, or the funding, within one slot is untested. The trigger rests on Hawkeye's margin read, and the price limit is a percentage of Hawkeye's mark at the moment of the trip (`programs/breaker/src/trip.rs:84-117`).
- A trip needs someone to send it in time. One keeper runs, on Fly.io, and simulates every armed rule on each pass, by default one pass every five seconds (`packages/keeper/README.md:9`). It hands each transaction to its RPC node once, without its own retries, and leaves resending to the node (`packages/keeper/src/keeper.ts:227-236`). While a transaction is in flight, the rule at that address is skipped until the transaction is confirmed, fails or its blockhash expires (`packages/keeper/src/keeper.ts:129-130`). If the keeper is down and no one else sends `trip`, the rule does not execute (SPEC.md section 7).

## Security

Report a vulnerability as described in `SECURITY.md`. The program's rules, accounts and checks are in `docs/PROGRAM.md`.

## About this history

This repository's history is a filtered copy of the private development repository. Working notes and an earlier licence file were removed from every commit, and trailer lines were removed from commit messages; four commits that changed only working notes are therefore absent. Commit dates, authors and all other content are unchanged; commit hashes differ. Commit messages, code comments, SPEC.md and DECISIONS.md cite development hashes, working notes and internal reports that are not part of this repository; docs/COMMITS.md maps the hashes cited in the documentation.

## Licence

Copyright (c) 2026 Raphael Stein. All rights reserved. The source is published for review and for verifying the deployed program; it is not open source. See `LICENSE`.

The program is a fork of the `close-position-and-withdraw` example from [Ellipsis-Labs/rise-public](https://github.com/Ellipsis-Labs/rise-public) (MIT). Its licence notice stays with the derived code in `programs/breaker/LICENSE-rise-public`.

Independent project. Not affiliated with Phoenix.
