# Rules for coding agents in this repo

Breaker is an account-level stop for cross-margin perp accounts on Phoenix (Solana). Deadline: 8 December 2026, 22:00 Europe/Berlin. Read `SPEC.md` before writing code.

## Source of truth

- `SPEC.md` describes what the product does. If code and spec disagree, stop and ask which one is right. Change the spec first, then the code.
- `DECISIONS.md` records decisions with date and reason. Add a line when a decision is made.
- Phoenix behaviour is defined by the `rise-public` repository at commit `930d600` and by tests against the mainnet programs. Not by memory.

## How to work

1. Keep tasks small. Start each one with a test that fails, then make it pass.
2. Every statement about Phoenix needs a file and line in `rise-public`, or a test that shows it. If you cannot point to either, say that it is a guess.
3. Never make a failing test pass by mocking Phoenix or Hawkeye, stubbing a CPI, or loosening an assertion. Report the failure.
4. Report honestly. "Did not run", "skipped" and "failed" are different from "passed". Check that tests actually executed: the SDK fixtures skip silently when programs are missing unless `RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1` is set.
5. Do not add features that are not in `SPEC.md`. The list of things cut is deliberate.

## Hard limits

- Never handle mainnet private keys, seed phrases or funded wallets. Deploys and mainnet signatures are done by the owner.
- Never send mainnet transactions.
- Never commit secrets. Telegram tokens and RPC keys come from environment variables.
- Never push to the `release` branch. Cloudflare publishes the site from it; only the owner moves it.

## Program rules

These are the security properties. A change that breaks one of them is wrong even if tests pass.

- `trip` takes accounts only. No caller-supplied quantity, price, side or market.
- The order flag is the constant `ReduceOnly`. There is no code path that places an order without it.
- Phoenix and Hawkeye program IDs are compared with constants before any CPI.
- The rule account is a PDA with seeds `["rule", trader_account]`. The delegate is a PDA with seeds `["delegate", trader_account, nonce]`. Check owner, seeds and the stored canonical bump on every use.
- Every account passed to `trip` is untrusted input. Check accounts against each other and against the rule, and reject an account that appears in two roles.
- The reduced market must be on the program's allowlist of asset IDs.
- Read CPI return data immediately after each call and check that it comes from the expected program.
- `arm` and `disarm` require the trader wallet's signature and check that the trader account belongs to it.
- All arithmetic is checked. Compare ratios by cross-multiplying in a wider integer type, not by dividing.
- `trip` succeeds only if the position shrank by at least the minimum fill and at most the signed maximum, kept its direction or is flat, and the buffer improved. Otherwise the whole transaction fails.
- A failed `trip` writes nothing.

## Commands

```sh
# program: default build (the only one that may be deployed), then the
# test-only build with the gate probe and the inherited example instructions.
# Both SBPF v3 (SPEC 11e); tests/sbpf_version.rs fails on any other format.
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3 --features test-only --sbf-out-dir programs/breaker/target/test-only

# program tests: run both. Without --features test-only the gate and inherited
# tests are not compiled (required-features) and nextest does not list them,
# not even as skipped.
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture --features test-only
# 4 December, v3 builds at e216af4: 79 passed (default) and 95 passed (test-only), 0 skipped both times

# mainnet facts, read-only, needs HELIUS_RPC_URL from .env in the environment
cargo run --manifest-path programs/breaker/Cargo.toml --example mainnet_facts -- docs/MAINNET-FACTS.md

# app, packages/core and packages/keeper (in each folder)
bun install
bun test
```

## Phoenix API

- Base: `https://perp-api.phoenix.trade`, public, no auth for reads.
- Rate limit: about 1 request per second sustained (measured 2 December). Faster gets 429. Pace requests and back off.

## Style

- TypeScript: strict mode, no `any` in `packages/core`.
- UI copy is English, plain, sentence case. Say what happens: "Sold 175 NVDA", not "Order executed".
- Errors shown to the user say what went wrong and what state the account is in.
