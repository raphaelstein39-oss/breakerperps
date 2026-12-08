# How Breaker works

For readers who know Phoenix and want to check what Breaker does. Every statement points to a file and line, to a gate test (`docs/gate/GATE-RESULT.md`, G1 to G10) or to a section of `SPEC.md`.

- Line numbers refer to commit `5efc006677f126b0ab16e1d6b808a5fc8048640d` of this repository. Up to commit `4405653` (main on 7 December), `programs/breaker`, `packages/keeper/src`, `packages/core/src`, `deployments/` and `docs/gate/GATE-RESULT.md` are unchanged (`git diff 5efc006 4405653` on these paths is empty), so the line numbers hold there too. Sections 7 and 8 also cite `DECISIONS.md`, `app/src/links.ts` and `docs/DEPLOY.md`; their line numbers refer to `4405653`.
- The program on mainnet was built from commit `ba378ea27131d7c94a2c575b219ef1a13d59954d` (`deployments/mainnet.json:2`). Between the two commits, `programs/breaker/src`, `programs/breaker/Cargo.toml` and the `vendor/rise-public` submodule are identical (`git diff ba378ea 5efc006 -- programs/breaker/src programs/breaker/Cargo.toml vendor` is empty). The only change in `programs/` is the off-chain reader `programs/breaker/examples/mainnet_facts.rs`.
- Phoenix references point to `vendor/rise-public` at commit `930d60041906c64eb388d74dfdccb1fe70138db6`.
- `SPEC.md` is the specification, draft 61 of 8 December 2026. Against draft 46 it corrects section 5, steps 4 and 5 (the return-data checks), one line range in section 6, sections 5 and 9 on a late trip below 1.00×, and section 11c on the feature names of the test-only code. It also describes the keeper on Fly.io and gives the compute units of the deployed build and of one mainnet execution (section 7) and adds sections 8c and 8d, which are about the web app. Where this file names a SPEC section, the section number is given, not a line.
- Section 7 takes the values of two transactions from the chain (`getTransaction` on Solana's public RPC, 7 December 2026), the instruction names from Solscan, the name of the Lighthouse program from orbmarkets.io and the earlier executions from `DECISIONS.md`; the source is named per value.

## 1. What Breaker is, in five lines

1. Breaker is an account-level stop for one cross-margin perp account on Phoenix (SPEC.md section 1).
2. The trader signs one rule: below a multiple of the account's maintenance margin, reduce one chosen position once, by at most a signed quantity, at a bounded price (`programs/breaker/src/rule.rs:52-67`).
3. Anyone can call `trip`. It takes accounts only, no parameters (`programs/breaker/src/lib.rs:154-161`).
4. `trip` places one reduce-only market order through a Phoenix permission held by a program address, and fails unless the position shrank and the buffer improved (`programs/breaker/src/trip.rs:119-141`).
5. The program has no instruction that withdraws or opens a position. Its default build knows `arm`, `disarm` and `trip` only (`programs/breaker/src/lib.rs:73-117`).

## 2. What the trader signs

One transaction from the trader's wallet, built by `buildArmInstructions` (`packages/core/src/instructions.ts:150-189`):

1. Phoenix `CreatePermission` for the delegate, only if that permission account does not exist yet (`instructions.ts:185`).
2. Phoenix `SetPermission` for the delegate with `POSITION_AUTHORITY_PERMISSION`, the rule's expiry and one allowed action (`instructions.ts:186`). The bit is `1 << 13` (`vendor/rise-public/ts/src/core/permissionInstructions.ts:77`; Breaker's copy at `programs/breaker/src/arm.rs:33`).
3. Breaker `arm` with nonce, market, direction, threshold, maximum and minimum quantity, price limit and expiry (`instructions.ts:157-167`; decoded as `ArmParams`, `arm.rs:37-47`).

The delegate is the program address `["delegate", trader_account, nonce]` of the Breaker program (`instructions.ts:169`, `arm.rs:96-99`). As a program address it has no private key, and it is not a signer of the outer transaction: it signs only inside `trip` through `invoke_signed` (`trip.rs:427-436`; `docs/gate/GATE-RESULT.md:78`). The permission account is Phoenix's `["permission", authority, delegate]` (`vendor/rise-public/rust/accounts/src/pda.rs:49-60`).

