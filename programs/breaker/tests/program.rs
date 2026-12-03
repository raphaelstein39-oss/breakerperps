//! arm, disarm and trip (SPEC.md sections 4 to 6 and 9) against the mainnet
//! Phoenix, Hawkeye and Ember programs in LiteSVM. No mocks, no stubbed CPI.
//!
//! PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 \
//! cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture

mod support;

use breaker::arm::{ArmParams, POSITION_AUTHORITY_PERMISSION};
use breaker::errors::code;
use breaker::rule::{PositionSide, RULE_LEN, Rule, STATUS_ARMED, STATUS_TRIPPED};
use phoenix_rise::accounts::orderbook::Orderbook;
use phoenix_rise::ix::constants::{PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_LOG_AUTHORITY};
use phoenix_rise::ix::limit_order::{LimitOrderParams, create_place_limit_order_ix};
use phoenix_rise::ix::types::{OrderFlags, SelfTradeBehavior, Side};
use phoenix_rise_litesvm_test::{FixtureActor, SdkLocalnetContext, parse_pubkey};
use solana_instruction::Instruction;
use solana_instruction::error::InstructionError;
use solana_pubkey::Pubkey;
use solana_transaction_error::TransactionError;
use support::*;

// ---------------------------------------------------------------------------
// Scenario

struct Scenario {
    context: SdkLocalnetContext,
    program_id: Pubkey,
    actor: FixtureActor,
    wallet: Pubkey,
    trader_account: Pubkey,
    expires_at: i64,
}

/// taker0 with a small cross-margin account, longs in BTC and ETH, no rule yet.
/// Prices are not moved yet: the account is above the test threshold.
fn opened() -> Scenario {
    let (mut context, program_id) = new_context();
    let actor = context.actor("taker0");
    let wallet = parse_pubkey(&actor.pubkey).unwrap();
    let trader_account = parse_pubkey(&actor.trader_account).unwrap();
    context.add_signer(KEEPER_SEED, 10_000_000_000);

    let start = hawkeye_margin(&mut context, trader_account);
    let withdraw = start.collateral_quote_lots as u64 - KEEP_COLLATERAL_ATOMS;
    let ix = withdraw_ix(&context, &actor, withdraw);
    send(&mut context, vec![ix], &actor.seed, "withdraw-down");
    let btc = context.market("BTC");
    let eth = context.market("ETH");
    let ix = market_order_ix(&context, &actor, &btc, Side::Bid, BTC_LONG_LOTS);
    send(&mut context, vec![ix], &actor.seed, "open-btc-long");
    let ix = market_order_ix(&context, &actor, &eth, Side::Bid, ETH_LONG_LOTS);
    send(&mut context, vec![ix], &actor.seed, "open-eth-long");
    let expires_at = unix_timestamp(&context) + RULE_TTL_SECONDS;
    Scenario {
        context,
        program_id,
        actor,
        wallet,
        trader_account,
        expires_at,
    }
}

/// Armed with the default rule, then both prices moved down so the account is
/// below the 2.0x threshold (as in the gate test).
fn armed() -> Scenario {
    let mut s = opened();
    let params = default_arm_params(s.expires_at);
    s.arm(&params).expect("arm should succeed");
    s.drop_prices();
    s
}

impl Scenario {
    fn delegate(&self, nonce: u64) -> Pubkey {
        delegate_address(&self.program_id, &self.trader_account, nonce)
    }

    fn permission(&self, nonce: u64) -> Pubkey {
        permission_address(&self.wallet, &self.delegate(nonce))
    }

    fn rule(&self) -> Pubkey {
        rule_address(&self.program_id, &self.trader_account)
    }

    fn drop_prices(&mut self) {
        self.context.move_market_price_usd("BTC", BTC_PRICE_AFTER_DROP);
        self.context.move_market_price_usd("ETH", ETH_PRICE_AFTER_DROP);
    }

    /// The web app's arm transaction: CreatePermission and SetPermission for
    /// the delegate, then arm, signed by the wallet.
    fn arm_tx(
        &self,
        params: &ArmParams,
        bits: u64,
        permission_expiry: i64,
        actions: i64,
    ) -> Vec<Instruction> {
        let delegate = self.delegate(params.nonce);
        let permission = permission_address(&self.wallet, &delegate);
        let mut ixs = Vec::new();
        if !self.context.svm.get_account(&permission).is_some_and(|a| a.lamports > 0) {
            ixs.push(create_permission_ix(&self.wallet, &self.wallet, &delegate));
        }
        ixs.push(set_permission_ix(
            &self.wallet,
            &delegate,
            bits,
            Some(permission_expiry),
            Some(actions),
        ));
        ixs.push(arm_ix(
            &self.program_id,
            &self.wallet,
            &self.trader_account,
            &permission,
            &self.context,
            params,
        ));
        ixs
    }

    fn send_tx(
        &mut self,
        ixs: Vec<Instruction>,
        payer_seed: &str,
        limit: u32,
    ) -> Result<litesvm::types::TransactionMetadata, (TransactionError, Vec<String>)> {
        self.context
            .try_send_instructions_with_metadata(with_compute_budget(limit, ixs), payer_seed)
            .map_err(|failed| (failed.err, failed.meta.logs))
    }

