# The Breaker program

What the on-chain program accepts, what it checks and in which order, the addresses it derives, its error codes, and the rules its code follows. For the reasoning behind the design, the margin math and the gate test, read `docs/HOW-IT-WORKS.md`.

- Line numbers refer to commit `6870ab3` (`main` on 7 December 2026). Paths without a folder: `.rs` files are in `programs/breaker/src/`, except `probe_absent.rs` in `programs/breaker/tests/`; `instructions.ts` is `packages/core/src/instructions.ts`; `Cargo.toml` is `programs/breaker/Cargo.toml`; `SPEC.md` and `CLAUDE.md` are in the repository root; `REVIEW-programm.md` is `docs/notes/REVIEW-programm.md`.
- `programs/breaker/src`, `programs/breaker/Cargo.toml` and the `vendor/rise-public` submodule are the same at `6870ab3` as at `ba378ea`, the commit of the deployed program (`git diff ba378ea 6870ab3 -- programs/breaker/src programs/breaker/Cargo.toml vendor` is empty).
- Phoenix references point to `vendor/rise-public` at commit `930d60041906c64eb388d74dfdccb1fe70138db6`. Phoenix behaviour that the code relies on is cited from there or from the gate test (`docs/gate/GATE-RESULT.md`, G1 to G10).
- Program address: `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro` (`lib.rs:36`).

## 1. Instructions

The program is written with Pinocchio, without Anchor and without an IDL. Every instruction starts with an 8-byte discriminator: the first 8 bytes of the SHA-256 of `global:<name>` (`lib.rs:89-116`; `vendor/rise-public/rust/ix/src/constants.rs:195-204`). Before dispatch the program checks that it runs under its own address and that the data has at least 8 bytes (`lib.rs:125-132`). An unknown discriminator fails with `InvalidInstructionData` and the log `breaker: unknown instruction discriminator` (`lib.rs:133-137`).

| Instruction | Signed by | Data after the discriminator | Does |
|---|---|---|---|
| `arm` | the trader wallet | `ArmParams`, 43 bytes, Borsh (`arm.rs:37-47`, decoded at `lib.rs:140-146`) | Creates or rewrites the rule account for the trader's cross-margin account |
| `disarm` | the rule's authority | none; any data is refused (`lib.rs:147-153`) | Closes the rule account and returns its rent |
| `trip` | nobody in particular: any fee payer | none; any data is refused (`lib.rs:154-161`) | Places one reduce-only order for the rule, checks the result, marks the rule tripped |

`ArmParams` in order (`arm.rs:37-47`):

| Field | Type | Meaning |
|---|---|---|
| `nonce` | u64 | Part of the delegate's address; a new nonce gives a new delegate |
| `asset_id` | u32 | The Phoenix market of the position to reduce |
| `side` | u8 (0 long, 1 short) | Direction of that position (`rule.rs:32-39`) |
| `threshold_bps` | u32 | Trigger: effective collateral below `threshold_bps / 10,000` × maintenance margin |
| `max_base_lots` | u64 | Largest reduction, in base lots |
| `min_base_lots` | u64 | Smallest reduction (minimum fill), in base lots |
| `max_slippage_bps` | u16 | Price limit relative to the mark price |
| `expires_at` | i64 | Unix time at or after which the rule can no longer trip |

The default build has no other instruction. Section 7 lists the test-only ones.

## 2. Accounts

"Signer" and "writable" are the flags with which `packages/core` builds each instruction. The program itself checks the signer of `arm` and `disarm` and that the rule account of `trip` is writable. Every other account is checked by address, owner or content, as the last column says. An account that the program or a cross-program call writes must be writable, or the Solana runtime refuses the write.

### `arm` (7 accounts; `arm.rs:3-10`, built at `packages/core/src/instructions.ts:171-181`)

| # | Account | Signer | Writable | Checked |
|---|---|---|---|---|
| 0 | Trader wallet (authority) | yes | yes | Signed (`arm.rs:61-63`). Pays the rule account's rent (`arm.rs:210-219`). Stored as the rule's authority and rent recipient (`arm.rs:124-125`) |
| 1 | Rule | | yes | Address `["rule", trader_account]` with the canonical bump (`arm.rs:103-107`); its current state (`arm.rs:108-120`) |
| 2 | Trader account | | | Phoenix's cross-margin account of the signer (`arm.rs:67`, `checks.rs:45-69`) |
| 3 | Permission | | | Phoenix's permission for (wallet, delegate) with the bits, expiry and action count the rule needs (`arm.rs:100`, `arm.rs:157-190`) |
| 4 | Phoenix global configuration | | | Constant address, owned by Phoenix (`arm.rs:83`, `checks.rs:73-81`) |
| 5 | Phoenix perp asset map | | | The address the global configuration names, owned by Phoenix (`arm.rs:84`, `checks.rs:84-92`) |
| 6 | System program | | | Address `11111111111111111111111111111111` (`arm.rs:35`, `arm.rs:64-66`) |

