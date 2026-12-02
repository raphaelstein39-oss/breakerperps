# Breaker v1 specification

Status: draft 6, 2 December 2026, after the gate test (`GATE-RESULT.md`), the first program review and its follow-up (`REVIEW-programm.md`). This file is the single source of truth. Change it first, then the code.

## 1. Problem and user

A trader holds two or more perp positions in one cross-margin account on Phoenix. Price stops watch one position each. Phoenix liquidates the account as a whole. On a day when several positions fall moderately, no stop fires and the account still becomes liquidatable.

Breaker lets the trader sign one account-level rule: when the account's collateral value falls below a multiple of its maintenance margin, reduce one chosen position once, by at most a signed quantity, at a bounded price.

## 2. Scope of v1

- One active rule per trader account.
- One trip per rule. After a successful trip the rule is used up. The trader arms again if they want more protection.
- One market and one direction per rule.
- The program can only reduce. It cannot withdraw, open or increase positions. One side effect: if the trader's own resting order in the rule's market stands in the way of the reducing order, Phoenix cancels that order.
- The position that gets reduced must be in a market on a short allowlist of crypto asset IDs: SOL (0), BTC (1), ETH (2), confirmed against the perp asset map on mainnet (`docs/MAINNET-FACTS.md`). The program enforces the allowlist. The account may also hold equity positions, and their losses count toward the trigger.
- A rule applies to whatever position is open in its market and direction when it trips, until it expires. That includes a position the trader closed and reopened after arming. The UI says so.

## 3. Components

| Component | Tech | Job |
|---|---|---|
| Web app | Vite, React, TypeScript, `@ellipsis-labs/rise`, `@solana/kit` | Read-only stress test, rule setup, signing, monitoring |
| Program | Rust, Pinocchio, fork of `programs/close-position-and-withdraw` in rise-public | `arm`, `disarm`, `trip` |
| Keeper | Bun, TypeScript | Watch armed accounts, call `trip`, report confirmed outcomes |

No backend holds user funds or keys. The keeper key holds only SOL for fees.

## 4. Rule account

PDA, seeds `["rule", trader_account]`. The PDA makes a second active rule for the same trader account impossible. Field names are a draft.

| Field | Meaning |
|---|---|
| `trader_account` | Phoenix trader account being protected |
| `authority` | Trader wallet that armed the rule. Only this wallet can disarm |
| `rent_recipient` | Receives the rent when the rule account is closed. Set at arm time |
| `nonce` | Chosen by the client at arm time. Part of the delegate seeds, so each arming gets a fresh delegate |
| `asset_id` | Market of the position to reduce. Must be on the allowlist |
| `side` | Direction of the position to reduce: long or short |
| `threshold_bps` | Trip when effective collateral < threshold × maintenance margin. 22000 means 2.2× |
| `max_base_lots` | Signed maximum quantity to reduce |
| `min_base_lots` | Minimum fill. Below this the whole transaction fails |
| `max_slippage_bps` | Price limit relative to mark at trip time. 150 means 1.5% |
| `expires_at` | Unix timestamp. Same as the Phoenix permission expiry |
| `status` | armed or tripped |
| `bump`, `delegate_bump` | Canonical bumps, stored at arm time |

## 5. Instructions

### arm

Signed by the trader wallet.

- The trader account and the concrete cross-margin subaccount belong to the signer.
- Rule PDA has the expected seeds and canonical bump. An armed rule is never overwritten. A tripped or expired rule may be replaced.
- `asset_id` is on the allowlist. `threshold_bps` > 10000. `0 < min_base_lots ≤ max_base_lots`. `max_slippage_bps` within the cap in section 9. `expires_at` in the future.
- The permission account passed in is the PDA `["permission", authority, delegate]` owned by Phoenix, and it carries exactly: the position-authority bit, the same expiry as the rule, and one remaining action.
- Arming while the account is already below the threshold is allowed. The rule can then trip at once. The UI warns before signing.

The web app puts Phoenix `CreatePermission` and `SetPermission` for the delegate in front of `arm` in the same transaction.

### disarm

Signed by the stored `authority` only. Closes the rule account and sends the rent to `rent_recipient`.

Revoking the Phoenix permission is a separate state from disarming. The web app sends both in one transaction when it can. If the revoke is missing, the UI shows "rule disarmed, permission still granted" and offers the revoke on its own. Revoking is `SetPermission` with permission bits 0; after that Phoenix rejects the delegate (gate test G7).

### trip

Permissionless. Takes accounts only, no caller-supplied parameters. Every account passed by the caller is treated as untrusted input.

Before the order:

1. Rule is armed and not expired, using the on-chain clock.
2. Phoenix and Hawkeye program IDs equal the expected constants.
3. Accounts are checked against each other: trader account equals the rule's, permission account is the derived PDA for this rule's delegate, orderbook and spline collection belong to `asset_id`, the perp asset map is Phoenix's. No account appears in two roles.
4. Read margin through Hawkeye `ViewMargin`. The SDK helper checks that the return data comes from Hawkeye and has the right magic (`rust/ix/src/cpi.rs` line 3239). Abort unless `effective_collateral * 10000 < threshold_bps * maintenance_margin`.
5. Read the position through Hawkeye `ViewMarginForAsset`, with the same return-data checks done by hand, immediately after the call. Sign of `base_lots` must match `side`, and the absolute size must be at least `min_base_lots`. Otherwise abort without an order.
6. Price limit from `mark_price_ticks` and `side`: a long sells no lower than mark × (1 − slippage), a short buys no higher than mark × (1 + slippage). Rounding to ticks always goes toward the tighter side.

The order:

7. CPI `PlaceMarketOrderDelegated` (`rust/ix/src/cpi.rs` line 1082): opposite side, `num_base_lots = min(max_base_lots, current size)`, `min_base_lots_to_fill = min_base_lots`, `price_in_ticks` = limit, `order_flags = ReduceOnly`, short `last_valid_slot`, `self_trade_behavior = CancelProvide`. With `CancelProvide` Phoenix cancels the trader's own resting order if the reducing order would trade against it, and the trip goes on. With `Abort` the trip would fail for as long as that order rests (owner decision, 2 December; tested against the mainnet programs: the own order is cancelled and the fill comes from other makers). Signed with `invoke_signed` by the delegate PDA, passing the permission account. Phoenix clamps a reduce-only order to the position size and never flips the position (gate test G4).

After the order, from fresh Hawkeye reads:

8. Absolute position size fell by at least `min_base_lots` and by at most `max_base_lots`. The position kept its direction or is flat.
9. The buffer improved: `EC_after * MM_before > EC_before * MM_after` in a wider integer type, or `MM_after == 0` with `EC_after > 0`.
10. Only now set `status = tripped`.

If any step fails, the whole transaction fails. A failed trip changes nothing: not the rule, not the position, not the permission's remaining action (gate test G5a).

What Phoenix does and does not check for us, from the gate test:

- It accepts a reducing order even from an account that is already below maintenance margin (G8). Tripping late still works.
- It rejects a very bad fill only when the account is thinly collateralized (G10). On a well-collateralized account a fill 15% under mark went through. The rule's price limit is the only protection against a bad fill.
- The permission reaches every subaccount of the wallet (G9). The account check in step 3 is the only thing that keeps `trip` on the rule's account. It needs its own negative test.

## 6. Delegation

Primary path: Phoenix permission account.

- Delegate PDA seeds: `["delegate", trader_account, nonce]`. A new arming uses a new nonce, so an old permission belongs to an address no rule points to.
- The trader wallet signs `CreatePermission` and `SetPermission` for the delegate with `POSITION_AUTHORITY_PERMISSION` (1 << 13), `expiresAtTimestamp` and `allowedSignerActions = 1`.
- Permission PDA seeds: `["permission", permission_authority, delegated_key]`.
- Precedent in rise-public: the `trader-onboarder` program holds a single-use permission on a program address. After one use the remaining count is 0 and the permission bits are cleared (`programs/trader-onboarder/tests/trader_onboarder.rs` lines 323 to 372). That test covers onboarding, not orders.

What the trader must be told before signing:

- The permission cannot withdraw.
- The permission covers all subaccounts of the wallet.
- The permission is general trading authority. Market, direction, quantity and reduce-only are enforced only by the Breaker program's code.
- The program's upgrade authority can change that code. The address is shown in the UI.
- If one of the trader's own orders in that market stands in the way of the sale, it is cancelled.

Gate result, 2 December: this path works for orders. The single action survives a rolled-back attempt, is used up by one fill, and a second call is rejected (G5). Expiry is enforced (G6). The `DelegateTrader` path was not needed and is dropped.

## 7. Keeper