What `arm` checks before it writes the rule:

- The wallet signed (`arm.rs:61-63`).
- The trader account is owned by Phoenix, belongs to the signer, is subaccount 0 (the cross-margin account) and sits at Phoenix's trader address for that wallet (`programs/breaker/src/checks.rs:45-69`).
- The market is on the allowlist SOL, BTC, ETH (asset ids 0, 1, 2; `rule.rs:18`, `arm.rs:71-73`). The threshold is above 1.00× (`arm.rs:74-76`). The minimum fill is above 0 and not above the maximum (`arm.rs:77-79`). The expiry is in the future (`arm.rs:80-82`).
- The price limit is below the cap of section 5 below (`arm.rs:83-92`).
- The permission is Phoenix's account for this wallet and this delegate. It carries exactly the position-authority bit, the rule's expiry and one remaining action (`arm.rs:157-190`).
- An armed rule that has not expired is never overwritten (`arm.rs:108-115`).

The rule account is the program address `["rule", trader_account]` (`arm.rs:103-107`), so one trader account has at most one rule. Its layout is in `rule.rs:69-83`.

Revoking is a separate Phoenix `SetPermission` with permission bits 0 (`instructions.ts:202`). After it, Phoenix rejects the delegate (G7).

## 3. What trip does, step by step

`trip` is one instruction in one transaction (`trip.rs:81-149`). If any step fails, the whole transaction fails, and the order, if it was already placed, is rolled back with it. After a failed `trip` the permission still has its one action and the position is unchanged (G5a).

Before any cross-program call, `validate` checks the accounts (`trip.rs:151-246`):

1. The rule account is writable, owned by Breaker, has the rule's size and discriminator, and sits at `["rule", stored trader_account, stored bump]` (`trip.rs:157-161`, `rule.rs:92-95`, `rule.rs:142-158`). The rule is armed and not expired on the on-chain clock (`trip.rs:163-169`).
2. The Phoenix and Hawkeye program accounts equal the constants (`trip.rs:171-177`).
3. The accounts match each other and the rule:
   - The trader account is the rule's (`trip.rs:180-184`).
   - The log authority (`trip.rs:186-188`) and the global configuration (`checks.rs:73-81`) sit at their Phoenix addresses.
   - The delegate is the rule's program address with the stored bump (`trip.rs:191-194`, `rule.rs:162-172`).
   - The permission is Phoenix's account for (rule authority, delegate) (`trip.rs:249-270`).
   - The perp asset map is the one the global configuration names (`checks.rs:84-92`).
   - The orderbook is for the rule's asset id, and the spline collection belongs to that orderbook (`trip.rs:277-295`).
   - The arena headers match the global configuration, the arena count comes from each header, and each further arena sits at Phoenix's address `[seed, index as u16 little endian]` (`trip.rs:303-334`).
   - No account appears twice, and no account is left over (`trip.rs:216-228`).

Then:

4. Hawkeye `ViewMargin`. Right after the call the program checks that the return data comes from Hawkeye and decodes it with rise-public's `decode_hawkeye_return_data`, which checks the magic and the length (`trip.rs:459-500`; `vendor/rise-public/rust/ix/src/hawkeye.rs:197-231`). `trip` goes on only if `effective_collateral * 10000 < threshold_bps * maintenance_margin`, compared in `i128` (`trip.rs:84-99`).
5. Hawkeye `ViewMarginForAsset` for the rule's asset, with the same checks, and the returned asset id must be the rule's (`trip.rs:502-525`). The position must be on the rule's side and at least the minimum fill (`trip.rs:101-114`).
6. The price limit from Hawkeye's mark: a long sells no lower than mark × (1 − slippage), rounded up to the tick; a short buys no higher than mark × (1 + slippage), rounded down (`trip.rs:116-117`, `trip.rs:336-357`).
7. One CPI `PlaceMarketOrderDelegated` (`vendor/rise-public/rust/ix/src/cpi.rs:1082`), signed by the delegate (`trip.rs:398-457`):
   - Side: opposite to the position (`trip.rs:406-409`).
   - Quantity: `num_base_lots` = min(signed maximum, current size) (`trip.rs:120`).
   - Minimum fill: `min_base_lots_to_fill` = the signed minimum (`trip.rs:442`).
   - Price: `price_in_ticks` = the limit from step 6 (`trip.rs:439`).
   - Flags: `order_flags = ReduceOnly`, a constant (`trip.rs:451`).
   - Own orders: `self_trade_behavior = CancelProvide` (`trip.rs:447`). If the trader's own resting order in that market would trade against the reducing order, Phoenix cancels it and the trip goes on.
   - Slot: `last_valid_slot` = current slot + 2 (`trip.rs:49-50`, `trip.rs:121-124`).
