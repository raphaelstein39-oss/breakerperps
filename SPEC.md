# Breaker v1 specification

Status: draft 27, 4 December 2026, after the gate test (`GATE-RESULT.md`), the program review (`REVIEW-programm.md`), the first build of the web app, the Moss Light design handoff, the review of the app's transactions and the keeper, ChatGPT's second review at commit `557b596`, the review of the redesigned app and the keeper at `098f01c`, the first look at the owner's own account in the app, the wide desktop layout of 3 December, the comparison in money values of the same day, the answers to `REPORT-H6.md`, `REPORT-H7.md`, `REPORT-H8.md`, `REPORT-H10.md` and `REPORT-H11.md`, the read of the liquidation fee on 3 December and ChatGPT's review of the published page on 4 December (all in `REVIEW-app-keeper.md` and `REVIEW-app-keeper-2.md`). This file is the single source of truth. Change it first, then the code.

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
| Web app | Vite, TypeScript without a UI framework, `@ellipsis-labs/rise`, `@solana/kit` | Read-only stress test, rule setup, signing, monitoring |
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

Revoking the Phoenix permission is a separate state from disarming. The web app sends both in one transaction when it can. The app reads the rule from chain again when the trader asks to revoke and builds the transaction for the nonce it finds; if the rule is not the one on screen, it shows the current rule and asks again. `disarm` itself does not check a nonce, so a transaction built from a stale screen could close a newer rule and clear only an older permission. If a permission from an earlier arming is still granted and no rule exists, the UI shows "rule disarmed, permission still granted" and offers the revoke on its own, for the nonce taken from that arming's instruction. Revoking is `SetPermission` with permission bits 0; after that Phoenix rejects the delegate (gate test G7).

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
- Builds the transaction the normal way: compute budget instruction, real signatures. The same code path is used in tests and on mainnet. The gate probe used about 164,000 compute units, 15 accounts and 666 bytes, so no address lookup table is needed there. The real `trip` used 176,865 compute units with two open positions and 193,094 with three, so about 16,000 per further position (16 accounts, 646 bytes in both cases). With two positions and one own resting order that gets cancelled it used about 203,500. These are fixture numbers. The keeper simulates `trip` and sets the compute unit limit to the simulated use plus 20%, at least 300,000 and at most 1,400,000. A fixed limit is not safe for accounts with many positions. On a local validator with a real mainnet trader account and mainnet's BTC order book cloned, a trip sent by the keeper used 302,394 compute units (3 December); the book on mainnet is fuller than the fixture's.
- Priority fee: the keeper adds a compute unit price to every `trip`. It reads `getRecentPrioritizationFees` for the trip's writable accounts, takes the 75th percentile of the values above zero, and clamps it between 10,000 and 2,000,000 micro-lamports per compute unit. Both bounds are configurable. At a limit of 300,000 compute units the upper bound is 0.0006 SOL per attempt.
- Retries: no rule is ever stopped for good. An attempt that was refused before sending or never landed (its blockhash expired) does not count; the keeper simulates again on the next pass. After a transaction that landed and failed, the keeper waits 30 seconds before the next attempt for that rule, doubling up to 10 minutes. A success or a new nonce resets the wait. The wait lives in memory; a restart resets it.
- Rules are watched independently. A confirmation that is pending for one rule does not delay the simulation of another; a rule with a transaction in flight is skipped until that transaction is confirmed, failed or expired. Rules past `expires_at` are dropped before any further RPC work. The log shows, per rule, the time since its last completed simulation.
- Dry run is the default: no keypair is opened and nothing is sent. Sending needs both `--send` and `KEEPER_KEYPAIR_PATH`. In a dry run the simulation's fee payer is the address in `KEEPER_PUBLIC_KEY` if set, otherwise the rule's wallet; if the payer holds no SOL the log says so in words.
- Derives arena addresses the way the program does (index as u16 little endian, count `num_arenas`), not through the TypeScript SDK, which uses one byte (`ts/src/core/helpers.ts` line 182). On mainnet both header accounts sit at the u16 derivation for index 0 and nothing sits at the one-byte derivation (read at slot 476,973,439). Phoenix support confirmed on 3 December 2026 that the Rust SDK matches the deployed program (arena index 1 is the bytes `[1, 0]` for both seeds), and the Rust SDK counts `num_arenas` (`rust/accounts/src/multi_arena.rs` lines 43 to 45). For index 1 and above no account exists yet, so that case is confirmed by Phoenix but not tested on chain.
- Reports only confirmed outcomes: tripped, trip failed. Shows "last observed" and "last confirmed execution" as separate values.
- Telegram is optional and the first thing to cut. If built, it stores only wallet address to chat ID.