The app sends `arm` in one transaction after Phoenix's `CreatePermission` (only if the permission account does not exist yet) and `SetPermission` for the delegate (`instructions.ts:184-188`).

### `disarm` (4 accounts; `disarm.rs:4-8`, built at `instructions.ts:197-201`)

| # | Account | Signer | Writable | Checked |
|---|---|---|---|---|
| 0 | Rule authority (the trader wallet) | yes | | Signed (`disarm.rs:24-26`), equal to the stored authority (`disarm.rs:28-30`), still the trader account's authority (`disarm.rs:34`) |
| 1 | Rule | | yes | Owned by Breaker, right size and discriminator, address from the stored seeds (`disarm.rs:27`, `rule.rs:142-158`) |
| 2 | Trader account | | | Equal to the stored trader account (`disarm.rs:31-33`), owned by Phoenix and belonging to the authority (`disarm.rs:34`) |
| 3 | Rent recipient | | yes | Equal to the stored rent recipient (`disarm.rs:35-37`) and not the rule account (`disarm.rs:38-40`) |

The app passes the wallet as account 0 and 3, and adds Phoenix's `SetPermission` with bits 0 in the same transaction, which revokes the delegate (`instructions.ts:191-203`; G7). `disarm` itself does not touch the permission.

### `trip` (13 or more accounts; `trip.rs:4-17`, built at `packages/core/src/trip.ts:28-48`)

No account of `trip` is a signer. The fee payer of the transaction is not one of these accounts.

| # | Account | Writable | Checked |
|---|---|---|---|
| 0 | Rule | yes | Writable (`trip.rs:158-160`); owned by Breaker, right size and discriminator, address from the stored seeds (`trip.rs:161`, `rule.rs:142-158`) |
| 1 | Phoenix program | | Equal to Phoenix's program ID constant (`trip.rs:172-174`) |
| 2 | Hawkeye program | | Equal to Hawkeye's program ID constant (`trip.rs:175-177`) |
| 3 | Phoenix log authority | | Equal to the constant (`trip.rs:186-188`) |
| 4 | Phoenix global configuration | yes | Constant address, owned by Phoenix (`trip.rs:189`, `checks.rs:73-81`) |
| 5 | Delegate | | The rule's delegate address from the stored nonce and bump (`trip.rs:191-194`, `rule.rs:162-173`) |
| 6 | Permission | yes | Owned by Phoenix, at Phoenix's address for (rule authority, delegate) (`trip.rs:195`, `trip.rs:249-270`) |
| 7 | Trader account | yes | Equal to the rule's, owned by Phoenix (`trip.rs:180-184`) |
| 8 | Phoenix perp asset map | yes | The address the global configuration names, owned by Phoenix (`trip.rs:197`, `checks.rs:84-92`) |
| 9 | Orderbook | yes | Owned by Phoenix, a Phoenix orderbook for the rule's asset id (`trip.rs:198`, `trip.rs:277-286`) |
| 10 | Spline collection | yes | Owned by Phoenix, the spline collection of that orderbook (`trip.rs:287-294`) |
| 11.. | Global trader index arenas, then active trader buffer arenas | yes | Header address from the global configuration, arena count from the header, each further arena at Phoenix's address, all owned by Phoenix (`trip.rs:200-215`, `trip.rs:303-334`) |

The writable flags of accounts 4 and 6 to 11.. are the ones Phoenix's `PlaceMarketOrderDelegated` takes (`vendor/rise-public/rust/ix/src/cpi.rs:1117-1135`). The delegate is a signer only inside that call, by `invoke_signed` with its seeds (`trip.rs:427-436`; `vendor/rise-public/rust/ix/src/cpi.rs:1120`).

## 3. Addresses