8. Fresh Hawkeye reads after the order (`trip.rs:131-133`). The position kept its direction or is flat, and shrank by at least the signed minimum and at most the signed maximum (`trip.rs:366-377`).
9. The buffer improved: `EC_after * MM_before > EC_before * MM_after` in `i128`, or `MM_after == 0` with `EC_after > 0` (`trip.rs:378-391`).
10. Only then the rule's status becomes `tripped` (`trip.rs:136-141`).

The program logs one line before the order and one after it (`trip.rs:125-128`, `trip.rs:142-147`). Every refusal logs `breaker: error <code>: <reason>` (`programs/breaker/src/errors.rs:48-52`), with the codes in `errors.rs:8-46`.

## 4. What the gate test showed about Phoenix, and what Breaker does about it

The gate test ran on 2 December 2026 in LiteSVM with Phoenix's mainnet binaries (`docs/gate/GATE-RESULT.md:9-21`). It used a test-only instruction, `trip_probe`, which is not in the default build (section 9 below).

| Observation | Gate | Consequence in the design |
|---|---|---|
| A program address that holds a Phoenix permission with one action can place a reduce-only market order on a cross-margin account, and Hawkeye can be read again in the same instruction | G1, G2 | `trip` uses exactly this path (`trip.rs:398-457`, `trip.rs:131-133`) |
| A fill below `min_base_lots_to_fill` fails the whole transaction | G3 | `trip` passes the signed minimum as `min_base_lots_to_fill` (`trip.rs:442`) |
| Reduce-only rejects an increase, but clamps an order larger than the position to the position instead of rejecting it | G4 | `trip` caps the order at the current size and checks direction and shrink itself (`trip.rs:120`, `trip.rs:366-377`) |
| A failed attempt leaves the one action unused. A fill uses it up and clears the bits. A second call is rejected by Phoenix | G5a, G5b, G5c | `arm` requires exactly one action (`arm.rs:186-188`). A rule trips once (`trip.rs:136-141`) |
| Phoenix enforces the permission's expiry | G6 | `arm` requires the permission's expiry to equal the rule's (`arm.rs:183-185`). `trip` checks the rule's expiry itself (`trip.rs:167-169`) |
| `SetPermission` with bits 0 revokes the delegate | G7 | The app's revoke is that instruction (`packages/core/src/instructions.ts:202`) |
| Phoenix accepts a reducing order from an account already below maintenance margin | G8 | Arming below the threshold is allowed. A late trip can still work, but below 1.00× it can be refused with error 7049, because step 9 may find that the ratio did not improve (section 5 below; SPEC.md sections 5 and 9) |
| The permission is granted per wallet, not per trader account: it also reached the wallet's isolated subaccount | G9b | `trip` rejects any trader account other than the rule's (`trip.rs:180-184`). The rule and the delegate addresses are derived from that account (`rule.rs:151`, `rule.rs:166`). `arm` accepts only subaccount 0 (`checks.rs:58-60`) |
| A sell limit 50% below the mark is not rejected. A fill 15% below the mark went through on a well-collateralised account. On a thin account Phoenix rejected it as worsening the risk state | G10a, G10b′, G10b | The rule's price limit is the bound on a bad fill (`trip.rs:336-357`), and `arm` caps it (section 5) |
| With the exchange in maintenance, the order is rejected | G10c | The trip fails and nothing changes. The keeper simulates again on its next pass (`packages/keeper/src/keeper.ts:155`) |
| An order outside Phoenix's execution price band was not produced in the fixture | G10, not run (`docs/gate/GATE-RESULT.md:72`) | Not tested |

