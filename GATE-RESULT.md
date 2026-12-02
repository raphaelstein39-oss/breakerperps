# Gate result

Brief: `GATE-TEST.md`. Status: in progress. G1 to G5 done; G6 to G10 follow.

## Environment

- Date run: 2 December 2026
- Toolchain: see `docs/SETUP.md`
- rise-public commit: `930d60041906c64eb388d74dfdccb1fe70138db6`
- Cached mainnet binaries: see `docs/SETUP.md` (sha256 table, fetched 2 December 2026)
- Tests: `programs/breaker/tests/gate.rs`, program instruction `trip_probe` in `programs/breaker/src/trip_probe.rs`
- Command: `PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture` → `5 tests run: 5 passed, 0 skipped` (the inherited example test, G1/G2, G3, G4, G5)

## Scenario

- Trader `taker0` of the default LiteSVM fixture, subaccount 0. Collateral withdrawn down to 560 USDC, then longs of 0.05 BTC (500 lots) and 1 ETH (1,000 lots) on the same trader account.
- The trader wallet signs `CreatePermission` and `SetPermission` for the delegate PDA `["delegate", trader_account, nonce]` of the Breaker program: bits `POSITION_AUTHORITY_PERMISSION` (8192), expiry = clock + 3,600 s, `allowed_signer_actions = 1`.
- Marks moved down with `move_market_price_usd` to BTC 99,600 and ETH 3,490, just above the best fixture bids (99,500 and 3,485), so a sell fills at or below mark.
- Result: effective collateral / maintenance margin = 1.897, below the test threshold 2.0; effective collateral 482.0 USDC above initial margin 423.5 USDC.
- `trip_probe` sells 200 BTC lots (0.02 BTC), reduce-only, `min_base_lots_to_fill = 200`, limit 2 % below mark (97,608), `last_valid_slot = slot + 5`, sent by a separate keeper signer.

## Results

| ID | Test | Result | Error text or notes |
|---|---|---|---|
| G1 | PDA with permission places reduce-only market order | pass | BTC position 500 → 300 lots. Phoenix logs `Place Market Order` under the Breaker program's CPI. Permission after the call: bits 0, actions 0. |
| G2 | Hawkeye read after the order, same instruction | pass | The in-instruction reads equal independent Hawkeye reads after the transaction: before ec 482,009,250 / mm 254,080,000 / 500 lots; after ec 479,312,750 / mm 187,348,000 / 300 lots. EC/MM 1.897 → 2.558. Effective collateral fell (fill below mark), so the improvement comes from lower maintenance margin. |
| G3 | Fill below `min_base_lots_to_fill` | pass | Whole transaction fails with Phoenix `OrderIocMinimumNotMet` (custom 0x6002), position, margin and permission unchanged. Two cases: sell 500 with limit 99,400 (`Filled base: 400 base lots` of minimum 500), and sell 200 with limit 99,600 above the best bid (0 filled). |
| G4 | Order that would increase or flip the position | pass, with a difference | Increase (buy 100 lots on the long): rejected, `OrderReduceOnlyIncreaseExposure` (custom 0x600c), nothing changed. Flip (sell 900 on a 500-lot long): Phoenix does not reject, it clamps the order to the position (`Original order size: BaseLots(900), new order size: BaseLots(500)`). With `min_base_lots_to_fill = 900` the transaction then fails with `OrderIocMinimumNotMet` (0x6002); with a minimum of 1 the position is closed to 0 and never turns short. |
| G5a | Post-check fails on purpose; permission still has 1 action | pass | The order filled inside the instruction (200 lots), then the post-check failed with Breaker error 6105. Transaction rolled back: permission bits 8192, 1 action, position and margin unchanged. |
| G5b | Valid call; order fills, remaining actions 0 | pass | 500 → 300 lots; permission after: bits 0, actions 0. |
| G5c | Second valid call; rejected by Phoenix | pass | Phoenix: `Permission account does not have position authority permission`, `InstructionError(1, IncorrectAuthority)`. Nothing changed. |
| G6 | Call after permission expired | | |
| G7 | Call after permission revoked | | |
| G8 | Account already below maintenance margin | | |
| G9 | Other trader account or other subaccount | | |
| G10 | Price outside execution band or closed market | | |

## Proof of the permission path

- Primary position authority of the trader account: the trader wallet before and after the call (`Trader.position_authority == wallet`, asserted in the test and logged by the program as `position_authority_is_wallet=true`).
- The delegate PDA is not a signer of the outer transaction; it signs only through `invoke_signed` in the program.
- The single-use permission is consumed by the call (actions 1 → 0, bits 8192 → 0).
- Every test transaction is a legacy transaction built by the fixture with real signatures, a `SetComputeUnitLimit(1,400,000)` instruction first, and LiteSVM's default limits.

## Cost and size of `trip_probe`

- Compute units, full transaction: 164,369 (program 164,219: two Hawkeye margin reads 14,924 each, two asset reads 8,806 each, the delegated order 48,535 in Phoenix).
- Accounts in the transaction: 15 (keeper, compute budget program, Breaker program and 12 instruction accounts). One signature.
- Serialized transaction size: 666 bytes of 1,232.
- Address lookup table needed: no, in this fixture. The fixture has one global trader index arena and one active trader buffer arena; each additional arena on mainnet adds 32 bytes (about 17 more accounts fit).

## Assumptions

Each marked as: verified by test, read in source (file and line), or guessed.

- The fixture's maker orderbook levels are the only liquidity. With them cancelled, a 200-lot sell filled 0 lots (`OrderIocMinimumNotMet`). Verified by test.
- The account and order layout of `PlaceMarketOrderDelegated` in the Rust CPI (`rust/ix/src/cpi.rs:1082`) matches the TypeScript builder (`ts/src/core/ixBuilders/PlaceMarketOrderDelegated/ix.ts`): same order, global config writable, trader wallet read-only signer, permission writable. Read in source.
- Hawkeye asset ids: BTC 0, ETH 1, SOL 2. Verified by test.
- BTC and ETH positions share one margin calculation: the `ViewMargin` maintenance margin is the sum of both assets (33.5 + 8.75 USDC at entry). Verified by test.

- Phoenix clamps a reduce-only order larger than the position to the position size instead of rejecting it. Verified by test (G4).
- After the single action is used, Phoenix clears the permission bits as well as the counter (bits 8192 → 0). Verified by test (G1, G5b).
- A rejected transaction does not consume the action, even when the order itself filled inside the instruction (all-or-nothing rollback). Verified by test (G5a).
- The trader account is cross-margin: `max_positions = 128`, which `rust/ix/src/register_trader.rs:68` documents as cross margin (isolated: 1). Read in source and verified by test (asserted in G1).

## Logs

Full program logs are printed by the tests (`--no-capture`).