    fn arm(&mut self, params: &ArmParams) -> Result<Vec<String>, (TransactionError, Vec<String>)> {
        let ixs = self.arm_tx(params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
        let seed = self.actor.seed.clone();
        self.send_tx(ixs, &seed, 1_400_000).map(|tx| tx.logs)
    }

    /// Expect arm to fail with a Breaker error; the arm instruction is the
    /// last one in the transaction.
    fn arm_fails_with(&mut self, ixs: Vec<Instruction>, code: u32, label: &str) {
        let arm_index = ixs.len() as u8; // compute budget instruction is first
        let seed = self.actor.seed.clone();
        match self.send_tx(ixs, &seed, 1_400_000) {
            Ok(tx) => {
                print_logs(label, &tx.logs);
                panic!("{label}: arm was expected to fail");
            }
            Err((err, logs)) => {
                println!("RESULT {label}: {err:?}");
                if err != custom_at(arm_index, code) {
                    print_logs(label, &logs);
                }
                assert_eq!(err, custom_at(arm_index, code), "{label}");
            }
        }
    }

    fn trip_accounts(&self, nonce: u64, market: &str) -> TripAccounts {
        let m = self.context.market(market);
        TripAccounts {
            rule: self.rule(),
            phoenix: phoenix_id(),
            hawkeye: hawkeye_id(),
            log_authority: key(PHOENIX_LOG_AUTHORITY.to_bytes()),
            global_config: key(PHOENIX_GLOBAL_CONFIGURATION.to_bytes()),
            delegate: self.delegate(nonce),
            permission: self.permission(nonce),
            trader_account: self.trader_account,
            perp_asset_map: perp_asset_map(&self.context),
            orderbook: parse_pubkey(&m.orderbook).unwrap(),
            spline: parse_pubkey(&m.spline).unwrap(),
            gti: gti(&self.context),
            atb: atb(&self.context),
        }
    }

    /// Sent the way the keeper will: legacy transaction, 300,000 CU limit
    /// first, a separate keeper as fee payer.
    fn try_trip(
        &mut self,
        accounts: &TripAccounts,
    ) -> Result<litesvm::types::TransactionMetadata, (TransactionError, Vec<String>)> {
        let ix = trip_ix(&self.program_id, accounts);
        self.send_tx(vec![ix], KEEPER_SEED, TRIP_COMPUTE_UNIT_LIMIT)
    }

    fn trip_succeeds(&mut self, accounts: &TripAccounts, label: &str) -> litesvm::types::TransactionMetadata {
        match self.try_trip(accounts) {
            Ok(tx) => {
                print_logs(label, &tx.logs);
                println!("RESULT {label}: ok, {} CU", tx.compute_units_consumed);
                tx
            }
            Err((err, logs)) => {
                print_logs(&format!("{label} (FAILED)"), &logs);
                panic!("{label}: trip failed: {err:?}");
            }
        }
    }

    /// Expect trip to fail; return the error and logs.
    fn trip_fails(&mut self, accounts: &TripAccounts, label: &str) -> (TransactionError, Vec<String>) {
        match self.try_trip(accounts) {
            Ok(tx) => {
                print_logs(&format!("{label} (unexpected success)"), &tx.logs);
                panic!("{label}: trip was expected to fail");
            }
            Err((err, logs)) => {
                print_logs(label, &logs);
                println!("RESULT {label}: {err:?}");
                (err, logs)
            }
        }
    }

    /// Expect trip to fail inside Breaker with `code`, before any CPI.
    fn trip_rejected_before_cpi(&mut self, accounts: &TripAccounts, code: u32, label: &str) {
        let (err, logs) = self.trip_fails(accounts, label);
        assert_eq!(err, custom_at(1, code), "{label}");
        assert!(logs_contain(&logs, &format!("breaker: error {code}")), "{label}: Breaker's own error");
        assert!(no_cpi(&logs), "{label}: no Phoenix or Hawkeye call may happen");
    }

    fn rule_state(&self) -> Option<Rule> {
        let account = self.context.svm.get_account(&self.rule())?;
        if account.lamports == 0 || account.data.is_empty() {
            return None;
        }
        assert_eq!(account.owner, self.program_id);
        assert_eq!(account.data.len(), RULE_LEN);
        Some(Rule::decode(&account.data).expect("rule decodes"))
    }

    fn btc_lots(&mut self) -> i64 {
        let trader = self.trader_account;
        hawkeye_asset(&mut self.context, trader, BTC_ASSET_ID).base_lots
    }

    /// Raw bytes of everything a failed trip must not change.
    fn state(&mut self, nonce: u64) -> State {
        let trader = self.trader_account;
        let raw = |c: &SdkLocalnetContext, k: &Pubkey| c.svm.get_account(k).map(|a| (a.lamports, a.data));
        let margin = hawkeye_margin(&mut self.context, trader);
        let btc = hawkeye_asset(&mut self.context, trader, BTC_ASSET_ID).base_lots;
        let eth = hawkeye_asset(&mut self.context, trader, ETH_ASSET_ID).base_lots;
        State {
            rule: raw(&self.context, &self.rule()),
            permission: raw(&self.context, &self.permission(nonce)),
            trader: raw(&self.context, &trader),
            btc_lots: btc,
            eth_lots: eth,
            collateral: margin.collateral_quote_lots,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
struct State {
    rule: Option<(u64, Vec<u8>)>,
    permission: Option<(u64, Vec<u8>)>,
    trader: Option<(u64, Vec<u8>)>,
    btc_lots: i64,
    eth_lots: i64,
    collateral: i64,
}

// ---------------------------------------------------------------------------
// arm

#[test]
fn arm_stores_the_rule() {
    let mut s = opened();
    let params = default_arm_params(s.expires_at);
    let logs = s.arm(&params).expect("arm should succeed");
    print_logs("arm", &logs);
    let rule = s.rule_state().expect("rule account exists");
    assert_eq!(rule.trader_account, s.trader_account.to_bytes());
    assert_eq!(rule.authority, s.wallet.to_bytes());
    assert_eq!(rule.rent_recipient, s.wallet.to_bytes());
    assert_eq!(rule.nonce, NONCE);
    assert_eq!(rule.asset_id, BTC_ASSET_ID);
    assert_eq!(rule.side, PositionSide::Long);
    assert_eq!(rule.status, STATUS_ARMED);
    assert_eq!(rule.threshold_bps, 20_000);
    assert_eq!(rule.max_base_lots, 200);
    assert_eq!(rule.min_base_lots, 200);
    assert_eq!(rule.max_slippage_bps, 200);
    assert_eq!(rule.expires_at, s.expires_at);
    let (_, bump) = Pubkey::find_program_address(&[b"rule", s.trader_account.as_ref()], &s.program_id);
    assert_eq!(rule.bump, bump, "canonical rule bump stored");
    let (_, delegate_bump) = Pubkey::find_program_address(
        &[b"delegate", s.trader_account.as_ref(), &NONCE.to_le_bytes()],
        &s.program_id,
    );
    assert_eq!(rule.delegate_bump, delegate_bump, "canonical delegate bump stored");
}

#[test]
fn arm_rejects_asset_not_on_allowlist() {
    let mut s = opened();
    let mut params = default_arm_params(s.expires_at);
    params.asset_id = 3;
    let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
    s.arm_fails_with(ixs, code::ASSET_NOT_ALLOWED, "asset 3");
}

/// SPEC.md section 9 at the fixture's 20x: s + 0.035 % < 2.5 %, so s < 2.465 %.
#[test]
fn arm_rejects_slippage_at_or_above_cap() {
    let mut s = opened();
    let mut params = default_arm_params(s.expires_at);
    params.max_slippage_bps = 247;
    let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
    s.arm_fails_with(ixs, code::SLIPPAGE_CAP, "slippage 247 bps at 20x");
    params.max_slippage_bps = 5_000;
    let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
    s.arm_fails_with(ixs, code::SLIPPAGE_CAP, "slippage 5000 bps");
    // Just under the cap is accepted.
    params.max_slippage_bps = 246;
    s.arm(&params).expect("246 bps is under the cap at 20x");
    assert_eq!(s.rule_state().unwrap().max_slippage_bps, 246);
}

#[test]
fn arm_rejects_min_above_max_and_zero_min() {
    let mut s = opened();
    let mut params = default_arm_params(s.expires_at);
    params.min_base_lots = 201;
    let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
    s.arm_fails_with(ixs, code::LOT_RANGE, "min > max");
    params.min_base_lots = 0;
    let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
    s.arm_fails_with(ixs, code::LOT_RANGE, "min 0");
}

#[test]
fn arm_rejects_threshold_at_or_below_one() {
    let mut s = opened();
    let mut params = default_arm_params(s.expires_at);
    for threshold in [10_000, 9_000, 0] {
        params.threshold_bps = threshold;
        let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
        s.arm_fails_with(ixs, code::THRESHOLD, &format!("threshold {threshold}"));
    }
}

#[test]
fn arm_rejects_permission_with_wrong_bits() {
    let mut s = opened();
    let params = default_arm_params(s.expires_at);
    for bits in [0, POSITION_AUTHORITY_PERMISSION | 1, 1 << 12] {
        let ixs = s.arm_tx(&params, bits, params.expires_at, 1);
        s.arm_fails_with(ixs, code::PERMISSION_BITS, &format!("bits {bits:#x}"));
    }
}

#[test]
fn arm_rejects_permission_with_wrong_expiry() {
    let mut s = opened();
    let params = default_arm_params(s.expires_at);
    for expiry in [params.expires_at + 1, params.expires_at - 1] {
        let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, expiry, 1);
        s.arm_fails_with(ixs, code::PERMISSION_EXPIRY, &format!("permission expiry {expiry}"));
    }
}

/// Only counts above one can be built: Phoenix's own SetPermission rejects
/// `allowed_signer_actions = Some(0)` with InvalidArgument (seen in this test's
/// first run), and a spent permission (0 actions) also has bits 0, which the
/// bit check catches first.
#[test]
fn arm_rejects_permission_with_wrong_action_count() {
    let mut s = opened();
    let params = default_arm_params(s.expires_at);
    for actions in [2, 5] {
        let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, actions);
        s.arm_fails_with(ixs, code::PERMISSION_ACTIONS, &format!("{actions} actions"));
    }
}

#[test]
fn arm_rejects_expiry_not_in_future() {
    let mut s = opened();
    let mut params = default_arm_params(s.expires_at);
    params.expires_at = unix_timestamp(&s.context);
    let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
    s.arm_fails_with(ixs, code::EXPIRY, "expiry now");
}

/// The trader account must belong to the signer: another wallet's trader
/// account is rejected.
#[test]
fn arm_rejects_trader_account_not_owned_by_signer() {
    let mut s = opened();
    let other = s.context.actor("taker1");
    let other_trader = parse_pubkey(&other.trader_account).unwrap();
    let params = default_arm_params(s.expires_at);
    // Permission and arm for the other wallet's trader account, signed by taker0.
    let delegate = delegate_address(&s.program_id, &other_trader, params.nonce);
    let permission = permission_address(&s.wallet, &delegate);
    let ixs = vec![
        create_permission_ix(&s.wallet, &s.wallet, &delegate),
        set_permission_ix(&s.wallet, &delegate, POSITION_AUTHORITY_PERMISSION, Some(params.expires_at), Some(1)),
        arm_ix(&s.program_id, &s.wallet, &other_trader, &permission, &s.context, &params),
    ];
    s.arm_fails_with(ixs, code::TRADER_ACCOUNT, "taker1's trader account signed by taker0");
}

/// The rule must sit on the cross-margin account, not an isolated subaccount
/// of the same wallet.
#[test]
fn arm_rejects_isolated_subaccount() {
    let mut s = opened();
    let actor = s.actor.clone();
    let child = register_child_subaccount(&mut s.context, &actor);
    let params = default_arm_params(s.expires_at);
    let delegate = delegate_address(&s.program_id, &child, params.nonce);
    let permission = permission_address(&s.wallet, &delegate);
    let ixs = vec![
        create_permission_ix(&s.wallet, &s.wallet, &delegate),
        set_permission_ix(&s.wallet, &delegate, POSITION_AUTHORITY_PERMISSION, Some(params.expires_at), Some(1)),
        arm_ix(&s.program_id, &s.wallet, &child, &permission, &s.context, &params),
    ];
    s.arm_fails_with(ixs, code::NOT_CROSS_MARGIN, "isolated subaccount 1");
}

#[test]
fn arm_never_overwrites_an_armed_rule() {
    let mut s = opened();
    let params = default_arm_params(s.expires_at);
    s.arm(&params).expect("first arm");
    let before = s.rule_state().unwrap();
    let mut second = default_arm_params(s.expires_at);
    second.nonce = NONCE + 1;
    second.max_base_lots = 400;
    let ixs = s.arm_tx(&second, POSITION_AUTHORITY_PERMISSION, second.expires_at, 1);
    s.arm_fails_with(ixs, code::RULE_STILL_ARMED, "second arm while armed");
    assert_eq!(s.rule_state().unwrap(), before);
}

/// Someone sends lamports to the rule address before the first arm. A plain
/// CreateAccount would then fail for good; arm must still work.
#[test]
fn arm_works_on_a_prefunded_rule_address() {
    let mut s = opened();
    let rule = s.rule();
    // Rent-exempt for an empty account, short of the rule account's minimum,
    // so arm has to top up, allocate and assign.
    s.context.svm.airdrop(&rule, 1_000_000).unwrap();
    let params = default_arm_params(s.expires_at);
    s.arm(&params).expect("arm on a pre-funded rule address");
    assert_eq!(s.rule_state().unwrap().status, STATUS_ARMED);
    let account = s.context.svm.get_account(&rule).unwrap();
    assert_eq!(account.lamports, s.context.svm.minimum_balance_for_rent_exemption(RULE_LEN));
}

// ---------------------------------------------------------------------------
// trip

#[test]
fn trip_reduces_marks_tripped_and_second_trip_fails() {
    let mut s = armed();
    let accounts = s.trip_accounts(NONCE, "BTC");
    let trader = s.trader_account;
    let margin_before = hawkeye_margin(&mut s.context, trader);
    print_margin("before", &margin_before);
    assert!(
        (margin_before.effective_collateral_quote_lots as i128) * 10_000
            < 20_000 * margin_before.maintenance_margin_quote_lots as i128,
        "scenario must be below the threshold"
    );
    let btc_before = s.btc_lots();
    assert_eq!(btc_before, BTC_LONG_LOTS as i64);

    let tx = s.trip_succeeds(&accounts, "trip");
    assert!(tx.compute_units_consumed <= TRIP_COMPUTE_UNIT_LIMIT as u64);

    assert_eq!(s.btc_lots(), btc_before - 200, "BTC long reduced by exactly 200 lots");
    let margin_after = hawkeye_margin(&mut s.context, trader);
    print_margin("after", &margin_after);
    let lhs = margin_after.effective_collateral_quote_lots as i128
        * margin_before.maintenance_margin_quote_lots as i128;
    let rhs = margin_before.effective_collateral_quote_lots as i128
        * margin_after.maintenance_margin_quote_lots as i128;
    assert!(lhs > rhs, "buffer improved");
    assert_eq!(s.rule_state().unwrap().status, STATUS_TRIPPED);
    let permission = decode_permission(&s.context, &accounts.permission);
    assert_eq!(permission.permission, 0, "single-use permission spent");
    assert_eq!(permission.allowed_signer_actions, 0);

    let before = s.state(NONCE);
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&accounts, code::NOT_ARMED, "second trip");
    assert_eq!(s.state(NONCE), before, "a failed trip changes nothing");
}

/// The permission reaches every subaccount of the wallet (gate G9). Breaker's
/// account check is the only guard: rule of subaccount A (cross margin) with
/// the trader account of subaccount B (isolated) must fail inside Breaker.
#[test]
fn trip_rejects_rule_of_subaccount_a_with_trader_account_of_subaccount_b() {
    let mut s = armed();
    let actor = s.actor.clone();
    let child = register_child_subaccount(&mut s.context, &actor);
    let btc = s.context.market("BTC");
    let mut child_actor = actor.clone();
    child_actor.trader_account = child.to_string();
    let ix = market_order_ix(&s.context, &child_actor, &btc, Side::Bid, 50);
    send(&mut s.context, vec![ix], &actor.seed, "child opens BTC long");
    assert_eq!(hawkeye_asset(&mut s.context, child, BTC_ASSET_ID).base_lots, 50);

    let before = s.state(NONCE);
    let mut accounts = s.trip_accounts(NONCE, "BTC");
    accounts.trader_account = child;
    s.trip_rejected_before_cpi(&accounts, code::TRADER_ACCOUNT, "rule A, trader account B");
    assert_eq!(s.state(NONCE), before);
    assert_eq!(hawkeye_asset(&mut s.context, child, BTC_ASSET_ID).base_lots, 50);
}

#[test]
fn trip_rejects_wrong_orderbook_spline_permission_and_program_ids() {
    let mut s = armed();
    // A real, Phoenix-owned permission of the same wallet for another key.
    let stranger = Pubkey::new_unique();
    let seed = s.actor.seed.clone();
    let wallet = s.wallet;
    send(
        &mut s.context,
        vec![
            create_permission_ix(&wallet, &wallet, &stranger),
            set_permission_ix(&wallet, &stranger, POSITION_AUTHORITY_PERMISSION, Some(s.expires_at), Some(1)),
        ],
        &seed,
        "stranger permission",
    );
    let before = s.state(NONCE);
    let good = s.trip_accounts(NONCE, "BTC");
    let eth = s.trip_accounts(NONCE, "ETH");

    let mut a = good.clone();
    a.orderbook = eth.orderbook;
    a.spline = eth.spline;
    s.trip_rejected_before_cpi(&a, code::MARKET_ACCOUNT, "ETH orderbook and spline for a BTC rule");

    let mut a = good.clone();
    a.spline = eth.spline;
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::MARKET_ACCOUNT, "ETH spline with the BTC orderbook");