| Address | Seeds | Program | Where |
|---|---|---|---|
| Rule | `["rule", trader_account]` | Breaker | Derived with the canonical bump at `arm.rs:103-107`; the bump is stored (`arm.rs:130`, offset 118) and every later use re-derives the address from the stored trader account and bump (`rule.rs:142-158`) |
| Delegate | `["delegate", trader_account, nonce as u64 LE]` | Breaker | Derived with the canonical bump at `arm.rs:95-99`; the bump is stored (`arm.rs:131`, offset 119) and used at `rule.rs:162-173` and for signing at `trip.rs:427-435` |
| Trader account | `["trader", wallet, [pda_index, subaccount_index]]` | Phoenix | Checked at `checks.rs:61-67`, with `subaccount_index` 0 (`checks.rs:58-60`); Phoenix's derivation at `vendor/rise-public/rust/api/src/trader_key.rs:27-30`, cross-margin index 0 at `trader_key.rs:11` |
| Permission | `["permission", authority, delegate]` | Phoenix | Checked with the bump stored in the permission account (`arm.rs:172-179`, `trip.rs:261-268`); Phoenix's derivation at `vendor/rise-public/rust/accounts/src/pda.rs:47-62` |
| Arenas | `["global_trader_index", index as u16 LE]`, `["active_trader_buffer", index as u16 LE]`, index ≥ 1 | Phoenix | Checked at `trip.rs:55-63` and `trip.rs:325-332`; Phoenix's derivation at `vendor/rise-public/rust/accounts/src/pda.rs:5-15`. Index 0 is the header, whose address comes from the global configuration (`trip.rs:312-314`; `vendor/rise-public/rust/accounts/src/global_config.rs:191-198`) |

The delegate is an address of Breaker's program, so only Breaker can sign for it, and in the default build only `trip` does, with the stored rule's seeds (`trip.rs:427-436`). A delegate derived under another program ID would belong to that program (SPEC.md section 11d).

### The rule account

152 bytes, owned by Breaker, fixed little-endian layout (`rule.rs:27`, `rule.rs:69-83`, `rule.rs:116-137`):

| Offset | Field | Type |
|---|---|---|
| 0 | Discriminator: first 8 bytes of SHA-256 of `account:BreakerRule` (`rule.rs:20-26`) | 8 bytes |
| 8 | `trader_account` | 32 bytes |
| 40 | `authority` | 32 bytes |
| 72 | `rent_recipient` | 32 bytes |
| 104 | `nonce` | u64 |
| 112 | `asset_id` | u32 |
| 116 | `side` (0 long, 1 short) | u8 |
| 117 | `status` (1 armed, 2 tripped; `rule.rs:29-30`) | u8 |
| 118 | `bump` (rule) | u8 |
| 119 | `delegate_bump` | u8 |
| 120 | `threshold_bps` | u32 |
| 124 | `max_slippage_bps` | u16 |
| 128 | `max_base_lots` | u64 |
| 136 | `min_base_lots` | u64 |
| 144 | `expires_at` | i64 |

A decode fails with 7005 if the size, the discriminator or the side byte is wrong (`rule.rs:92-97`).

## 4. Order of the checks

Each instruction stops at the first failed check. The error code is in brackets; section 5 lists them all.

### `arm` (`arm.rs:51-152`)

1. Exactly 7 accounts (7000; `arm.rs:52-59`).
2. Account 0 signed (`MissingRequiredSignature`; `arm.rs:61-63`).
3. Account 6 is the system program (7001; `arm.rs:64-66`).
4. The trader account is owned by Phoenix, is a Phoenix trader account whose authority is the signer, is subaccount 0 and sits at Phoenix's trader address (7006, 7007; `checks.rs:45-69`).
5. Parameters, on the on-chain clock (`arm.rs:70`):
   - the asset id is on the allowlist 0, 1, 2 (SOL, BTC, ETH on mainnet; `rule.rs:14-18`) (7021; `arm.rs:71-73`);
   - `threshold_bps` is above 10,000, that is above 1.00× (7022; `arm.rs:74-76`);
   - `0 < min_base_lots ≤ max_base_lots` (7023; `arm.rs:77-79`);
   - `expires_at` is in the future (7025; `arm.rs:80-82`).