- Finds armed accounts by reading rule accounts from chain.
- Reads the margin from chain through the SDK's Hawkeye simulation over RPC (`viewMargin`, `ts/src/rpc.ts`), the same source `trip` uses. The simplest loop simulates `trip` itself and sends it when the simulation succeeds. The Phoenix API is only needed for exchange metadata. RPC: Helius.
- Calls `trip` when the threshold is crossed. Simulates first.
- Builds the transaction the normal way: compute budget instruction, real signatures. The same code path is used in tests and on mainnet. The gate probe used about 164,000 compute units, 15 accounts and 666 bytes, so no address lookup table is needed there. The real `trip` used 176,865 compute units with two open positions and 193,094 with three, so about 16,000 per further position (16 accounts, 646 bytes in both cases). With two positions and one own resting order that gets cancelled it used about 203,500. These are fixture numbers. The keeper simulates `trip` and sets the compute unit limit to the simulated use plus 20%, at least 300,000 and at most 1,400,000. A fixed limit is not safe for accounts with many positions.
- Reports only confirmed outcomes: tripped, trip failed. Shows "last observed" and "last confirmed execution" as separate values.
- Telegram is optional and the first thing to cut. If built, it stores only wallet address to chat ID.

## 8. Web app

Screens. Visual reference: `design/Breaker-Vorschau-v2.html` (warm light workspace, dark risk chart, orange scenario point). Desktop first; the same layout collapses to one column on phones. Where the reference and this file differ, this file wins.

1. **Stress test** (no wallet): enter an address, see account load and margin, apply one of three fixed scenarios with a scale slider, see each position's stop and whether it was reached. The demo link opens in a four-step walkthrough of the reference scenario: both markets fall a little, no stop fires, the account reaches the liquidation level, the same day with the rule. Each step is a fixed slider position with one sentence of text. After the last step the slider is free. The chart can draw the buffer with the rule as a second line, starting at the trip point.
2. **Set up breaker**: threshold, position, maximum quantity, minimum fill, price limit, expiry. One screen states in plain words: which account, which market, which direction, how much at most, at what price limit, until when. Below it, separately: what Phoenix's permission allows, and what Breaker's code narrows it to. It also shows the worst accepted outcome: the buffer after a fill of exactly the minimum quantity at exactly the price limit. Only crypto positions can be chosen as the leg to reduce. The form refuses a price limit at or above the cap in section 9. The default price limit is 1.5%, or the market's cap rounded down to 0.1% where that is lower (BTC on mainnet: 1.2%).
3. **Monitor**: state (armed, tripped), before and after values (effective collateral, maintenance margin, ratio, dollar buffer, position in lots, signed minimum and maximum, actual fill), activity log with transaction links, keeper status, revoke. The Phoenix permission is shown as its own state: granted (1 order), used up, revoked or expired. After a successful trip it is used up.

A stop is shown as "waiting" only if it exists in the account data. Anything simulated is labelled as simulated. UI copy is English.

## 9. Margin math

From Phoenix docs, verified against a real account.

- Effective collateral (EC) = collateral + discounted positive uPnL + negative uPnL + unsettled funding.
- Initial margin (IM) = notional / max leverage, summed over positions.
- Maintenance margin (MM) = 50% of IM. Cancel margin = 70 to 75% of IM.
- Risk score ≈ MM / EC × 1000. Tiers: safe, atRisk (EC < IM), cancellable, liquidatable (EC < MM), backstopLiquidatable, highRisk.
- Buffer ratio used by Breaker = EC / MM. 2.0× equals the initial margin line. Dollar buffer = EC − MM.

Cap on the price limit. Selling notional N at slippage s with taker fee f lowers EC by N × (s + f) and lowers MM by N / (2 × max leverage). The dollar buffer only grows if s + f < 1 / (2 × max leverage). With f = 0.035%:

| Max leverage | Maintenance rate | Exact bound | Highest accepted `max_slippage_bps` |
|---|---|---|---|
| 20× | 2.50% | 2.465% | 246 |
| 25× | 2.00% | 1.965% | 196 |
| 40× | 1.25% | 1.215% | 121 |

`arm` checks the formula in integers: `(max_slippage_bps × 100 + 350) × 2 × L < 1,000,000`. The formula decides, not a rounded table. With that cap, ratio and dollar buffer both improve on every accepted fill.

L is the market's highest max leverage, read on chain from leverage tier 0 of the perp asset map. Tiers are non-increasing (`rust/math/src/leverage_tiers.rs` lines 55 to 58), so tier 0 gives the tightest cap.

The formula assumes maintenance margin is 50% of initial margin. Phoenix stores that factor per market on chain (`risk_factors[0]`, `rust/accounts/src/perp_asset_map/metadata.rs` line 70). `arm` uses the smaller of 50% and the stored factor, so the cap is never looser than this section says. Mainnet stores 5000 for SOL, BTC and ETH, read from chain at slot 476715967 on 2 December (`docs/MAINNET-FACTS.md`). With mainnet's highest leverage (SOL 25×, BTC 40×, ETH 25×) the highest accepted `max_slippage_bps` is 196 for SOL and ETH and 121 for BTC. The test fixture stores 6700 for BTC and 5000 for ETH and SOL.