    let mut a = good.clone();
    a.permission = permission_address(&wallet, &stranger);
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::PERMISSION_ADDRESS, "permission of another delegate");

    let mut a = good.clone();
    a.phoenix = s.program_id;
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::PROGRAM_ID, "wrong Phoenix program id");

    let mut a = good.clone();
    a.hawkeye = s.program_id;
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::PROGRAM_ID, "wrong Hawkeye program id");

    let mut a = good.clone();
    a.perp_asset_map = eth.orderbook;
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::PHOENIX_ACCOUNT, "orderbook as perp asset map");

    let mut a = good.clone();
    a.delegate = stranger;
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::DELEGATE, "wrong delegate");

    let mut a = good.clone();
    std::mem::swap(&mut a.gti, &mut a.atb);
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::PHOENIX_ACCOUNT, "GTI and ATB headers swapped");

    let mut a = good.clone();
    a.atb.push(Pubkey::new_unique());
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::ACCOUNT_COUNT, "one extra trailing account");

    let mut a = good.clone();
    a.atb.clear();
    s.context.svm.expire_blockhash();
    s.trip_rejected_before_cpi(&a, code::ACCOUNT_COUNT, "ATB missing");

    assert_eq!(s.state(NONCE), before, "no failed trip changed anything");

    // The untouched account set still trips.
    s.context.svm.expire_blockhash();
    s.trip_succeeds(&good, "control trip");
}