6. Global configuration and perp asset map (7002; `arm.rs:83-84`). The market's maximum leverage (tier 0) and maintenance factor are read from the perp asset map (7002, 7029; `arm.rs:85`, `checks.rs:107-129`).
7. The slippage cap: `(max_slippage_bps × 100 + 350) × 10,000 × L < m × 1,000,000`, with L the maximum leverage, m the maintenance factor in basis points, at most 5,000, and 350 the taker fee of 0.035 % in millionths (`checks.rs:15-16`) (7024; `arm.rs:86-92`, `checks.rs:131-144`). `docs/HOW-IT-WORKS.md` section 5 derives it.
8. The delegate address from trader account and nonce (`arm.rs:95-99`), then the permission (`arm.rs:100`, `arm.rs:157-190`):
   - owned by Phoenix and a Phoenix permission account (7009; `arm.rs:163-168`);
   - its authority is the signer and its user is the delegate (7009; `arm.rs:169-171`);
   - it sits at Phoenix's permission address (7009; `arm.rs:172-179`);
   - its bits are exactly `1 << 13`, Phoenix's position-authority permission (7026; `arm.rs:180-182`, `arm.rs:33`; `vendor/rise-public/ts/src/core/permissionInstructions.ts:77`);
   - its expiry equals the rule's (7027; `arm.rs:183-185`);
   - it has exactly one action left (7028; `arm.rs:186-188`).
9. The rule account (`arm.rs:103-120`):
   - its address is the canonical rule address (7004);
   - if Breaker owns it, it must decode (7005), and a rule that is armed and not expired is never overwritten (7020);
   - if the system program owns it and it holds no data, `arm` creates it: it tops up the rent, allocates 152 bytes and assigns it to Breaker (`arm.rs:192-234`);
   - any other owner fails (7004).
10. The rule is written with status armed (`arm.rs:122-139`) and logged (`arm.rs:140-150`).

`arm` does not compare the trigger with the account's current buffer. A rule can be armed while the account is already below the trigger; the next `trip` can then execute it (SPEC.md section 11).

### `disarm` (`disarm.rs:20-53`)

1. Exactly 4 accounts (7000; `disarm.rs:21-23`).
2. Account 0 signed (`MissingRequiredSignature`; `disarm.rs:24-26`).
3. The rule loads (7004, 7005; `disarm.rs:27`).
4. The signer is the stored authority (7011; `disarm.rs:28-30`).
5. The trader account is the stored one (7006; `disarm.rs:31-33`) and still belongs to the signer (7006, 7007; `disarm.rs:34`).
6. The rent recipient is the stored one (7012; `disarm.rs:35-37`) and not the rule account (7003; `disarm.rs:38-40`).
7. All lamports go to the rent recipient (7050 on overflow; `disarm.rs:42-48`), and the account is closed (`disarm.rs:49-51`).

`disarm` works on an armed, tripped or expired rule alike.

### `trip` (`trip.rs:81-149`)

Steps 1 to 3 run before any cross-program call (`validate`, `trip.rs:151-246`):

1. At least 13 accounts (7000; `trip.rs:154-156`). The rule account is writable (7004; `trip.rs:158-160`) and loads (7004, 7005; `trip.rs:161`). It is armed (7040; `trip.rs:164-166`) and not expired on the on-chain clock (7041; `trip.rs:167-169`).
2. Accounts 1 and 2 are the Phoenix and Hawkeye program IDs (7001; `trip.rs:171-177`).
3. The accounts against the rule and each other (`trip.rs:179-228`):
   - trader account (7006, 7002); log authority (7002); global configuration (7002);
   - delegate (7008); permission (7002, 7009);
   - perp asset map (7002); orderbook and spline collection (7002, 7010);
   - the two arena groups (7000, 7002);
   - no account left over (7000; `trip.rs:216-219`) and no account in two roles (7003; `trip.rs:221-228`).

Then (`trip.rs:84-148`):

4. Hawkeye `ViewMargin`. The return data must come from Hawkeye and decode (7045; `trip.rs:459-500`). `trip` goes on only if `effective_collateral × 10,000 < threshold_bps × maintenance_margin` (7042; `trip.rs:84-99`).
5. Hawkeye `ViewMarginForAsset` for the rule's asset, with the same checks, and the returned asset id must be the rule's (7045; `trip.rs:502-525`). The position is on the rule's side (7043) and at least the minimum fill (7044) (`trip.rs:101-114`).
6. The price limit from Hawkeye's mark price: a long sells no lower than mark × (1 − slippage), rounded up; a short buys no higher than mark × (1 + slippage), rounded down (7050 on overflow or a zero limit; `trip.rs:116-117`, `trip.rs:336-357`).
7. One `PlaceMarketOrderDelegated` to Phoenix, signed by the delegate (`trip.rs:119-129`, `trip.rs:398-457`):
   - the side opposite to the position (`trip.rs:406-409`);
   - `num_base_lots` = the smaller of the signed maximum and the current size (`trip.rs:120`);
   - `min_base_lots_to_fill` = the signed minimum (`trip.rs:442`);
   - `price_in_ticks` = the limit from step 6 (`trip.rs:439`);
   - `order_flags` = `ReduceOnly` (`trip.rs:451`);
   - `self_trade_behavior` = `CancelProvide` (`trip.rs:447`);
   - `last_valid_slot` = current slot + 2 (`trip.rs:49-50`, `trip.rs:121-124`).

   A Phoenix error here fails the transaction with Phoenix's own code (for example G3, G5c, G6).