## 10. Reference scenario

Demo account: 350 NVDA long at 150.84 (20× max), 400 SOL long at 72.07 (25× max), 5,900 USDC collateral. At rest: IM 3,793, MM 1,896, buffer 3.11×, score 321.

Scenario "risk-off day": NVDA −5%, SOL −7%. Both positions have stops at −8%. This scenario is simulated.

| | Without Breaker | With rule: below 2.2×, sell up to 175 NVDA |
|---|---|---|
| Trip point | none | NVDA −2.0%, SOL −2.7% (NVDA mark 147.89) |
| Buffer after trip | | 3.4× |
| Liquidatable at | NVDA −4.4%, SOL −6.2% | NVDA −6.3%, SOL −8.9% |
| At the full scenario | EC 1,242, MM 1,790, score 1441 | EC 2,038, MM 1,163, score 571 |

Taker fee used: 0.035%. Price limit at trip: 145.68.

The table reduces the NVDA leg and serves the read-only stress test. Under the v1 allowlist a live rule on this account would reduce the SOL leg instead. Selling all 400 SOL at the same trip point gives a buffer of 3.15× and moves the liquidation point to NVDA −7.3%, SOL −10.3%.

Finding from the numbers: reducing a leg that is not moving only lowers the margin requirement. Selling 118 NVDA while only SOL falls moves the liquidation point from SOL −14.2% to −15.7%. The stress test must show this effect so the trader picks the leg and quantity knowingly.

## 11. Demo

- The live demo uses two crypto perps. Both fall moderately, both single-position stops wait, the account crosses the rule's threshold.
- Live on mainnet the threshold is reached by withdrawing collateral, not by moving prices. Withdrawals are limited by initial margin (2.0×), so the demo threshold must sit above 2.0×.
- In LiteSVM, prices can be moved with the fixture (`move_market_price_usd`), which shows the two-leg scenario end to end.
- Show a refused trip: position unchanged, rule still armed, permission's action still unused.
- Show revoke: after disarm and revoke, trip fails.
- A local run against mainnet programs is called LiteSVM in the video, not mainnet.

## 11c. The gate probe is test-only

`trip_probe` lets the caller choose quantity and price and does not check the target account. It must never be part of a deployed program. The same goes for the three instructions inherited from Phoenix's example, one of which withdraws collateral. All four compile only with the `test-only` cargo feature, which is off by default, and a test checks that the default build rejects them. Only the default build is ever deployed.

## 11d. Program ID

Breaker's program address is `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro`. The owner generated the keypair on 2 December and keeps it outside the repo. The program declares this address, and web app and keeper read it from `packages/core/src/program-id.ts`; a test keeps the two equal. The fork started with the ID of Phoenix's example program (`6oy4nTsJWjAyMX86fxbWVK7UfpWPzzG6AdLouhLNkoen`, rise-public `programs/close-position-and-withdraw/src/lib.rs` line 19), whose key nobody on this project holds; a test fails if that ID comes back. Rule and delegate addresses derive from the program ID: a permission granted to a delegate under a foreign ID would belong to someone else's program.

## 11a. Market sessions

Equity perps follow a calendar (`us_equities_extended` for NVDA): cash session, pre-market, post-market, overnight, and an `INTERNAL` session from Friday 20:00 ET to Sunday 20:00 ET. Phoenix enforces an execution price band and returns `OrderOutsideExecutionPriceBand` for orders outside it. Breaker's relative price limit and Phoenix's execution band are two different limits.

Consequence for v1: the reduced leg must be a crypto market (section 2). Equity positions are read, stress-tested and counted in the trigger. Reducing an equity leg is not offered until the behaviour at session changes is tested.

## 11b. Upgrade authority

Recommendation for the hackathon build: keep the upgrade authority and disclose it. Show program ID, build commit, upgrade authority, permission expiry and a working revoke. Removing the authority would freeze today's bugs, and before the submission only a dedicated demo wallet delegates to this unaudited build. Owner decides before the mainnet deploy.

## 12. Fallback: Breaker Shadow

If no delegated path works: the same rule runs read-only against real accounts. It records when the threshold was crossed, the quantity and price limit it would have used, and whether the recorded order book would have filled it. Requires recorded account, mark and book data, so the recorder starts on day one. Check early that a case can actually be replayed from what the recorder stores.

## 13. Out of scope

Re-arming automatically, target-ratio sizing on chain, several rules per account, reducing equity legs, native stop management, order-book depth check for existing stops, scenario editor, Telegram pre-warnings, builder fees, mobile app, other venues. Never: custody, withdrawals, opening positions.