#[test]
fn trip_rejects_buffer_above_threshold_and_changes_nothing() {
    let mut s = opened();
    let mut params = default_arm_params(s.expires_at);
    params.threshold_bps = 12_000;
    s.arm(&params).expect("arm");
    s.drop_prices();
    let trader = s.trader_account;
    let margin = hawkeye_margin(&mut s.context, trader);
    print_margin("above threshold", &margin);
    assert!(
        (margin.effective_collateral_quote_lots as i128) * 10_000
            >= 12_000 * margin.maintenance_margin_quote_lots as i128,
        "scenario must be above 1.2x"
    );
    let before = s.state(NONCE);
    let accounts = s.trip_accounts(NONCE, "BTC");
    let (err, logs) = s.trip_fails(&accounts, "above threshold");
    assert_eq!(err, custom_at(1, code::ABOVE_THRESHOLD));
    assert!(!logs_contain(&logs, &format!("Program {} invoke [2]", phoenix_id())), "no order");
    assert_eq!(s.state(NONCE), before);
}

/// The price limit leaves no bid within reach: Phoenix fills less than the
/// minimum, the whole transaction fails, the rule stays armed and the
/// permission's single action is still there (SPEC.md section 5, G3 and G5a).
#[test]
fn trip_with_minimum_fill_not_met_leaves_rule_armed_and_permission_unused() {
    let mut s = opened();
    let mut params = default_arm_params(s.expires_at);
    // Mark 99,600, best bid 99,500: a 10 bps limit (99,501) reaches no bid.
    params.max_slippage_bps = 10;
    s.arm(&params).expect("arm");
    s.drop_prices();
    let before = s.state(NONCE);
    let accounts = s.trip_accounts(NONCE, "BTC");
    let (err, logs) = s.trip_fails(&accounts, "minimum fill not met");
    assert_eq!(err, custom_at(1, 0x6002), "Phoenix OrderIocMinimumNotMet");
    assert!(logs_contain(&logs, &format!("Program {} failed", phoenix_id())));
    assert_eq!(s.state(NONCE), before);
    assert_eq!(s.rule_state().unwrap().status, STATUS_ARMED);
    let permission = decode_permission(&s.context, &accounts.permission);
    assert_eq!(permission.permission, POSITION_AUTHORITY_PERMISSION);
    assert_eq!(permission.allowed_signer_actions, 1);
}