## 8. Web app

Screens. Visual reference: `design/Breaker-Claude-Design-Handoff.md` (Moss Light, 3 December: light green-grey workspace, one dark green result area per view, pale green line with the rule, dashed salmon line without). It replaces `design/Breaker-Vorschau-v2.html` for colours, type and layout. The wide desktop layout of the stress test and of the guided comparison is drawn in `design/wide/` (three pictures at 1920 px and their markup, 3 December) and wins over the handoff where they differ. The content is up to 1720 px wide. From 1200 px the stress test uses two columns, the rule screen from 901 px; below that one column in the same order; on phones one column with a fixed bottom navigation (Stress test, Rule, Activity). The header is a dark green bar on every page. From 1200 px it carries the line "Stops watch one price. Breaker watches the whole account." between the navigation and the account indicator; below that width the line stands at the foot of every page. The same line is the page's description for search engines and link previews. Where the handoff and this file differ, this file wins. Known differences:

- The handoff's "Shadow" mode is not built. Shadow is the fallback in section 12 and only the owner activates it. While the program is not deployed, the rule screen works as a preview and arming is blocked with the reason shown.
- After a successful trip the Phoenix permission is used up. The activity screen never shows it as still active in that state.
- A refused trip changes no account. If it was sent, it is still on chain as a failed transaction that names the rule account, and the activity list shows the five most recent of these as "Execution refused. Nothing changed." with their links. The keeper sends only after a successful simulation, so most refused attempts are never sent and appear only in its log.
- The sample account uses 5,900 USDC collateral (section 10), not 5,899. The displayed values are the same.
- Plain surfaces and plain words (owner decision, 3 December, all pages): the dark areas are one flat colour, without gradient or hatching. No label is set in capitals. Separate facts are separate elements or sentences and are not joined by a middle dot. Button labels carry no arrow. A status is plain text, not a pill, and a colour never carries a meaning without a word beside it. Body text is at least 16 px: sentences, and values the reader acts on, in a table or a receipt as well; below 700 px such values may be 14 px. Secondary text is at least 14 px: labels, captions, column heads, legends, notes, the digits in markers and the labels of controls (13 px for the second line of a table cell). The button for a page's main action is at least 16 px. What the trader must be told before signing (section 6) and the sentence that says which position a rule applies to are body text, wherever they stand, also in the dialog that asks for confirmation before signing; the title of an entry in the activity log is body text as well; the lines that compare the positions a rule could reduce are values.
- Controls answer (owner decision, 3 December, all pages): every button, link, checkbox, select and slider has a visible hover state, a visible pressed state and a keyboard focus ring of 2 px with a contrast of at least 3:1 against the surface around it. A change of state takes at most 200 ms, and nothing moves or fades when the system asks for reduced motion. The same action carries the same label on every page. The way to the rule page reads "Preview a rule" while the account on screen cannot be armed (the sample account, or the program is not deployed) and "Set up a rule" where it can.
- The page has a favicon (the Breaker mark) and a title, a description and a preview image for links. The mark in the header is the same drawing as the favicon, `design/logo/breaker-mark.svg`.
- Text on the dark area has a contrast of at least 4.5:1 against the colour directly behind it, and input borders at least 3:1. Measured on 3 December: `#FFB6A1` and `#F3B29B` on `#415D44` give 4.3:1 and 4.1:1, and `#C7CFC0` as an input border on `#F9FAF5` gives 1.5:1.