8. Fresh Hawkeye reads after the order (7045; `trip.rs:131-133`). The position kept its direction or is flat (7048), and shrank by at least the signed minimum (7046) and at most the signed maximum (7047) (`trip.rs:366-377`).
9. The buffer improved: `EC_after × MM_before > EC_before × MM_after`, or `MM_after = 0` and `EC_after > 0` (7049, 7050; `trip.rs:378-391`).
10. The rule is still armed (7040; `trip.rs:137-140`), and its status becomes tripped (`trip.rs:141`). The program logs one line before the order and one after (`trip.rs:125-128`, `trip.rs:142-147`).

## 5. Error codes

Breaker's own refusals return `ProgramError::Custom(code)` and log `breaker: error <code>: <what>` (`errors.rs:48-52`). The codes are defined at `errors.rs:8-46`. The table lists every place that raises each one in the default build.

| Code | Name | Raised when | Where |
|---|---|---|---|
| 7000 | `ACCOUNT_COUNT` | Wrong number of accounts; a missing arena header; fewer arenas than the header says; accounts left over | `arm.rs:53`, `:58`; `disarm.rs:22`; `trip.rs:155`, `:218`, `:311`, `:323` |
| 7001 | `PROGRAM_ID` | The system, Phoenix or Hawkeye program account is not the constant | `arm.rs:65`; `trip.rs:173`, `:176` |
| 7002 | `PHOENIX_ACCOUNT` | A Phoenix account has the wrong owner, address or data: global configuration, perp asset map, log authority, arena header or arena, or the owner of the trader account, permission, orderbook or spline in `trip` | `checks.rs:26`, `:75`, `:80`, `:89`, `:116`, `:118`; `trip.rs:187`, `:313`, `:319`, `:329` |
| 7003 | `DUPLICATE_ACCOUNT` | An account appears in two roles in `trip`; the rent recipient is the rule account in `disarm` | `trip.rs:225`; `disarm.rs:39` |
| 7004 | `RULE_ADDRESS` | The rule account is not at its address, not owned by Breaker, not writable in `trip`, or has an unexpected owner in `arm` | `arm.rs:106`, `:119`; `rule.rs:144`, `:154`, `:156`; `trip.rs:159` |
| 7005 | `RULE_DATA` | The rule account has the wrong size, discriminator or side byte | `rule.rs:94`, `:97`, `:118` |
| 7006 | `TRADER_ACCOUNT` | The trader account is not owned by Phoenix, not a trader account, not the signer's, not at its address, or not the rule's | `checks.rs:47`, `:52`, `:54`, `:66`; `disarm.rs:32`; `trip.rs:182` |
| 7007 | `NOT_CROSS_MARGIN` | The trader account is not subaccount 0 | `checks.rs:59` |
| 7008 | `DELEGATE` | The delegate is not the rule's, or its seeds are invalid | `trip.rs:193`; `rule.rs:172` |
| 7009 | `PERMISSION_ADDRESS` | The permission is not Phoenix's, not for this wallet and delegate, or not at its address | `arm.rs:164`, `:168`, `:170`, `:176`, `:178`; `trip.rs:258`, `:265`, `:267` |
| 7010 | `MARKET_ACCOUNT` | The orderbook is not a Phoenix orderbook or not the rule's market; the spline collection is not one or not the orderbook's | `trip.rs:282`, `:284`, `:290`, `:292` |
| 7011 | `WRONG_AUTHORITY` | `disarm` signed by someone other than the rule's authority | `disarm.rs:29` |
| 7012 | `WRONG_RENT_RECIPIENT` | `disarm` names another rent recipient than the stored one | `disarm.rs:36` |
| 7020 | `RULE_STILL_ARMED` | `arm` over a rule that is armed and not expired | `arm.rs:114` |
| 7021 | `ASSET_NOT_ALLOWED` | The market is not on the allowlist | `arm.rs:72` |
| 7022 | `THRESHOLD` | The trigger is not above 1.00× | `arm.rs:75` |
| 7023 | `LOT_RANGE` | Not `0 < min_base_lots ≤ max_base_lots` | `arm.rs:78` |
| 7024 | `SLIPPAGE_CAP` | The price limit is at or above the cap of step 7 | `arm.rs:91` |
| 7025 | `EXPIRY` | The expiry is not in the future | `arm.rs:81` |
| 7026 | `PERMISSION_BITS` | The permission's bits are not exactly position authority | `arm.rs:181` |
| 7027 | `PERMISSION_EXPIRY` | The permission's expiry differs from the rule's | `arm.rs:184` |
| 7028 | `PERMISSION_ACTIONS` | The permission does not have exactly one action left | `arm.rs:187` |
| 7029 | `MARKET_NOT_FOUND` | The market is not in the perp asset map or has no leverage tier | `checks.rs:123`, `:128` |
| 7040 | `NOT_ARMED` | The rule is not armed, or its status changed during `trip` | `trip.rs:165`, `:139` |
| 7041 | `EXPIRED` | The rule has expired | `trip.rs:168` |
| 7042 | `ABOVE_THRESHOLD` | The account is not below the trigger | `trip.rs:98` |
| 7043 | `NO_POSITION_ON_SIDE` | No position on the rule's side | `trip.rs:109` |
| 7044 | `POSITION_BELOW_MIN` | The position is smaller than the minimum fill | `trip.rs:113` |
| 7045 | `HAWKEYE_RETURN` | No return data, return data not from Hawkeye, undecodable, or not the expected kind or asset | `trip.rs:485`, `:487`, `:490`, `:498`, `:523` |
| 7046 | `SHRANK_TOO_LITTLE` | The position shrank by less than the minimum | `trip.rs:373` |
| 7047 | `SHRANK_TOO_MUCH` | The position shrank by more than the maximum | `trip.rs:376` |
| 7048 | `DIRECTION_CHANGED` | The position changed direction | `trip.rs:369` |
| 7049 | `BUFFER_NOT_IMPROVED` | The buffer did not improve | `trip.rs:390` |
| 7050 | `MATH` | An overflow in the threshold, slot, price limit or buffer comparison; a zero price limit; the rent transfer in `disarm` | `trip.rs:92`, `:124`, `:341`, `:347`, `:350`, `:354`, `:356`, `:385`, `:386`; `disarm.rs:47` |