#[test]
fn trip_rejects_expired_rule() {
    let mut s = armed();
    let before = s.state(NONCE);
    let accounts = s.trip_accounts(NONCE, "BTC");
    let expires_at = s.expires_at;
    set_unix_timestamp(&mut s.context, expires_at);
    s.trip_rejected_before_cpi(&accounts, code::EXPIRED, "at expiry");
    assert_eq!(s.state(NONCE), before);
    // Control: one second before expiry it trips.
    set_unix_timestamp(&mut s.context, expires_at - 1);
    s.context.svm.expire_blockhash();
    s.trip_succeeds(&accounts, "one second before expiry");
}

#[test]
fn trip_rejects_caller_supplied_data() {
    let mut s = armed();
    let accounts = s.trip_accounts(NONCE, "BTC");
    let mut ix = trip_ix(&s.program_id, &accounts);
    ix.data.extend_from_slice(&200u64.to_le_bytes());
    let err = s.send_tx(vec![ix], KEEPER_SEED, TRIP_COMPUTE_UNIT_LIMIT).unwrap_err().0;
    assert_eq!(err, TransactionError::InstructionError(1, InstructionError::InvalidInstructionData));
}

/// The short side: shorts in BTC and ETH, marks moved up to just under the
/// best asks (100,500 and 3,515), so buying back fills at or above mark. The
/// rule buys back 200 lots of the BTC short with Side::Bid and a limit
/// rounded down.
#[test]
fn trip_reduces_a_short() {
    let (mut context, program_id) = new_context();
    let actor = context.actor("taker0");
    let wallet = parse_pubkey(&actor.pubkey).unwrap();
    let trader_account = parse_pubkey(&actor.trader_account).unwrap();
    context.add_signer(KEEPER_SEED, 10_000_000_000);
    let start = hawkeye_margin(&mut context, trader_account);
    let withdraw = start.collateral_quote_lots as u64 - KEEP_COLLATERAL_ATOMS;
    let ix = withdraw_ix(&context, &actor, withdraw);
    send(&mut context, vec![ix], &actor.seed, "withdraw-down");
    let btc = context.market("BTC");
    let eth = context.market("ETH");
    let ix = market_order_ix(&context, &actor, &btc, Side::Ask, BTC_LONG_LOTS);
    send(&mut context, vec![ix], &actor.seed, "open-btc-short");
    let ix = market_order_ix(&context, &actor, &eth, Side::Ask, ETH_LONG_LOTS);
    send(&mut context, vec![ix], &actor.seed, "open-eth-short");
    let expires_at = unix_timestamp(&context) + RULE_TTL_SECONDS;
    let mut s = Scenario {
        context,
        program_id,
        actor,
        wallet,
        trader_account,
        expires_at,
    };
    let mut params = default_arm_params(expires_at);
    params.side = PositionSide::Short;
    s.arm(&params).expect("arm a short rule");
    s.context.move_market_price_usd("BTC", 100_400.0);
    s.context.move_market_price_usd("ETH", 3_510.0);

    let margin_before = hawkeye_margin(&mut s.context, trader_account);
    print_margin("short before", &margin_before);
    assert!(
        (margin_before.effective_collateral_quote_lots as i128) * 10_000
            < 20_000 * margin_before.maintenance_margin_quote_lots as i128,
        "short scenario must be below the threshold"
    );
    assert_eq!(s.btc_lots(), -(BTC_LONG_LOTS as i64));

    let accounts = s.trip_accounts(NONCE, "BTC");
    let tx = s.trip_succeeds(&accounts, "short trip");
    assert!(logs_contain(&tx.logs, "limit_ticks=102408"), "100,400 x 1.02 rounded down");
    assert_eq!(s.btc_lots(), -(BTC_LONG_LOTS as i64) + 200, "short reduced by 200 lots");
    let margin_after = hawkeye_margin(&mut s.context, trader_account);
    print_margin("short after", &margin_after);
    assert!(
        margin_after.effective_collateral_quote_lots as i128
            * margin_before.maintenance_margin_quote_lots as i128
            > margin_before.effective_collateral_quote_lots as i128
                * margin_after.maintenance_margin_quote_lots as i128,
        "buffer improved"
    );
    assert_eq!(s.rule_state().unwrap().status, STATUS_TRIPPED);
}