1. **Stress test** (no wallet): enter an address, see account load and margin, apply one of three fixed scenarios with a scale slider, see each position's stop and whether it was reached. For the sample account the scenarios are: both markets fall (SOL by the slider value, NVDA by 5/7 of it), SOL only, NVDA only. For a real account they are: markets fall (every market by the slider value), markets rise (every market by the slider value), and the largest position moves against the trader. The page opens on whichever of the first two lowers the buffer more. A scenario that raises the buffer says so in words. The slider runs to the move that reaches the liquidation level plus a quarter, at least 9% and at most 50%. The chart's vertical axis follows the starting buffer up to 12×; above that the line is cut off and labelled. The sample account offers a guided comparison of the reference scenario (section 10): the same price path with and without the rule, in three steps the visitor can pick at any time: start, sale, outcome. Its layout is drawn in `design/wide/compare-1920-outcome.png`. The comparison uses the stress test's chart with the rule's effect on, under the same rules for lines, labels, numbered events and the calculated continuation below 1.00×. The whole path is drawn in every step and a vertical marker shows the chosen step; both lines run together up to the sale. The steps are three numbered buttons in one row, each with its name and one line that says what happens there (sample: "Sale", "SOL −2.8%: Breaker sells 200 SOL"). The chosen step is marked by its fill and by `aria-current="step"`. Below 900 px the row shows number and name only, and the chosen step's line stands below the row (between 700 and 900 px the three full buttons do not fit in one row). The page leads with the outcome as one sentence: whether the account with the rule is still above the liquidation level at the end of the path, and how much more collateral value it holds there, named as a result of the simulation (sample: "With the rule, the account is still open at SOL −6.4% and holds $486 more in this simulation."; owner decision, 4 December: the value without the rule is a calculated continuation beyond the liquidation level, so the sentence does not read as a realised gain). Where the account with the rule is below the liquidation level at the end of the path, the sentence says "is below the liquidation level at" in place of "is still open at"; where it holds less, it says "less". Beside the chart, for the chosen step, stand the collateral value and the buffer without and with the rule, and the difference in dollars. At the sale the account with the rule holds less (sample: $33), and the page says so in the same place. A difference in favour of the rule stands on the pale green surface, a difference against it on a neutral one. A second block names what the sale cost: the taker fee, the amount below the mark, the minimum sale price the rule accepts, and how much less the account with the rule would hold if both markets returned to their starting prices after the sale (sample: $437). In the start step the block is worded for a sale that has not happened yet (heading "What the sale will cost"). A third block says that below 1.00× Phoenix can liquidate the account, and names Phoenix's liquidation fee rate with the date it was read from chain (section 9). While that rate is 0 the block says so and does not speak of a fee being charged. If the rate was not read for every market in the account, the block names no rate. It gives no dollar amount for a liquidation, because the model does not simulate one. Every dollar value on the page comes from the model in `packages/core`, never from separate arithmetic, and a difference is the difference of the two values as shown. "Collateral value" is the app's word for effective collateral (section 9) on every page. Below the chart the stops are listed with their state at the chosen step in words. The outcome step also says where the account with the rule would reach the liquidation level. A separate button sets NVDA to its stop with SOL unchanged and shows exactly one stop level reached. A reached stop level and a confirmed fill are shown as different things; the model does not simulate stop fills. Outside the comparison the slider is free, and the chart can draw the buffer with the rule as a second line, starting at the trip point; a checkbox "Show the effect of the proposed rule" at the chart switches that line on and off. The page leads with the finding for the chosen scenario as one sentence, taken from the same calculation as the chart, never from separate arithmetic: the liquidation level is reached before any stop level ("This account can be liquidated before either stop triggers.", worded for the number of stops, and for an account without stops; every wording says "can be liquidated", because below 1.00× Phoenix can liquidate and the model does not simulate a liquidation; for the same reason the list of events, the comparison's cells and the finding with the rule's effect name the liquidation level and never a liquidation as something that happened: "Liquidation level. The buffer reaches 1.00×.", "The liquidation level was reached at SOL −6.2%.", "With the rule, the liquidation level moves from SOL −6.2% to SOL −7.6%.", "0.8 points after the liquidation level"); or a stop level is reached first; or the liquidation level is not reached within the slider's range. Where the liquidation level is not reached, the finding says that the account stays above it or does not reach it, and never that the account cannot be liquidated ("With the rule, the account stays above the liquidation level up to SOL −18.0%; without it, it reaches the liquidation level at SOL −14.2%.", "In this scenario the buffer rises, so the account does not reach the liquidation level."). Where the first stop level and the liquidation level show the same value after rounding, the finding says so instead of naming the same value twice ("The NVDA stop level is reached at about the same point as the liquidation level, at markets −5.0%."), and the list of events says "at about the same point as the liquidation level". With the rule's effect switched on the sentence says where the liquidation level moves to, and names the move at both values. Below the finding one sentence gives the two places in the scenario's move, from the same calculation: where the liquidation level is reached and where the first stop level is reached (sample: "The account reaches the liquidation level at SOL −6.2%. Your first stop, on NVDA, would only trigger at SOL −7.0%."). Both sentences name the move the way the slider does, and the second names the market of the stop, so no value stands without what it is a value of. Where a stop level comes first, the second sentence says so ("Your first stop, on NVDA, would trigger earlier, at SOL −5.0%."). Where both places show the same value after rounding, the second sentence says that the first stop sits at about the same point and uses neither "only" nor "earlier", and the list of events gives no difference of 0.0 points. The sentence describes the account without the rule, also while the rule's effect is switched on. It is left out where the account has no stop on the path or the liquidation level is not reached within the slider's range. Below the chart the events along the scenario's price path are listed in order and numbered, and the chart carries the same numbers: the liquidation level, the stop levels (the first three along the path), and with the rule's effect the trip point and the liquidation level with the rule. Each event names the slider value at which it occurs, so a stop level in another market is expressed in the scenario's move (sample: the NVDA stop at 5.0% below its mark is reached at SOL −7.0%). Where a stop level lies beyond the liquidation level, the list says by how many percentage points. One line at the chart says what the buffer is, the card with the buffer now says that at 1.00× the account can be liquidated, and the area below 1.00× is labelled "Below 1.00× Phoenix can liquidate the account". From 1200 px the finding, the chart and the events stand on the left, and the buffer now, the scenario controls, the positions with their stops and the actions on the right. For the sample account the button that opens the comparison stands directly below the finding, before the button that opens an own account, at every width; there it is the page's main action. In a scenario that moves every market by the slider value, the finding, the events, the slider and the axis name the move as the markets' move ("markets −17.3%"), not as one market's. The rule page does the same wherever it names a place in that scenario. Where only one market moves, the move carries that market's name. A line below the chart says that the dashed part beyond 1.00× is a calculated continuation with unchanged positions; a line ends where the buffer reaches zero. Labels inside the chart never overlap each other, a marker or a line; where they would, the lines are named in a legend below the chart instead. Dollar values of 1,000 and more carry a thousands separator. While an account is loading, the stress test, the rule page and the activity page show a loading state and no values of the sample account or of the account shown before. Opening an account keeps the visitor on the page they are on.
2. **Set up breaker**: threshold, position, maximum quantity, minimum fill, price limit, expiry. One screen states in plain words: which account, which market, which direction, how much at most, at what price limit, until when. Below it, separately: what Phoenix's permission allows, and what Breaker's code narrows it to. The permission block opens with one plain sentence ("You allow an address that only the Breaker program can sign for to place one order for this wallet, until the rule expires."); Phoenix's own terms follow it. It also shows the worst accepted fill under that name: the buffer after a fill of exactly the minimum quantity at exactly the price limit, at the trigger in the opening scenario. Only crypto positions can be chosen as the leg to reduce. The screen says in words that one rule reduces one position, once, and that the account's other positions are not touched and still count toward the buffer; the consequence names those other positions. For each position that can be reduced, the choice shows the buffer after selling half of it at the trigger in the opening scenario, so the trader sees what the choice of position changes and what it does not (owner decision, 3 December: v1 stays at one position per rule; with equal maintenance rates the buffer after the sale depends on the value sold, not on the market). Order on the screen: the limits and, directly below them, the values that get signed; beside them the consequence with the worst accepted fill; then the Phoenix permission and the deployment; last a row across the page with the reason arming is blocked, if any, and the button. Number fields show a dot as the decimal separator in every browser and accept a comma. The app arms the wallet's cross-margin account with PDA index 0; if the account on screen has another address, arming is blocked and the reason shown. The form refuses a price limit at or above the cap in section 9. At the field the page names the cap (sample: "For SOL the price limit can be at most 1.96%."); why the cap exists, and the values it was calculated with, stand under "About these limits". The page does not say that every fill raises the dollar buffer without naming those values. It says which of them were read from chain and when (leverage and maintenance factor), and that the taker fee is a fixed value in the Breaker program (0.035%, section 9), not read from chain. The cap is checked again when the rule is armed, with the leverage and the maintenance factor on chain at that moment. The default price limit is 1.5%, or the market's cap rounded down to 0.1% where that is lower (BTC on mainnet: 1.2%). That default holds when an account is loaded as well as when the position is changed: the field is filled once the market's risk values are read, and a value the trader typed is never replaced. "Refresh" reloads the snapshot and keeps every typed value and the position shown, as long as it is open; quantities the trader did not type follow the new position size; loading another account resets the form. If the trader typed the maximum and not the minimum, the default minimum is 80% of the typed maximum. For a loaded account the default quantity is half the position, rounded down to lots, with a minimum fill of 80% of that, rounded up to lots; if half is less than one lot, it is the whole position (owner decision, 3 December). Hints that belong to one field stand at that field; the per-position comparison runs across the full width of the form, so no field leaves an empty gap beside it.
3. **Monitor**: state (armed, tripped), before and after values (effective collateral, maintenance margin, ratio, dollar buffer, position, signed minimum and maximum, actual fill), activity log with transaction links, revoke. The app has no backend, so it shows what the chain shows: rule state, permission state and the last confirmed execution with its link. "Last observed" is a value in the keeper's own log; it appears in the app only if the keeper publishes a status file, which is optional and cut first. Without that file the app says where the value is found (the keeper's log); it does not claim that the keeper is or is not running. Quantities are shown in the market's units (160 SOL), converted from base lots with the market's decimals, on the live pages as in the sample; the market is named by its symbol, not its asset id; the price limit is shown as a minimum sale or maximum buy price in percent of the mark. Raw lots appear only if the market's decimals cannot be read, and are then labelled as lots. The live pages use the same words as the sample for the same thing: a rule after its one execution is "Executed once", a refused attempt is "Execution refused. Nothing changed.". A confirmed execution whose log lines cannot be read (a node cuts off long transaction logs) stays in the list with its transaction link and the note that its details could not be read from the log; the rule state comes from the rule account, not from logs. The activity list shows the newest entry first. A receipt's title says what was done and how much (sample: "Sold 200 of 400 SOL"), and its two buffer values are labelled "Buffer before execution" and "Buffer immediately after execution". The Phoenix permission is shown as its own state: granted (1 order), used up, revoked or expired. After a successful trip it is used up. A rule past `expires_at` is shown as expired, not armed, and can be replaced by arming again. What counts as Breaker activity: a transaction in which an instruction calls the Breaker program with this rule account. Log lines are read only from inside that program's invocation; text logged by any other program is never shown as a receipt. Each entry belongs to one arming: `arm` by the nonce in its instruction data, `trip` by the delegate account in its account list. Results of a request are applied only if the account on screen is still the one the request was made for. An account without an open position can still be loaded: the activity page shows its rule, permission and receipts, and the stress test and rule pages say that there is nothing to simulate or reduce. Otherwise a rule that closed the account's only position would leave its own receipt unreachable. For a refused attempt the app shows its own sentence for each of the program's error codes, in the words of this section; the program's log text is shown only for a code the app does not know.