## 5. Margin math and the cap on the price limit

Definitions (SPEC.md section 9):

- Effective collateral (EC) = collateral + discounted positive uPnL + negative uPnL + unsettled funding.
- Maintenance margin (MM) = 50% of initial margin on mainnet's SOL, BTC and ETH. Phoenix stores the factor per market as `risk_factors[0]` (`vendor/rise-public/rust/accounts/src/perp_asset_map/metadata.rs:70`).
- The buffer Breaker uses is EC / MM. At 1.00× the account can be liquidated. The rule trips below `threshold_bps / 10000` (`trip.rs:84-99`).

The program takes EC and MM from Hawkeye and does not compute them (`trip.rs:85-87`, `trip.rs:132`, `trip.rs:378-381`). The keeper does not read them itself: it simulates `trip`, which reads them (section 6).

The cap on the price limit. Selling notional N at slippage s with taker fee f lowers EC by N × (s + f) and lowers MM by N × m / L, with L the market's maximum leverage and m the maintenance factor. The dollar buffer (EC − MM) only grows if s + f < m / L. `arm` checks this in integers (`checks.rs:134-144`):

```
(max_slippage_bps × 100 + 350) × 10,000 × L  <  min(m_bps, 5,000) × 1,000,000
```

- The fee f is the constant 0.035% (`checks.rs:15-16`). It is not read from chain.
- The leverage L is tier 0 of the market, read from the perp asset map at arm time (`checks.rs:119-125`). Tiers are non-increasing (`vendor/rise-public/rust/math/src/leverage_tiers.rs:55-58`), so tier 0 gives the tightest cap.
- The factor m is the stored maintenance factor, capped at 50% (`checks.rs:131-132`, `checks.rs:141`), so the cap is never looser than with 50%.

With m = 50%:

| Max leverage | Highest accepted `max_slippage_bps` |
|---|---|
| 20× | 246 |
| 25× | 196 |
| 40× | 121 |

For an account that pays a higher taker fee than 0.035%, a fill close to the cap can lower the dollar buffer. `trip`'s own check is on the ratio, uses the values Hawkeye returns after the order, and holds regardless (`trip.rs:378-391`).

The cap is about the dollar buffer. The ratio EC / MM, which step 9 checks, rises with the same fill only while the account is at or above 1.00×. Selling notional N changes `EC_after × MM_before − EC_before × MM_after` by N × (d × EC − c × MM), with d = m / L the maintenance margin per unit of notional and c = s + f, so the ratio rises only if c < (EC / MM) × d (SPEC.md section 9). Below 1.00× a late trip can therefore be refused with error 7049 (`BUFFER_NOT_IMPROVED`, `programs/breaker/src/errors.rs:44`), and then nothing changes. `programs/breaker/tests/post_check.rs:238-243` shows such a refusal. An account whose collateral value is zero or negative cannot trip at all (SPEC.md section 9).

## 6. The keeper

The keeper is a Bun process in `packages/keeper`. It holds only SOL for fees (SPEC.md section 3). Since 7 December it runs on Fly.io as one Machine with restart policy `always`, built from the repository's `Dockerfile` and `fly.toml`, in send mode. The keypair reaches the Machine as a Fly secret written to a file at boot, never in the image. There is no standby Machine and no heartbeat (SPEC.md section 7).