impl Scenario {
    /// A resting BTC bid of the protected trader itself.
    fn place_own_bid(&mut self, price_in_ticks: u64, base_lots: u64) {
        let market = self.context.market("BTC");
        let params = LimitOrderParams::builder()
            .trader(self.wallet)
            .trader_account(self.trader_account)
            .perp_asset_map(perp_asset_map(&self.context))
            .orderbook(parse_pubkey(&market.orderbook).unwrap())
            .spline_collection(parse_pubkey(&market.spline).unwrap())
            .global_trader_index(gti(&self.context))
            .active_trader_buffer(atb(&self.context))
            .side(Side::Bid)
            .price_in_ticks(price_in_ticks)
            .num_base_lots(base_lots)
            .self_trade_behavior(SelfTradeBehavior::CancelProvide)
            .order_flags(OrderFlags::None)
            .build()
            .unwrap();
        let ix: Instruction = create_place_limit_order_ix(params).unwrap().into();
        let seed = self.actor.seed.clone();
        send(&mut self.context, vec![ix], &seed, "own resting bid");
    }

    /// Resting BTC bid lots at one price, from the orderbook account.
    fn btc_bid_lots_at(&self, price_in_ticks: u64) -> u64 {
        let market = self.context.market("BTC");
        let data = self.context.account_data(&parse_pubkey(&market.orderbook).unwrap());
        let book = Orderbook::try_from_account_bytes(&data).unwrap();
        book.bids_tree
            .iter()
            .filter(|e| e.price_in_ticks().as_inner() == price_in_ticks)
            .map(|e| e.num_base_lots_remaining().as_inner())
            .sum()
    }
}

