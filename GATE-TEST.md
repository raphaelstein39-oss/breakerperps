# Gate test brief

For the coding agent. Read `SPEC.md` and `CLAUDE.md` first.

## Why this exists

Everything in Breaker depends on one assumption that nobody has shown yet: a program-derived address that holds a Phoenix permission can place a reduce-only market order on a cross-margin trader account, and the program can confirm in the same transaction that the order helped.

Your job is to find out whether that is true. A clear "no, and here is the error" is a successful result. Do not make a failing test pass by mocking Phoenix, stubbing a CPI or weakening an assertion.

## Setup

- Work in a fork of `programs/close-position-and-withdraw` from `rise-public` at commit `930d600`. Name it `programs/breaker`.
- Tests run in LiteSVM with the real mainnet programs:

```sh
cargo build-sbf --manifest-path programs/breaker/Cargo.toml
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 \
cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture
```

- First run the unmodified example's tests with these variables and confirm they execute rather than skip.

## Where to look

| Need | Location in rise-public |
|---|---|
| Reduce-only market order via CPI | `programs/close-position-and-withdraw/src/close_position.rs`, `invoke_market_order` |
| Margin read before and after the order | same file, lines 85 and 89; `common.rs` line 256 |
| Market order arguments | `rust/ix/src/cpi.rs`, `PlaceMarketOrderArgs` (line 902) |
| Hawkeye return types | `rust/ix/src/hawkeye.rs`: `ViewMarginReturn` (46), `ViewAssetReturn` (71) |
| Delegated market order via CPI | `rust/ix/src/cpi.rs`, `PlaceMarketOrderDelegated` (line 1082): takes `trader_wallet` (the signer, here the delegate PDA) and `permission_account` |
| Delegated market order as a plain instruction | `rust/ix/src/market_order.rs`, `create_place_market_order_delegated_ix` (line 431) |
| Permission account layout and decoder | `rust/accounts/src/permission.rs`: `num_signer_actions_remaining`, `expires_at_timestamp`, `has_remaining_uses` |
| A program address holding a single-use permission | `programs/trader-onboarder`, test `tests/trader_onboarder.rs` lines 323 to 372. After one use the remaining count is 0 and the bits are cleared |
| Permission instructions, hand-built in Rust | `rust/sdk/tests/sdk_localnet_fixture_tests.rs` lines 1358 to 1400; with an action limit: `programs/trader-onboarder/tests/trader_onboarder.rs` line 619 |
| Permission PDA | `rust/ix/src/constants.rs` line 253 |
| Permission bits and data layout | `ts/src/core/permissionInstructions.ts` |
| Delegated market order: accounts and encoding | `ts/src/core/ixBuilders/PlaceMarketOrderDelegated/` (`ix.ts`, `codec.ts`, `types.ts`) |
| A program using a permission to trade | `ts/src/core/ixBuilders/Twap/ix.ts` |
| PDA as delegated position authority | `programs/example-program`, `tests/escrow_claim.rs` |
| Test fixture helpers | `rust/litesvm-test/src/context.rs`: `move_market_price_usd`, `update_oracle_prices`, `airdrop_usdc_to_actor`, `try_send_instructions_with_metadata` |

Correction to an earlier version of this brief: Rust does have the delegated market order, both as a CPI struct and as an instruction builder (see table). Use them. Only `CreatePermission` and `SetPermission` have no builder in `rust/ix`; copy the hand-built versions from the tests. Before trusting your wiring, compare instruction bytes, account order and signer and writable flags with the TypeScript builder's output.

`ViewMarginForAsset` has no typed CPI helper. Use `invoke_with_return_data` (`rust/ix/src/cpi.rs` line 309) and decode `ViewAssetReturn`. Do the checks the `ViewMargin` helper does: return data comes from the Hawkeye program ID (line 3239) and has the expected magic. Read return data immediately after each call.

## Minimal program for the gate