A stop is shown as "waiting" only if it exists in the account data. Anything simulated is labelled as simulated. UI copy is English.

### 8a. Seeker (optional, after the mainnet deploy)

Owner decision, 3 December. The Seeker version is the same web app, not a second one. Three steps, each only after the one before works on the owner's device:

1. **Mobile web.** The app registers Mobile Wallet Adapter through `@solana-mobile/wallet-standard-mobile`, so a wallet on the phone (Seed Vault Wallet, Solflare) appears in the existing wallet list in Chrome for Android. The code that builds transactions does not change.
2. **Installable.** A web manifest and icons make the app a PWA, and Solana Mobile's web shell wraps the hosted app into a signed APK. The APK holds no app logic; it opens `breakerperps.com`. The APK signing keystore belongs to the owner and stays outside the repo.
3. **dApp Store.** The owner submits the APK. Review typically takes three to four business days, so a listing by the deadline is not expected.

No native or Expo app: that would be a second user interface and a second copy of the signing code to review. This section is cut first if the mainnet demo is not finished by Sunday evening, 6 December. The submission says "works on Seeker" only after the owner has armed and revoked a rule on the device, and "in the dApp Store" only if it is listed.

## 9. Margin math

From Phoenix docs, verified against a real account.

- Effective collateral (EC) = collateral + discounted positive uPnL + negative uPnL + unsettled funding.
- Initial margin (IM) = notional / max leverage, summed over positions.
- Maintenance margin (MM) = 50% of IM. Cancel margin = 70 to 75% of IM.
- Risk score ≈ MM / EC × 1000. Tiers: safe, atRisk (EC < IM), cancellable, liquidatable (EC < MM), backstopLiquidatable, highRisk.
- Buffer ratio used by Breaker = EC / MM. 2.0× equals the initial margin line. Dollar buffer = EC − MM.