- Each pass reads the armed rules from chain with `getProgramAccounts`, filtered on the rule's size, discriminator and status byte (`packages/keeper/src/discover.ts:17-23`). Rules past `expires_at` are dropped before any further request (`keeper.ts:118-125`). After each pass it waits 5 seconds (`packages/keeper/src/main.ts:12`, `main.ts:35`).
- It builds the `trip` accounts from chain: delegate and permission from the rule, the perp asset map and arena headers from Phoenix's global configuration, the market from the perp asset map (`packages/keeper/src/resolve.ts:54-72`). Arenas are derived with a two-byte index as the program does (`packages/core/src/trip.ts:52-65`), not with the TypeScript SDK's one-byte index (`vendor/rise-public/ts/src/core/helpers.ts:182`).
- Simulate, then send. It simulates the `trip` transaction (`keeper.ts:148-151`). If the simulation fails, nothing is sent (`keeper.ts:155`). If it succeeds, the keeper sends the same instruction (`keeper.ts:169-175`).
- Dry run is the default: no keypair file is opened and nothing is sent. Sending needs `--send` and `KEEPER_KEYPAIR_PATH` (`packages/keeper/src/mode.ts:10-21`, `packages/keeper/src/start.ts:50-71`).
- Fees:
  - The compute unit limit is the simulated use plus 20%, at least 300,000 and at most 1,400,000 (`packages/core/src/trip.ts:83-91`).
  - The compute unit price is the 75th percentile of the non-zero `getRecentPrioritizationFees` values for the trip's writable accounts, clamped to 10,000 to 2,000,000 micro-lamports per compute unit. Both bounds can be set (`packages/keeper/src/fee.ts:12-24`, `start.ts:31-40`).
  - The compute budget instructions come before `trip` (`packages/keeper/src/tx.ts:71-79`).
- Retries:
  - A send that was refused before it went out, or that never landed before its blockhash expired, does not count. The next pass simulates again (`keeper.ts:186-194`).
  - After a transaction that landed and failed, the keeper waits 30 seconds before the next send for that rule, doubling up to 10 minutes. A success or a new nonce resets the wait (`keeper.ts:36-37`, `keeper.ts:195-206`, `keeper.ts:102-108`). The wait lives in memory, so a restart resets it (`keeper.ts:14-17`).
  - On HTTP 429 a request is tried up to six times, waiting 0.5 s and doubling (`packages/keeper/src/rpc.ts:34-40`, `packages/core/src/retry.ts:14-25`).
- A rule with a transaction in flight is skipped until that transaction is confirmed, failed or expired (`keeper.ts:129-130`, `packages/core/src/confirm.ts:18-48`).
- It reports confirmed outcomes only, `tripped` or `trip failed` (`keeper.ts:195-206`), and logs the latest simulation separately (`keeper.ts:153-154`).

Any other caller can send `trip` too: it needs no signature from the trader or the keeper (`lib.rs:154-161`, `trip.rs:1-2`).

## 7. One execution on mainnet

The execution the web app links as "A real execution on mainnet" (`app/src/links.ts:10`) is transaction `5USM3MDtfdpJtJg2K4YJFjS8o6QFjw3YxZizVJ5ydvxCcJkkR91fsjnjrfW9rK4AbjXNFpv2bzA47RfQr68a27ye`. It ran on the owner's own account at small size. Anyone can check it in a block explorer, for example https://solscan.io/tx/5USM3MDtfdpJtJg2K4YJFjS8o6QFjw3YxZizVJ5ydvxCcJkkR91fsjnjrfW9rK4AbjXNFpv2bzA47RfQr68a27ye.

From the chain, as recorded in `DECISIONS.md:200`:

- Slot 478,323,329, 6 December 2026 20:52:40 UTC, finalized, no error.
- It executed the rule armed at 20:52:36 UTC on the same day: nonce 1796590352716, ETH long, trigger 3.00×, at most 5 and at least 4 lots. For the demo the trigger was set above the account's buffer, so the next pass of the keeper could send `trip` at once.
- It is the third execution at that rule address. The two before it are `4rhx…xUVK` and `4UKf…KoyJ`.

The program's two log lines (`trip.rs:125-128`, `trip.rs:142-147`) give the state before and after the order. Verbatim from the transaction:

```
Program log: breaker: trip before ec=725301 mm=319286 base_lots=11 mark_ticks=14513 order_lots=5 min_fill=4 limit_ticks=14296
Program log: breaker: tripped after ec=721661 mm=174144 base_lots=6
Program FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro consumed 265986 of 322337 compute units
```

The same values, read:

| | Before the order | After the order |
|---|---|---|
| `base_lots` (ETH, 3 decimals) | 11 (0.011 ETH long) | 6 (0.006 ETH long) |
| `ec`, effective collateral (6 decimals) | 725,301 ($0.725301) | 721,661 ($0.721661) |
| `mm`, maintenance margin | 319,286 ($0.319286) | 174,144 ($0.174144) |
| Buffer EC / MM | 2.27× | 4.14× |

Against the steps of section 3:

- Step 4: 725,301 × 10,000 < 30,000 × 319,286, so the account was below its trigger of 3.00×.
- Step 6: the mark was 14,513 ticks. With the rule's 150 basis points (arming log below) the lowest accepted price is 14,513 × 0.985 = 14,295.3, rounded up to 14,296 ticks, the logged `limit_ticks` (`trip.rs:336-357`).
- Step 7: the order sold 5 lots, the signed maximum, which is below the position of 11 (`trip.rs:120`).
- Step 8: the position kept its direction and shrank by 5 lots, between the signed minimum 4 and maximum 5.
- Step 9: `EC_after × MM_before` = 721,661 × 319,286 is larger than `EC_before × MM_after` = 725,301 × 174,144. Effective collateral fell by $0.00364 and maintenance margin by $0.145142.

The transaction itself (`getTransaction`, 7 December 2026; Solscan's page "Instruction Details" shows the same and names the instructions):

- 660 bytes, version 0 without an address lookup table, one signature, 16 accounts. `trip` itself gets 13 accounts and 8 bytes of data: the instruction's discriminator and nothing else (`lib.rs:133`, `lib.rs:154-160`).

- Signer and fee payer: `F67TL8UECm35Y3ot9zCatBEdGw8K5QZ3nXEjntdDnyKE`, the fee payer of this transaction (read from chain); the owner ran the keeper with this wallet on 6 December. The keeper then ran on the owner's machine; it has run on Fly.io since 7 December (section 6).
- Instructions: two compute budget instructions (150 compute units each), then `trip` (265,986).
- Inner instructions of `trip`, in order (seven in the transaction's metadata: five at the first level below `trip`, two below the Phoenix order):
  1. `viewMargin` and 2. `viewMarginForAsset`, program `RiSeVw3ZjNfsaXPRb4mgaqYaEEt41pNNJoDvVh7pgQj`, Hawkeye. This is the account `trip` compares with `HAWKEYE_PROGRAM_ID` before any call (`trip.rs:171-177`). Steps 4 and 5.
  3. `placeMarketOrderDelegated`, program `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih`, Phoenix Eternal, with Phoenix's own `logEventLengths` and `log` below it. Step 7.
  4. `viewMargin` and 5. `viewMarginForAsset`, Hawkeye again: the fresh reads after the order (`trip.rs:131-133`). Step 8.
- Compute units: 266,286 used, limit 322,637 (also in SPEC.md section 7). The keeper sets the limit to the simulated use plus 20%, rounded up (`packages/core/src/trip.ts:83-91`), which corresponds to a simulated use of 268,864.
- Compute unit price 10,000 micro-lamports, the keeper's lower bound (`packages/keeper/src/fee.ts:12-24`). Fee 0.000008227 SOL: 5,000 lamports for the one signature and 3,227 lamports priority fee (322,637 × 10,000 / 1,000,000, rounded up).

The arming of the same rule is transaction `2HP5ENjVnYxvJ9DhSR54F9WZ8HAhMiG36Et8ysUKNdKNoirGfjurtYVfQfncQ3ZSGW34axXC4dyGGPnzHUFNwhve`, the latest one at the rule address before the execution (`getSignaturesForAddress`, 7 December):

- Slot 478,323,309, 20:52:36 UTC, no error. Signed and paid by the trader's wallet. 691 bytes, version 0 without a lookup table, one signature, 13 accounts.
- `arm` logged (`programs/breaker/src/arm.rs:141`):

  ```
  Program log: breaker: armed asset_id=2 side=Long threshold_bps=30000 max_base_lots=5 min_base_lots=4 max_slippage_bps=150 expires_at=1797195150 nonce=1796590352716
  ```

- Instructions in order: two compute budget instructions; two Phoenix instructions, in the app's order `CreatePermission` and `SetPermission` (`instructions.ts:185-186`; not decoded here); Breaker `arm` (7 accounts, 51 bytes of data); and one instruction of the Lighthouse program `L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95` with one account (1,818 compute units).
- The app builds only the three middle instructions (`buildArmInstructions`, `instructions.ts:150-189`). Neither `app/src` nor `packages/core/src`, the code that builds the arming, contains a compute budget instruction. The Lighthouse program appears nowhere in `app/src`, `packages/core/src` or `programs/`. The wallet added those three instructions before signing; Breaker did not.
- The wallet used was Phantom (owner's screen recording, not in the repository).
- Lighthouse: `L2TExMFK…` is the Lighthouse Protocol Program, with a verified build, as shown on orbmarkets.io, read 7 December 2026; not checked by us. On chain its program data `CJ5WEjifs4d77pEA9DpewppByFjHcAkNv3YYSuSoDk7c` has no upgrade authority and was last deployed in slot 294,179,293 (`getAccountInfo`, 7 December), so the program can no longer be changed.
- 45,636 compute units in total, of which `arm` 24,594. Fee 80,000 lamports, as the wallet set it.

## 8. Tests

### Program tests

`programs/breaker/tests` holds 14 test files with 95 tests. Two files need a cargo feature: `gate.rs` (14 tests, `gate-probe`) and `close_position_and_withdraw.rs` (1 test, `upstream-example`; `programs/breaker/Cargo.toml:22-30`). One test in `sbpf_version.rs` checks the test-only build and needs `test-only` (`sbpf_version.rs:32`). So the default run has 79 tests and the run with `--features test-only` has 95.

| What runs | Files (tests) |
|---|---|
| Breaker's program, built for SBPF, in LiteSVM next to the mainnet binaries of Phoenix Eternal, Hawkeye, Ember, Flight and Flicker. No mocks, no stubbed calls | `program.rs` (32): `arm`, `disarm` and `trip`; `gate.rs` (14): the gate test; `trip_position_size.rs` (2): two real trips; `close_position_and_withdraw.rs` (1): Phoenix's example, inherited; `ts_vectors.rs` (1): instruction bytes for the web app |
| The fixture loaded in LiteSVM, read without calling Breaker's program | `fixture_facts.rs` (1): asset ids, leverage and maintenance factors of the fixture markets; `market_risk.rs` (3): Breaker's read of `risk_factors[0]` and tier 0, a Rust function, against the fixture's perp asset map |
| Breaker's Rust functions called directly, without a validator | `post_check.rs` (21): the checks of steps 8 and 9; `price_limit.rs` (7): step 6; `slippage_cap.rs` (5): the cap of section 5; `arena_pda.rs` (2): arena addresses for index 1 and above |
| The built file itself | `probe_absent.rs` (3): the default build rejects the four test-only instructions and contains no probe code; `sbpf_version.rs` (2): SBPF v3; `program_id.rs` (1): Breaker's own program address |

- `PHOENIX_MAINNET_BPF_PROGRAMS=1` loads the five Phoenix programs from mainnet and caches them; `docs/SETUP.md` has the sha256 of the binaries used on 2 December. `RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1` makes a test fail instead of returning silently when a binary is missing.
- The trader accounts and order books in LiteSVM come from rise-public's test fixture (`phoenix_rise_litesvm_test`, `program.rs:16`), not from mainnet.
- The run on the deployed file: 79 and 95 passed, 0 skipped (4 December, on the file with sha256 `551b51b7…`; `docs/DEPLOY.md:90`, `docs/DEPLOY.md:299-311`).
- The native tests of `post_check` and `price_limit` were checked by hand-made changes to `trip.rs` ("mutants") in a copy outside the repository on 4 December: each of the 20 mutants turned at least one test red. The mutants and their results are not in this repository, so this sentence cannot be checked from it.

### TypeScript tests

`bun --no-env-file test` in each package (`docs/SETUP.md`); CI runs these tests on every push to `main` (`.github/workflows/ci.yml`). `packages/core/test/instructions.test.ts` and `accounts.test.ts` compare the TypeScript encoders byte for byte with `packages/core/test/vectors.json`, which `tests/ts_vectors.rs` writes from the instructions the LiteSVM tests send.

### What ran against mainnet programs, and where

- In LiteSVM: the mainnet binaries of the five Phoenix programs, with rise-public's fixture accounts (above). On the deployed file a `trip` there uses 172,567 compute units with two open positions, 187,835 with three, and 191,666 with two positions and one own resting order that gets cancelled (`docs/DEPLOY.md:92-93`; SPEC.md section 7).
- On a local validator with a real mainnet trader account and mainnet's BTC order book cloned: a `trip` sent by the keeper, 302,394 compute units (3 December, on an earlier v3 build, `9b208cd7…`; not measured on the deployed file; `docs/DEPLOY.md:94`). The book on mainnet is fuller than the fixture's (SPEC.md section 7).
- On mainnet: three executions on the owner's account at small size, the third one in section 7 (`DECISIONS.md:200`), which used 266,286 compute units. On 7 December from 15:04 UTC the keeper on Fly.io simulated `trip` for the one armed rule on every pass, and the program refused with 7042 while the account was above its trigger (`ABOVE_THRESHOLD`, `programs/breaker/src/errors.rs:37`; SPEC.md section 7).

Not tested: an arena with index 1 or above on chain (section 9), and an order outside Phoenix's execution price band (G10, section 4).

## 9. Limits and trust

- One rule per trader account, one trip per rule, one market and one direction per rule (SPEC.md section 2; `rule.rs:11`, `trip.rs:136-141`). After a successful trip the rule is used up. The trader arms again for another one.
- A rule applies to whatever position is open in its market and direction when it trips, also a position the trader closed and reopened after arming. `trip` reads the current position (`trip.rs:101-114`).
- The Phoenix permission is general trading authority. Market, direction, quantity and reduce-only are enforced only by the Breaker program's code (SPEC.md section 6), and the permission reaches every subaccount of the wallet (G9b).
- If the trader's own resting order in the rule's market stands in the way of the reducing order, Phoenix cancels it (`trip.rs:447`; SPEC.md section 2).
- The price limit is the only bound on a bad fill (G10a, G10b′). The cap on it assumes a taker fee of 0.035% (`checks.rs:16`).
- The rule buys room. It does not rule out liquidation: after its one order the account can still fall to 1.00× (SPEC.md section 10).
- The program's upgrade authority is kept. Whoever holds it can replace the code that narrows the permission (SPEC.md section 11b). The build commit is recorded in this repository, not on chain (`deployments/mainnet.json:2-5`). `docs/DEPLOY.md` has the command that compares the hash with the program on chain. The program has not been audited (SPEC.md section 11b).
- `disarm` checks the signer, the rule, the trader account and the rent recipient, but not a nonce (`programs/breaker/src/disarm.rs:20-40`). A transaction built from a stale screen could close a newer rule and clear only an older permission. The app reads the rule again before it builds the transaction (SPEC.md section 5).
- Revoked Phoenix permission accounts stay open, and their rent does not come back (SPEC.md section 8, screen 2).
- Nothing trips a rule unless someone sends `trip`. The keeper is one process. If it does not run, a rule below its threshold waits until the keeper or any other caller sends `trip` (`lib.rs:154-161`). If a rule expires first, the program refuses it (`trip.rs:167-169`).
- Arena indexes from 1 upward are derived as Phoenix confirmed, but no such account exists on mainnet yet, so that case is not tested on chain (SPEC.md section 7).
- The test-only instructions are not in the deployed build. `trip_probe`, which lets the caller choose size and price, and the three instructions inherited from Phoenix's example, one of which withdraws collateral, compile only with the cargo feature `gate-probe` (for `trip_probe`) or `upstream-example` (for the inherited three). `test-only` turns on both, and none of them is on by default (`programs/breaker/Cargo.toml:12-20`, `lib.rs:3-18`, `lib.rs:99-114`; SPEC.md section 11c). `programs/breaker/tests/probe_absent.rs:12-96` checks that the default build rejects all four and contains no probe code.

Independent project. Not affiliated with Phoenix.