One instruction, `trip_probe`, with hard-coded test parameters is enough. No rule account yet.

1. Read margin through Hawkeye (before).
2. Read the position for one asset.
3. CPI `PlaceMarketOrderDelegated`, signed with `invoke_signed` by the delegate PDA (seeds `["delegate", trader_account, nonce]`), passing the permission account. Flags: `ReduceOnly`. Set `min_base_lots_to_fill`, `price_in_ticks` and a short `last_valid_slot`.
4. Read margin and position again (after).
5. Fail unless the position shrank and `effective_collateral / maintenance_margin` improved.
6. Log before and after values.

## Test scenario

A trader with a cross-margin account, enough USDC, and two open long positions in two different markets. The trader wallet signs `CreatePermission` and `SetPermission` for the delegate PDA with `POSITION_AUTHORITY_PERMISSION` (1 << 13), an expiry and `allowed_signer_actions = 1`.

Move both market prices down with the fixture until the account is below the test threshold but still above initial margin.

Make sure the test proves the permission path. The trader account's primary position authority must stay the trader wallet, not the delegate. Otherwise G1 can pass for the wrong reason.

Send every test transaction the way the keeper will: a normally assembled transaction with a compute budget instruction, real signatures and default limits. Do not raise LiteSVM's compute or size limits.

## Tests

| ID | Test | Expected |
|---|---|---|
| G1 | PDA with permission places a reduce-only market order on the cross account | Order fills, position shrinks |
| G2 | Hawkeye read after the order, same instruction | Returns the new state; buffer is higher than before |
| G3 | Fill smaller than `min_base_lots_to_fill` (thin book or tight price limit) | Whole transaction fails, nothing changes |
| G4 | Order that would increase or flip the position | Rejected because of `ReduceOnly` |
| G5 | With `allowed_signer_actions = 1`, in this order: (a) a call whose post-check fails on purpose, then read the permission; (b) a valid call; (c) a second valid call | (a) transaction fails and the permission still has 1 action; (b) order fills, remaining actions 0; (c) rejected by Phoenix. If any differs, report exactly what the field does |
| G6 | Call after the permission expired | Rejected |
| G7 | Call after the trader revoked the permission | Rejected. Report which instruction revokes |
| G8 | Same order when the account is already below maintenance margin | Report what Phoenix does (accept, or `MarginInvalidStateChange`) |
| G9 | A different trader's account, or a different subaccount of the same wallet | Report whether the permission reaches it |
| G10 | Order with a price limit outside the market's execution price band, or on a market set to a closed or internal status, if the fixture can produce that | Report the error. If the fixture cannot produce it, mark as not run |

G1 and G2 are the gate. G5 is part of the acceptance: the same single-use permission survives an atomically rejected attempt, allows exactly one reduction, and authorizes nothing afterwards. G3 to G10 decide the design details.

## If G1 fails

Record the exact error and the Phoenix log lines. Then try the second path once: `DelegateTrader` with the program PDA as position authority (`rust/ix/src/delegate_trader.rs`), followed by the non-delegated `PlaceMarketOrder` CPI signed by the PDA. Additionally test whether the trader wallet can still place an order while delegation is set. Stop after that and report. Do not explore further paths without asking.

## What to record

Write `GATE-RESULT.md` with:

- Result per test ID: pass, fail or not run, with the error text for failures.
- Compute units used by the full `trip_probe` transaction.
- Number of accounts and the serialized transaction size in bytes. State whether an address lookup table is needed.
- Program versions or hashes of the cached mainnet binaries, and the date they were fetched.
- Every assumption you had to make, each marked as verified by test, read in source (file and line) or guessed.

## Rules

- No mocks of Phoenix, Hawkeye or the permission check.
- No changes to files outside `programs/breaker` and its tests, apart from workspace wiring.
- No mainnet transactions and no private keys beyond test keypairs generated in the test.
- If the unmodified example's tests skip or fail on this machine, stop and report that first.