Other errors of the default build:

| Error | When | Where |
|---|---|---|
| `IncorrectProgramId` | The program runs under another address | `lib.rs:125-127` |
| `InvalidInstructionData` | Fewer than 8 bytes, an unknown discriminator, `arm` data that does not decode, any data on `disarm` or `trip` | `lib.rs:128-158` |
| `MissingRequiredSignature` | `arm` or `disarm` without the wallet's signature | `arm.rs:62`, `disarm.rs:25` |

Errors from Phoenix or Hawkeye during `trip` keep their own codes; `docs/gate/GATE-RESULT.md:47-62` shows the ones the gate test met.

## 6. The rules the code follows

The repository's agent rules (`CLAUDE.md`, "Program rules") list these as the program's security properties. Here they are as the code implements them, with the places where the code is narrower than the short rule.

- **`trip` takes accounts only.** Any instruction data after the discriminator is refused (`lib.rs:154-160`). Quantity, price, side and market come from the stored rule and from Hawkeye's reads (`trip.rs:117-120`, `trip.rs:406-409`).
- **Reduce-only is a constant.** The only order the default build places is in `place_order`, with `order_flags: OrderFlags::ReduceOnly` written into the call (`trip.rs:398-457`, line 451). The other two places that build orders, `close_position.rs` and `trip_probe.rs`, compile only with a test-only feature (`lib.rs:3-4`, `lib.rs:15-16`).
- **Program IDs before any call.** In `trip`, the Phoenix and Hawkeye program accounts are compared with constants in `validate`, before the first cross-program call (`trip.rs:171-177`). In `arm`, the only cross-program calls go to the system program, whose address is checked first (`arm.rs:64-66`).
- **Rule and delegate addresses.** The rule is `["rule", trader_account]` and the delegate `["delegate", trader_account, nonce]`. `arm` derives both with the canonical bump and stores the bumps; every later use re-derives the address from the stored seeds and bump, and checks the rule's owner (`arm.rs:95-107`, `rule.rs:142-173`).
- **Accounts are untrusted.** `trip` checks every account against a constant, the rule, the global configuration or another account, and refuses any account that appears in two roles or is left over (`trip.rs:151-246`). `disarm` checks each account against the stored rule, and that the rent recipient is not the rule account (`disarm.rs:27-40`). `arm` checks each account by address, owner and content (section 4); it has no general check for an account used twice.
- **Allowlist.** `arm` refuses a market that is not on the list SOL, BTC, ETH (`arm.rs:71-73`, `rule.rs:18`). `trip` uses the asset id stored by `arm` and checks the orderbook against it (`trip.rs:277-286`); it does not check the list again.
- **The permission.** `arm` requires the permission to be Phoenix's account for this wallet and this delegate, with exactly the position-authority bit, the rule's expiry and one action (`arm.rs:157-190`). `trip` checks only that the permission is at Phoenix's address for the rule's authority and delegate (`trip.rs:249-270`). Bits, expiry and the action count at the time of the order are Phoenix's to enforce: a used action, an expired permission and a revoked one are refused by Phoenix (G5c, G6, G7). The permission covers every subaccount of the wallet (G9b); Breaker narrows it to one account, market, direction and quantity in its own code.
- **Return data.** Each Hawkeye call is followed at once by reading the return data. It must come from Hawkeye's program ID and pass rise-public's decoder, which checks the magic and the length (`trip.rs:477-500`, `trip.rs:519-524`; `vendor/rise-public/rust/ix/src/cpi.rs:308-317`, `vendor/rise-public/rust/ix/src/hawkeye.rs:197-253`). The Phoenix order's return data is not used.
- **Signers.** `arm` and `disarm` require the wallet's signature (`arm.rs:61-63`, `disarm.rs:24-26`) and check that the trader account belongs to that wallet (`checks.rs:45-69`). `disarm` also requires the signer to be the rule's stored authority (`disarm.rs:28-30`).
- **Arithmetic.** Ratios are compared by cross-multiplying in `i128`, not by dividing, with `checked_mul` (threshold `trip.rs:86-92`, buffer `trip.rs:378-388`). The price limit first requires a slippage below 100 % and then multiplies with `checked_mul` (`trip.rs:338-356`); the slot and the rent transfer use `checked_add` (`trip.rs:121-124`, `disarm.rs:45-47`). Operations that are not `checked_*` include these three, each bounded by the types of its inputs: the shrink `before.abs() - after.abs()` subtracts two values of type `i64` in `i128` (`trip.rs:366-371`; `vendor/rise-public/rust/ix/src/hawkeye.rs:80`); the slippage cap multiplies a `u16` and a `u64` in `u128`, at most about 2^101 (`checks.rs:140-144`); the arena offsets add counts bounded by the length of the account list (`trip.rs:202-216`). `Cargo.toml` sets no `overflow-checks`.
- **The order's result.** `trip` succeeds only if the position shrank by at least the minimum and at most the maximum, kept its direction or is flat, and the buffer improved (`trip.rs:359-393`).
- **A failed `trip` writes nothing.** The rule's status is written only in step 10, after every check (`trip.rs:136-141`). Any failure fails the whole transaction, and the order, if it was already placed, is rolled back with it; the permission keeps its one action (G5a).

