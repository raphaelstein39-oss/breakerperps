# Gate result

Brief: `GATE-TEST.md`. Status: complete, 2 December 2026.

**The gate holds.** G1 and G2 pass: a program-derived delegate that holds a single-use Phoenix permission places a reduce-only market order on a cross-margin trader account, and the same instruction reads the new state through Hawkeye and confirms the buffer improved. The DelegateTrader fallback path was not needed and was not run.

Most important finding for the design (G9): the Phoenix permission is granted by the wallet, not per trader account, so it also reaches the wallet's other subaccounts. `trip` must check that the target trader account is the one the rule is bound to.

## Environment

- Date run: 2 December 2026, Windows 11 / WSL2 Ubuntu 24.04. Toolchain: see `docs/SETUP.md`.
- rise-public: `930d60041906c64eb388d74dfdccb1fe70138db6`, unchanged (`git status --porcelain` in the submodule is empty).
- Mainnet binaries in LiteSVM, fetched 2 December 2026 at 20:12 CET into `programs/breaker/target/deploy/.cache`:

| Program | ID | sha256 |
|---|---|---|
| Phoenix Eternal | `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` | `302004ae6d89b08f905ecda265d3fca77ed43ab30475396c150b3b70b91162f4` |
| Hawkeye | `RiSeVw3ZjNfsaXPRb4mgaqYaEEt41pNNJoDvVh7pgQj` | `20ce7b3580d8ead7000778c7f1622c9d1e4df0525e68b39bb34ff6822795dd84` |
| Ember | `EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy` | `cbf33bb02b0f6b30dcc8083e80ee7e3e9565647236b084074fc754aa6753ded0` |
| Flight | `F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W` | `67a53143990b2af3f024c370e34b3faaa9f71ce7936d48574dc4a7881020e615` |
| Flicker | `FLickryJ5sBSyBRj7sSzMnsP93jvPxEqNKjvG49q9CEU` | `54dd251a33a678519163264249160ab6f3d7d0ef1b93ec576483aa364e4c4208` |

- Code: instruction `trip_probe` in `programs/breaker/src/trip_probe.rs`; tests in `programs/breaker/tests/gate.rs`.
- Command and result:

```sh
cargo build-sbf --manifest-path programs/breaker/Cargo.toml
PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 \
cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture
# 15 tests run: 15 passed, 0 skipped (14 gate tests and the inherited example test); no "skipping" lines
```

## Scenario

- Trader `taker0` of the default fixture, subaccount 0, `max_positions = 128` (cross margin). Collateral withdrawn down to 560 USDC, then longs of 0.05 BTC (500 lots) and 1 ETH (1,000 lots) on that one trader account.
- The trader wallet signs `CreatePermission` and `SetPermission` for the delegate PDA `["delegate", trader_account, nonce]` of the Breaker program: bits `POSITION_AUTHORITY_PERMISSION` (8192), expiry = clock + 3,600 s, `allowed_signer_actions = 1`.
- Marks moved down with the fixture's `move_market_price_usd` to BTC 99,600 and ETH 3,490, just above the best fixture bids (99,500 and 3,485), so a sell fills at or below mark.
- Result: effective collateral / maintenance margin = 1.897, below the test threshold 2.0. Effective collateral 482.0 USDC, above initial margin 423.5 USDC.
- `trip_probe`, sent by a separate keeper signer, sells 200 BTC lots (0.02 BTC) reduce-only, with `min_base_lots_to_fill = 200`, a limit 2 % below Hawkeye's mark (97,608) and `last_valid_slot = slot + 5`. It reads Hawkeye margin and asset before and after the order in the same instruction, and fails unless the position shrank by the required amount without flipping and `ec_after × mm_before > ec_before × mm_after`.

## Passed

"Passed" means the test ran and the outcome matched GATE-TEST.md. For the tests where GATE-TEST.md asks only for a report (G8, G9, G10), it means the behaviour was produced and is pinned by assertions. Every negative test asserts the exact Phoenix error and log line, and that position, margin and permission are unchanged afterwards.