Liquidation fee. Phoenix charges the liquidated trader a fee on the filled notional of a liquidation, before the taker fee (`LiquidationWithFeeEvent`, `rust/events/src/market_events/liquidation.rs` lines 23 to 48). The rate is the market's override if one is set (`liquidation_fee_bps` and `has_liquidation_fee_override`, `rust/accounts/src/perp_asset_map/metadata.rs` lines 75, 76 and 125), otherwise the global default (`global_liquidation_fee_bps`, `rust/accounts/src/global_config.rs` line 249). Read from mainnet at slot 477160644 on 3 December 2026, 23:47 UTC (`docs/MAINNET-FACTS.md`, decoded with the rise-public account decoders): the global default is 0 bps, and SOL, BTC, ETH and NVDA have no override, so their rate is 0. The values can change, so the app names a rate only with the date it was read and only for markets that were read. Breaker's model does not simulate a liquidation and gives no dollar amount for one: how much Phoenix closes, and at what price, is not modelled.

Cap on the price limit. Selling notional N at slippage s with taker fee f lowers EC by N × (s + f) and lowers MM by N / (2 × max leverage). The dollar buffer only grows if s + f < 1 / (2 × max leverage). With f = 0.035%:

| Max leverage | Maintenance rate | Exact bound | Highest accepted `max_slippage_bps` |
|---|---|---|---|
| 20× | 2.50% | 2.465% | 246 |
| 25× | 2.00% | 1.965% | 196 |
| 40× | 1.25% | 1.215% | 121 |