/// (a) The trader's own resting bid of 10 lots at 99,550 sits above the best
/// maker bid (99,500) and inside the price limit (97,608). With
/// `SelfTradeBehavior::CancelProvide` Phoenix cancels it and the trip goes on
/// (SPEC.md section 5 step 7).
#[test]
fn trip_cancels_own_resting_bid_in_the_way() {
    let mut s = armed();
    s.place_own_bid(99_550, 10);
    assert_eq!(s.btc_bid_lots_at(99_550), 10, "own bid rests");
    let maker_before = s.btc_bid_lots_at(99_500);
    assert_eq!(s.btc_lots(), BTC_LONG_LOTS as i64);
    let accounts = s.trip_accounts(NONCE, "BTC");
    s.trip_succeeds(&accounts, "trip with own bid in the way");
    assert_eq!(s.btc_bid_lots_at(99_550), 0, "own bid cancelled");
    assert_eq!(s.btc_lots(), BTC_LONG_LOTS as i64 - 200, "position shrank by 200 lots");
    assert_eq!(s.btc_bid_lots_at(99_500), maker_before - 200, "the 200 lots were filled by the maker");
    assert_eq!(s.rule_state().unwrap().status, STATUS_TRIPPED);
    let permission = decode_permission(&s.context, &accounts.permission);
    assert_eq!(permission.permission, 0, "permission used up");
    assert_eq!(permission.allowed_signer_actions, 0);
}

/// (b) An own resting bid below the price limit is never reached by the
/// order and stays as it was.
#[test]
fn trip_leaves_own_bid_outside_the_price_limit() {
    let mut s = armed();
    s.place_own_bid(97_000, 10);
    assert_eq!(s.btc_bid_lots_at(97_000), 10);
    let accounts = s.trip_accounts(NONCE, "BTC");
    let tx = s.trip_succeeds(&accounts, "trip with own bid below the limit");
    assert!(logs_contain(&tx.logs, "limit_ticks=97608"));
    assert_eq!(s.btc_bid_lots_at(97_000), 10, "own bid outside the limit untouched");
    assert_eq!(s.btc_lots(), BTC_LONG_LOTS as i64 - 200);
    assert_eq!(s.rule_state().unwrap().status, STATUS_TRIPPED);
}

/// A long rule on an account whose BTC position is short: no order.
#[test]
fn trip_rejects_position_on_the_other_side() {
    let mut s = opened();
    let mut params = default_arm_params(s.expires_at);
    params.side = PositionSide::Short;
    s.arm(&params).expect("arm a short rule on a long position");
    s.drop_prices();
    let before = s.state(NONCE);
    let accounts = s.trip_accounts(NONCE, "BTC");
    let (err, logs) = s.trip_fails(&accounts, "short rule, long position");
    assert_eq!(err, custom_at(1, code::NO_POSITION_ON_SIDE));
    assert!(!logs_contain(&logs, &format!("Program {} invoke [2]", phoenix_id())), "no order");
    assert_eq!(s.state(NONCE), before);
}

// ---------------------------------------------------------------------------
// disarm, revoke, re-arm

fn disarm_and_revoke(s: &mut Scenario, nonce: u64) -> Vec<String> {
    let delegate = s.delegate(nonce);
    let ixs = vec![
        disarm_ix(&s.program_id, &s.wallet, &s.trader_account, &s.wallet),
        set_permission_ix(&s.wallet, &delegate, 0, None, None),
    ];
    let seed = s.actor.seed.clone();
    send(&mut s.context, ixs, &seed, "disarm + revoke")
}

#[test]
fn disarm_plus_revoke_then_trip_fails() {
    let mut s = armed();
    let rule = s.rule();
    let rule_lamports = s.context.svm.get_account(&rule).unwrap().lamports;
    let wallet_before = s.context.svm.get_account(&s.wallet).unwrap().lamports;
    let logs = disarm_and_revoke(&mut s, NONCE);
    print_logs("disarm + revoke", &logs);
    assert!(s.rule_state().is_none(), "rule account closed");
    let wallet_after = s.context.svm.get_account(&s.wallet).unwrap().lamports;
    assert!(wallet_after >= wallet_before + rule_lamports - 10_000, "rent back to the wallet (minus fees)");
    let permission = decode_permission(&s.context, &s.permission(NONCE));
    assert_eq!(permission.permission, 0);

    let before = s.state(NONCE);
    let accounts = s.trip_accounts(NONCE, "BTC");
    s.trip_rejected_before_cpi(&accounts, code::RULE_ADDRESS, "trip after disarm");
    assert_eq!(s.state(NONCE), before);
}

/// The web app shows the Phoenix permission as granted, used up, revoked or
/// expired (SPEC.md section 8). Revoking with SetPermission(0, None, None)
/// leaves the permission account exactly as a trip does: bits 0 and no
/// action left. The account alone cannot tell them apart; the app uses the
/// rule (tripped means used up, closed means revoked).
#[test]
fn revoke_and_trip_leave_different_permission_states() {
    let mut s = armed();
    let granted = decode_permission(&s.context, &s.permission(NONCE));
    assert_eq!((granted.permission, granted.allowed_signer_actions), (1 << 13, 1), "granted");
    disarm_and_revoke(&mut s, NONCE);
    let revoked = decode_permission(&s.context, &s.permission(NONCE));
    assert_eq!((revoked.permission, revoked.allowed_signer_actions), (0, 0), "revoked: bits cleared, action count 0");
    assert!(s.rule_state().is_none(), "revoked: rule closed");

    let mut t = armed();
    let accounts = t.trip_accounts(NONCE, "BTC");
    t.trip_succeeds(&accounts, "trip for permission state");
    let used = decode_permission(&t.context, &t.permission(NONCE));
    assert_eq!((used.permission, used.allowed_signer_actions), (0, 0), "used up: bits cleared, no action left");
    assert_eq!(t.rule_state().unwrap().status, STATUS_TRIPPED, "used up: rule kept, tripped");
}