## 7. Features and the deployed build

| Feature | Compiles | Purpose |
|---|---|---|
| (default) | `arm`, `disarm`, `trip` | The only build that is deployed |
| `gate-probe` | `trip_probe` (`lib.rs:15-16`, `lib.rs:84-85`, `lib.rs:99-102`, `lib.rs:203-210`) and `cpi.rs` (`lib.rs:7-8`) | The gate test's instrument. The caller chooses quantity and price, and the target account is not checked (`trip_probe.rs:1-8`; SPEC.md section 11c) |
| `upstream-example` | `ClosePositionAndWithdraw`, `ClosePositionAndWithdrawWithBuilders`, `WithdrawAllCollateral` (`lib.rs:3-6`, `lib.rs:13-14`, `lib.rs:17-18`, `lib.rs:75-80`, `lib.rs:103-114`, `lib.rs:162-202`) and `cpi.rs` (`lib.rs:7-8`) | The instructions of rise-public's `close-position-and-withdraw` example, from which the program was forked, kept so that the inherited test still runs (`Cargo.toml:16-18`). One of them withdraws collateral |
| `test-only` | both of the above (`Cargo.toml:19-20`) | The build for the full test run, in `target/test-only` |

`Cargo.toml:12-20` defines the features; `Cargo.toml:22-30` lets the gate test and the inherited test compile only with them. Without the features, the dispatcher does not know the four test-only instructions, and they fail as unknown instructions.

`programs/breaker/tests/probe_absent.rs` checks the default build:

- `default_build_rejects_trip_probe_instruction`: `trip_probe` is refused as an unknown instruction (`probe_absent.rs:12-43`);
- `default_build_contains_no_probe_code`: the built file contains neither `breaker-probe` nor `trip_probe` (`probe_absent.rs:45-55`);
- `default_build_rejects_upstream_example_instructions`: the three inherited instructions are refused as unknown instructions (`probe_absent.rs:87-96`).