`arm` checks the formula in integers: `(max_slippage_bps × 100 + 350) × 2 × L < 1,000,000`. The formula decides, not a rounded table. With that cap, ratio and dollar buffer both improve on every accepted fill.

The taker fee f is a constant in the program (`TAKER_FEE_MICRO`, 0.035%), not read from chain. Phoenix's documentation names 3.5 bps for takers (docs.phoenix.trade, fetched 4 December 2026; not found in the source, not tested on mainnet). For an account that pays a higher taker fee, a fill close to the cap can lower the dollar buffer. `trip`'s own check (section 5, step 9) is on the ratio, uses the values read after the order, and holds regardless.

L is the market's highest max leverage, read on chain from leverage tier 0 of the perp asset map. Tiers are non-increasing (`rust/math/src/leverage_tiers.rs` lines 55 to 58), so tier 0 gives the tightest cap.

The formula assumes maintenance margin is 50% of initial margin. Phoenix stores that factor per market on chain (`risk_factors[0]`, `rust/accounts/src/perp_asset_map/metadata.rs` line 70). `arm` uses the smaller of 50% and the stored factor, so the cap is never looser than this section says. Mainnet stores 5000 for SOL, BTC and ETH, read from chain at slot 476715967 on 2 December (`docs/MAINNET-FACTS.md`). With mainnet's highest leverage (SOL 25×, BTC 40×, ETH 25×) the highest accepted `max_slippage_bps` is 196 for SOL and ETH and 121 for BTC. The test fixture stores 6700 for BTC and 5000 for ETH and SOL.

## 10. Reference scenario

Demo account: 350 NVDA long at 150.84 (20× max), 400 SOL long at 72.07 (25× max), 5,900 USDC collateral. At rest: IM 3,793, MM 1,896, buffer 3.11×, score 321. Stops in the sample data: SOL at −8.0% (66.30), NVDA at −5.0% (143.30).

Scenario: both markets fall, NVDA by 5/7 of SOL's move. The comparison ends at SOL −6.4%, NVDA −4.6%, where neither stop level is reached. This scenario is simulated. Maintenance rates are 2% for SOL and 2.5% for NVDA (section 9), taker fee 0.035%. The model checks the trigger in SOL steps of 0.1 percentage points; the exact crossing of 2.20× is at SOL −2.73%.

Rule: below 2.20×, sell up to 200 SOL, minimum fill 160, price limit 1.5%.