#[test]
fn disarm_requires_the_rule_authority() {
    let mut s = armed();
    let other = s.context.actor("taker1");
    let other_wallet = parse_pubkey(&other.pubkey).unwrap();
    let ix = disarm_ix(&s.program_id, &other_wallet, &s.trader_account, &s.wallet);
    let err = s.send_tx(vec![ix], &other.seed, 200_000).unwrap_err().0;
    assert_eq!(err, custom_at(1, code::WRONG_AUTHORITY));
    assert_eq!(s.rule_state().unwrap().status, STATUS_ARMED);
    let ix = disarm_ix(&s.program_id, &s.wallet, &s.trader_account, &other_wallet);
    let seed = s.actor.seed.clone();
    let err = s.send_tx(vec![ix], &seed, 200_000).unwrap_err().0;
    assert_eq!(err, custom_at(1, code::WRONG_RENT_RECIPIENT));
    assert_eq!(s.rule_state().unwrap().status, STATUS_ARMED);
}

/// Re-arming after disarm uses a new nonce, so a new delegate. The old
/// delegate (and its permission) has no rule any more.
#[test]
fn rearm_with_new_nonce_works_and_old_delegate_has_no_rule() {
    let mut s = armed();
    disarm_and_revoke(&mut s, NONCE);
    let new_nonce = NONCE + 1;
    let mut params = default_arm_params(s.expires_at);
    params.nonce = new_nonce;
    s.arm(&params).expect("re-arm with a new nonce");
    let rule = s.rule_state().unwrap();
    assert_eq!(rule.nonce, new_nonce);
    assert_eq!(rule.status, STATUS_ARMED);
    assert_ne!(s.delegate(new_nonce), s.delegate(NONCE));

    let before = s.state(new_nonce);
    let old = s.trip_accounts(NONCE, "BTC");
    s.trip_rejected_before_cpi(&old, code::DELEGATE, "old delegate and permission");
    assert_eq!(s.state(new_nonce), before);

    s.context.svm.expire_blockhash();
    let new = s.trip_accounts(new_nonce, "BTC");
    s.trip_succeeds(&new, "trip with the new delegate");
    assert_eq!(s.rule_state().unwrap().status, STATUS_TRIPPED);
}

/// A tripped rule may be replaced by a new arming.
#[test]
fn rearm_replaces_a_tripped_rule() {
    let mut s = armed();
    let accounts = s.trip_accounts(NONCE, "BTC");
    s.trip_succeeds(&accounts, "trip");
    let mut params = default_arm_params(s.expires_at);
    params.nonce = NONCE + 1;
    s.arm(&params).expect("re-arm over a tripped rule");
    let rule = s.rule_state().unwrap();
    assert_eq!(rule.status, STATUS_ARMED);
    assert_eq!(rule.nonce, NONCE + 1);
}

// ---------------------------------------------------------------------------
// Cost (SPEC.md section 7, open question 5 in 00-start-hier.md)

#[test]
fn trip_cost_compute_units_accounts_and_size() {
    let mut s = armed();
    let units = s.trip_cost("two positions");
    assert!(units <= TRIP_COMPUTE_UNIT_LIMIT as u64);
}

/// REVIEW-programm.md S1: the Hawkeye margin reads were expected to cost more
/// with every open position. Same rule and drop as above, plus a SOL long.
#[test]
fn trip_cost_with_three_open_positions() {
    let mut s = opened();
    let sol = s.context.market("SOL");
    let ix = market_order_ix(&s.context, &s.actor, &sol, Side::Bid, SOL_LONG_LOTS);
    let seed = s.actor.seed.clone();
    send(&mut s.context, vec![ix], &seed, "open-sol-long");
    let trader = s.trader_account;
    assert_eq!(hawkeye_asset(&mut s.context, trader, SOL_ASSET_ID).base_lots, SOL_LONG_LOTS as i64);
    let params = default_arm_params(s.expires_at);
    s.arm(&params).expect("arm should succeed");
    s.drop_prices();
    let units = s.trip_cost("three positions");
    assert!(units <= TRIP_COMPUTE_UNIT_LIMIT as u64);
}

/// The arm transaction as the web app sends it: CreatePermission,
/// SetPermission, arm. The app sets no compute budget instruction, so the
/// runtime's default applies: 200,000 CU per instruction. The tightest case is
/// a re-arm with an existing permission (two instructions, 400,000).
#[test]
fn arm_cost_compute_units() {
    let mut s = opened();
    let params = default_arm_params(s.expires_at);
    let ixs = s.arm_tx(&params, POSITION_AUTHORITY_PERMISSION, params.expires_at, 1);
    let seed = s.actor.seed.clone();
    let tx = s.send_tx(ixs, &seed, 1_400_000).expect("arm should succeed");
    println!("COST arm (create permission, set permission, arm): compute_units={}", tx.compute_units_consumed);
    assert!(tx.compute_units_consumed <= 400_000);
}

impl Scenario {
    /// Trips the default rule and prints compute units, account keys and
    /// transaction size.
    fn trip_cost(&mut self, label: &str) -> u64 {
        let accounts = self.trip_accounts(NONCE, "BTC");
        let ix = trip_ix(&self.program_id, &accounts);
        let keeper = self.context.signer_pubkey(KEEPER_SEED);
        let message = solana_message::Message::new(
            &with_compute_budget(TRIP_COMPUTE_UNIT_LIMIT, vec![ix]),
            Some(&keeper),
        );
        let signatures = message.header.num_required_signatures as usize;
        let size = 1 + 64 * signatures + message.serialize().len();
        let tx = self.trip_succeeds(&accounts, label);
        println!(
            "COST trip ({label}): compute_units={} limit={} account_keys={} signatures={} tx_bytes={} (max 1232)",
            tx.compute_units_consumed,
            TRIP_COMPUTE_UNIT_LIMIT,
            message.account_keys.len(),
            signatures,
            size
        );
        assert!(size <= 1232);
        tx.compute_units_consumed
    }
}