The program on mainnet is the default build of `ba378ea`; how to check that is in `docs/VERIFY.md`.

## 8. Open questions and edges

What the code does not settle, or settles only at `arm`. The review of the program (`docs/notes/REVIEW-programm.md`, in German) lists each of these; the line is given per point.

- **The mark within one slot (untested).** Whether a third party can move Hawkeye's mark price, or the funding, within one slot is untested (`REVIEW-programm.md:123`). By its fields in rise-public, Phoenix's stored mark has spot and perp prices in up to five oracle slots and a part from the order book, each with a weight (`vendor/rise-public/rust/accounts/src/perp_asset_map/price.rs:47-96`). We did not find the formula that combines them in rise-public. The price limit is a percentage of `mark_price_ticks` as Hawkeye's `ViewMarginForAsset` returns it (`trip.rs:102`, `trip.rs:117`; `vendor/rise-public/rust/ix/src/hawkeye.rs:82`).
- **Position authority (open).** `arm` checks that the trader account's `authority` is the wallet (`checks.rs:53-55`). A Phoenix trader account also has a `position_authority` (`vendor/rise-public/rust/accounts/src/trader/mod.rs:123`). Whether Phoenix checks the delegate's permission against `authority` or against `position_authority` is not established. The gate test ran only with `position_authority` equal to the wallet (`docs/gate/GATE-RESULT.md:78`; asserted at `programs/breaker/tests/gate.rs:555-562`). On an account whose position authority is delegated elsewhere, a rule can be armed that may never execute. (`REVIEW-programm.md:50`)
- **Taker fee (not signed, not checked).** The cap on the price limit assumes a taker fee of 0.035 % (`checks.rs:15-16`). The fee is not part of the signed rule, and the program neither reads nor checks the fee the account pays. For an account that pays more, a fill close to the cap can lower the dollar buffer; step 9 compares the ratio with the values read after the order and holds regardless (SPEC.md section 9). (`REVIEW-programm.md:107`, `:122`)
- **About 55 arena accounts at most.** `trip` hands the arena accounts to Phoenix in one call whose account list holds at most 64 entries (`trip.rs:52-53`, `trip.rs:423-426`); the order takes 9 other accounts (`vendor/rise-public/rust/ix/src/cpi.rs:1117-1135`). With more than about 55 arenas in the two groups together, `trip` fails. On mainnet each group had one arena on 5 December 2026 (`docs/MAINNET-FACTS.md:7-10`). (`REVIEW-programm.md:115`)
- **Slippage cap checked only at `arm`.** `arm` checks the price limit against the market's maximum leverage and maintenance factor at that moment (`arm.rs:85-92`); `trip` uses the stored value without checking it again (`trip.rs:117`). If Phoenix later raises a market's leverage, a stored limit can lie above the cap that would then apply. Step 9 still applies. (`REVIEW-programm.md:113`)
- **`disarm` needs a live trader account.** `disarm` checks that the trader account is owned by Phoenix, is a Phoenix trader account and belongs to the signer (`disarm.rs:34`, `checks.rs:45-69`). If Phoenix closes the trader account, the rule account can no longer be closed and its rent stays there. An armed rule still expires (`trip.rs:167-169`). (`REVIEW-programm.md:27`, S5)
- **Negative effective collateral.** Step 9 requires `EC_after × MM_before > EC_before × MM_after` (`trip.rs:378-388`). With negative effective collateral, a sale that lowers maintenance margin makes the right side larger (less negative), so the check fails unless the sale also raises effective collateral enough. Such an account is already below its maintenance margin. (`REVIEW-programm.md:112`)

## 9. Logs

| Log line | Where |
|---|---|
| `breaker: armed asset_id=… side=… threshold_bps=… max_base_lots=… min_base_lots=… max_slippage_bps=… expires_at=… nonce=…` | `arm.rs:140-150` |
| `breaker: disarmed` | `disarm.rs:51` |
| `breaker: trip before ec=… mm=… base_lots=… mark_ticks=… order_lots=… min_fill=… limit_ticks=…` | `trip.rs:125-128` |
| `breaker: tripped after ec=… mm=… base_lots=…` | `trip.rs:142-147` |
| `breaker: not below threshold ec=… mm=… threshold_bps=…` (before error 7042) | `trip.rs:94-97` |
| `breaker: error <code>: <what>` | `errors.rs:48-52` |