| | Without Breaker | With the rule |
|---|---|---|
| Trip point | none | SOL −2.8%, NVDA −2.0% (SOL mark 70.05), buffer 2.18× |
| Buffer after the sale | | 2.54× (200 SOL at 99.8% of the mark, 69.91, fee 4.89) |
| At SOL −6.4%, NVDA −4.6% | EC 1,642, MM 1,799, buffer 0.91× | EC 2,128, MM 1,529, buffer 1.39× |
| Liquidatable at | SOL −6.2%, NVDA −4.4% | SOL −7.6%, NVDA −5.4% |

Collateral value along the path, from the same model: at the sale the account without the rule holds 4,037 and the account with it 4,004, which is 33 less (28 below the mark and the fee of 4.89). At SOL −6.4% it is 1,642 against 2,128, which is 486 more with the rule. If both markets returned to their starting prices after the sale, the account with the rule would hold 5,463 against 5,900, which is 437 less: the 200 SOL were sold 2.16 below the starting price, plus the fee. The comparison shows all three differences. Computed by Claude by hand on 3 December from this section's values; the app's model decides, and a deviation is reported.

Worst accepted fill: 160 SOL at exactly the price limit (69.00) gives 2.37× after the sale and moves the liquidation point to SOL −6.96%, NVDA −4.97%.

The rule buys room, here about 1.4 percentage points of further SOL fall. It does not rule out liquidation, and the app says so. With the rule, NVDA's stop level (reached at SOL −7.0%) comes before the liquidation point.

Until 3 December this section reduced the NVDA leg (sell up to 175 NVDA, both stops at −8%). Under the v1 allowlist a live rule can only reduce a crypto leg, so the reference now reduces SOL, as the design handoff does. Numbers recomputed by Claude on 3 December; the handoff's values match to two decimals.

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

## 11e. Program format

SIMD-0500 (feature `B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g`) makes Solana refuse every deploy, upgrade and finalisation of a program that is not built as SBPF v3. It was not active on mainnet on 3 December 2026 and can become active at any epoch boundary. Breaker is therefore built with `--arch v3`, and the full test suite (default and `test-only`) runs on that build before the deploy. On 3 December the v3 builds passed both suites (49 and 65 tests, none skipped) and a v3 deploy worked on a local validator with the feature on and off; v3 is the deploy build. The default-format build is the fallback only if the v3 build fails a test and the feature is still inactive on the day of the deploy. Compute units, file size, rent and hash are measured again for the build that gets deployed. `docs/DEPLOY.md` has the command that reads the feature's state.

## 11a. Market sessions

Equity perps follow a calendar (`us_equities_extended` for NVDA): cash session, pre-market, post-market, overnight, and an `INTERNAL` session from Friday 20:00 ET to Sunday 20:00 ET. Phoenix enforces an execution price band and returns `OrderOutsideExecutionPriceBand` for orders outside it. Breaker's relative price limit and Phoenix's execution band are two different limits.

Consequence for v1: the reduced leg must be a crypto market (section 2). Equity positions are read, stress-tested and counted in the trigger. Reducing an equity leg is not offered until the behaviour at session changes is tested.

## 11b. Upgrade authority

Decision (owner, 3 December): the upgrade authority is kept and disclosed. Show program ID, build commit, upgrade authority, permission expiry and a working revoke. Program address and upgrade authority are read from chain. The build commit is not on chain: at deploy time the owner records commit, SHA-256 of the deployed program file, date and slot in `deployments/mainnet.json`, and the app shows the commit from that file, labelled as recorded in the repo. `docs/DEPLOY.md` gives the command that compares the hash with the program on chain. Removing the authority would freeze today's bugs, and before the submission only a dedicated demo wallet delegates to this unaudited build. The owner deploys from a wallet used only for this purpose; its key stays outside the repo and no coding agent touches it. The authority can still be removed later, and that step cannot be undone. Whoever holds it can replace the code that narrows the Phoenix permission, so the app and the submission text say who holds it. For real use it would move to a multisig with a delay.

## 12. Fallback: Breaker Shadow

If no delegated path works: the same rule runs read-only against real accounts. It records when the threshold was crossed, the quantity and price limit it would have used, and whether the recorded order book would have filled it. Requires recorded account, mark and book data, so the recorder starts on day one. Check early that a case can actually be replayed from what the recorder stores.

## 13. Out of scope

Re-arming automatically, target-ratio sizing on chain, several rules per account, reducing two positions with one rule, reducing equity legs, native stop management, order-book depth check for existing stops, scenario editor, Telegram pre-warnings, builder fees, a native mobile app, other venues. Never: custody, withdrawals, opening positions.