| ID | Test | Outcome |
|---|---|---|
| G1 | PDA with permission places a reduce-only market order on the cross account | BTC position 500 → 300 lots. Phoenix logs `Place Market Order` inside the Breaker CPI. The wallet stays the primary position authority; the permission goes from 1 action and bits 8192 to 0 and 0. |
| G2 | Hawkeye read after the order, same instruction | The in-instruction reads equal independent Hawkeye reads. Before: ec 482,009,250, mm 254,080,000, 500 lots. After: ec 479,312,750, mm 187,348,000, 300 lots. EC/MM 1.897 → 2.558. Effective collateral fell slightly (fill below mark), so the improvement comes from lower maintenance margin. |
| G3 | Fill smaller than `min_base_lots_to_fill` | Whole transaction fails with `OrderIocMinimumNotMet` (custom 0x6002); nothing changes. Partial case: sell 500 with limit 99,400, `Filled base: 400 base lots`. Zero case: limit 99,600 above the best bid, 0 filled. |
| G4 | Order that would increase or flip the position | Increase (buy 100 on the long): rejected, `OrderReduceOnlyIncreaseExposure` (0x600c). **Difference from the brief:** a flip (sell 900 on a 500-lot long) is not rejected. Phoenix clamps it to the position (`Original order size: BaseLots(900), new order size: BaseLots(500)`). With minimum fill 900 the transaction then fails with 0x6002; with minimum fill 1 the position closes to 0 and never turns short. |
| G5a | Post-check fails on purpose, then read the permission | The order filled inside the instruction, then the post-check failed (Breaker error 6105). Everything rolled back: permission still bits 8192 and 1 action; position and margin unchanged. |
| G5b | Valid call | Fills, 500 → 300 lots; remaining actions 0, bits 0. |
| G5c | Second valid call | Rejected by Phoenix: `Permission account does not have position authority permission`, `InstructionError(1, IncorrectAuthority)`. Nothing changes. |
| G6 | Call after the permission expired | Rejected: `Permission has expired at timestamp: 3600`, `IncorrectAuthority`. Control: the same clock jump to 10 s before expiry, call passes. |
| G7 | Call after the trader revoked the permission | Revoke = `SetPermission` with permission bits 0, signed by the trader wallet (the SDK's documented revoke, `ts/src/core/ixBuilders/Twap/ix.ts:249`). It also sets the action counter to 0. The next call is rejected: `does not have position authority permission`, `IncorrectAuthority`. `RevokePermission` also exists. Phoenix logs it as `Phoenix Eternal Admin: RevokePermission`, while `CreatePermission` and `SetPermission` log `Phoenix Eternal: …`, which suggests an admin instruction (inferred from the log prefix). Its account list is not published; a guessed list failed with `AccountPdaMismatch` (0x102), which says nothing about the instruction. |
| G8 | Same order when the account is already below maintenance margin | Phoenix accepts. Before: EC/MM 0.863, risk tier 3, liquidatable. After selling 200 lots at 95,900 (mark 96,000): EC/MM 1.154, risk tier 1, not liquidatable. No `MarginInvalidStateChange`. Setup: stale maker levels cancelled, prices BTC 96,000 / ETH 3,400, one fresh maker bid of 500 lots at 95,900. |
| G9a | A different trader's account | Rejected: `Permission account authority mismatch`, `IncorrectAuthority`. The other trader's position is unchanged. |
| G9b | A different subaccount of the same wallet | **Accepted.** The parent's delegate and permission closed a 50-lot BTC long in the wallet's isolated subaccount 1, which the delegate's seeds do not name, and the action was used up. The permission is wallet-wide. |
| G10a | Limit far outside the mark | A sell limit of 50,000 (50 % below the mark) is not rejected; the order fills at the best bid of 99,500. |
| G10b | Execution far from the mark, thin account | Only bid at 85,000 (15 % below the mark): rejected with `MarginInsufficient` (0x5001), log `Risk-reducing market order worsened risk state`. This is Phoenix's own risk check, not the execution price band error. |
| G10b′ | Execution far from the mark, well-collateralised account | Same book, trader `taker1` with 10M USDC sells 100 lots reduce-only with a plain order: accepted at 85,000, no band error. |
| G10c | Exchange in maintenance (instead of a closed market) | `ChangeExchangeStatus` with maintenance on, signed by the fixture's root authority: the call is rejected with `ExchangeStateDisallowsAction` (0x2001), log `Global configuration must be active`. |

## Failed

None.

## Not run

| ID | What | Why |
|---|---|---|
| G10 | Order outside the market's execution price band (`OrderOutsideExecutionPriceBand`, 0x600d) | The fixture did not produce it. A far limit fills at the book (G10a). A fill 15 % below the mark failed the margin check on the thin account (G10b) and went through on a well-collateralised one (G10b′), so in this fixture the band is wider than 15 % or not set. |
| G10 | Market set to a closed or internal status | `ChangeMarketStatus` has no builder and no account list in rise-public. Building it would mean guessing. G10c covers the exchange-wide maintenance status instead. |
| — | DelegateTrader fallback path | Only required if G1 failed. |

## Proof of the permission path

- The primary position authority of the trader account is the trader wallet before and after every call (`Trader.position_authority == wallet`, asserted in G1 and G5). The program logs `position_authority_is_wallet=true` before and after the order.
- The delegate PDA is not a signer of the outer transaction. It signs only through `invoke_signed` inside the program.
- The single-use permission is consumed by the successful call (actions 1 → 0, bits 8192 → 0). A failed call does not consume it (G5a), and after it is used up Phoenix rejects the delegate (G5c).
- Every transaction the tests build is a legacy transaction with real signatures, a `SetComputeUnitLimit(1,400,000)` instruction first, and LiteSVM's default limits. Nothing raises compute or size limits. The fixture's own helpers (`execute_setup`, `send_fixture_transaction`, `move_market_price_usd`, oracle and spline updates) send their transactions without a compute budget instruction.

## Cost and size of `trip_probe`

- Compute units, full transaction: 164,369. Of these, the program uses 164,219: two Hawkeye margin reads (14,924 each), two asset reads (8,806 each) and the delegated order in Phoenix (48,535). The other runs used 164,134 to 164,686.
- Accounts in the transaction: 15. These are the keeper, the compute budget program, the Breaker program and 12 instruction accounts. One signature.
- Serialized transaction size: 666 bytes of the 1,232-byte limit.
- Address lookup table needed: not in this fixture. The fixture has one global trader index arena and one active trader buffer arena. Each further arena on mainnet adds 32 bytes, so about 17 more accounts fit. The real `trip` adds the rule account, and possibly a second asset view. Count mainnet arenas before deciding.

## Consequences for the design

1. **Bind the target account (G9b).** The permission is per wallet and delegate, and Phoenix only checks that the trader account's authority matches the permission's authority. `trip` must reject any trader account other than the one in the rule and in the delegate seeds. `trip_probe` deliberately does not check this, so that G9 could measure it.
2. **Single use works as SPEC assumes (G5).** A failed transaction rolls back the use; a filled order uses it and clears the bits; a second call is rejected by Phoenix.
3. **Reduce-only clamps rather than rejects a flip (G4).** The program's own checks for "no flip" and "shrank at most by the ordered size" stay useful. Set `min_base_lots_to_fill` to the intended size.
4. **The price limit is Breaker's job (G10).** Phoenix rejects a risk-reducing order that would worsen the risk state (G10b), but no execution band stopped a fill 15 % below the mark for a well-collateralised account (G10b′). The bounded price in the rule is the guard against bad fills.
5. **`trip` still works when the account is already below maintenance margin (G8).**
6. **Revoke in the app = `SetPermission` with bits 0 (G7).** Expiry is enforced by Phoenix (G6).
7. **`trip_probe` must never be deployed.** It is a test instrument: anyone can call it, the caller chooses size and price, and it does not bind the target account. The real `trip` takes accounts only and reads its limits from the signed rule (SPEC.md).

## Assumptions

Each marked as verified by test, read in source (file and line), or guessed.

- In the delegated order CPI, account order, writability and signer flags match the TypeScript builder (`rust/ix/src/cpi.rs:1082` against `ts/src/core/ixBuilders/PlaceMarketOrderDelegated/ix.ts`). Read in source; the working fill in G1 confirms it. The instruction bytes were not compared with the TypeScript builder's output. `last_valid_slot`, `match_limit` and `client_order_id` are set but no test makes them matter (no test lets `last_valid_slot` expire).
- CreatePermission and SetPermission were hand-built as in `programs/trader-onboarder/tests/trader_onboarder.rs:599` and `:619`, with an expiry added. Phoenix accepted them and the permission decodes as expected. Verified by test.
- Cross margin: `max_positions = 128`. `rust/ix/src/register_trader.rs:68` documents 128 as cross margin and 1 as isolated; asserted in G1. The two positions share one margin view: maintenance margin is the sum of BTC and ETH. Read in source and verified by test.
- Subaccounts 1 and up are isolated: `rust/ix/src/limit_order.rs:57`. The child had `max_positions = 1`. Read in source and verified by test.
- Hawkeye asset ids: BTC 0, ETH 1, SOL 2. Verified by test.
- Liquidity: in this fixture the maker orderbook levels are the only liquidity. With them cancelled, a 200-lot sell filled 0 lots. Verified by test.
- `move_market_price_usd` moves the oracle and the spline but not the maker levels: `rust/litesvm-test/src/context.rs:236`. The scenario therefore puts the marks just above the best bids. Read in source and verified by test.
- The clock: LiteSVM starts with `unix_timestamp = 0`, and the fixture's oracle timestamps start at 1,900,000,000 (`context.rs:33`). G6 moves the clock with `set_sysvar`; the control call shows that the jump alone does not break the order. Verified by test.
- The exchange root authority is the fixture `payer`, as in `programs/trader-onboarder/tests/trader_onboarder.rs:86`. Read in source and verified by test (G10c).
- `RevokePermission` is an admin instruction. Phoenix logs it with the `Admin` prefix; `CreatePermission` and `SetPermission` log without it (seen in the tests). Its account list is unknown. Inferred from the log prefix, not verified.
- Stack: Solana's 4 KB frame limit required splitting the CPI calls into separate non-inlined functions. A build with a frame overflow prints `Error: Function ... overflows` and still exits 0. The final build has no such line. Verified by build log.
- Mainnet arena counts, and with them the real transaction size: not measured. Guessed as small, still to be checked.

## Logs

The tests print every program log (`--no-capture`). Each negative test asserts its Phoenix log line; the lines are quoted in the tables above.
