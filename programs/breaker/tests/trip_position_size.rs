//! Two real trips against the mainnet Phoenix, Hawkeye and Ember programs in
//! LiteSVM, default build (REPORT-H13 task 3). No mocks, no stubbed CPI.
//!
//! a) The position is smaller than the rule's maximum but at least the
//!    minimum: min 160, max 200 lots, BTC long of 180 lots. Breaker orders
//!    min(max, position) = 180 lots; the position ends flat.
//! b) The position is smaller than the minimum: BTC long of 150 lots with
//!    min 160. Breaker stops with 7044 POSITION_BELOW_MIN after reading the
//!    margin and the asset from Hawkeye, before any Phoenix order.
//!
//! Same setup as `program.rs` (taker0, collateral cut to 560 USDC, BTC and
//! ETH longs, prices dropped to 99,600 and 3,490), with the BTC size of each
//! case. The threshold is test setup, not an assertion: 5.0x. With the
//! smaller BTC position the buffer after the drop is about 3.8x (150 lots,
//! measured in the first run), above the 2.0x of the other trip tests, which
//! would stop the trip at 7042 before the position check. `arm` accepts any
//! threshold above 10,000 bps. Each test first checks the account is below it.
//!
//! PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 \
//! cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture

mod support;

use breaker::arm::{ArmParams, POSITION_AUTHORITY_PERMISSION};
use breaker::errors::code;
use breaker::rule::{RULE_LEN, Rule, STATUS_ARMED, STATUS_TRIPPED};
use phoenix_rise::ix::constants::{PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_LOG_AUTHORITY};
use phoenix_rise::ix::types::Side;
use phoenix_rise_litesvm_test::{FixtureActor, SdkLocalnetContext, parse_pubkey};
use solana_pubkey::Pubkey;
use solana_transaction_error::TransactionError;
use support::*;

const MIN_LOTS: u64 = 160;
const MAX_LOTS: u64 = 200;
const THRESHOLD_BPS: u32 = 50_000;

struct Case {
    context: SdkLocalnetContext,
    program_id: Pubkey,
    actor: FixtureActor,
    wallet: Pubkey,
    trader_account: Pubkey,
}

impl Case {
    /// taker0 with a BTC long of `btc_lots` and the usual ETH long, a rule
    /// with min 160 and max 200 lots armed, prices dropped.
    fn armed(btc_lots: u64) -> Self {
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
        let ix = market_order_ix(&context, &actor, &btc, Side::Bid, btc_lots);
        send(&mut context, vec![ix], &actor.seed, "open-btc-long");
        let ix = market_order_ix(&context, &actor, &eth, Side::Bid, ETH_LONG_LOTS);
        send(&mut context, vec![ix], &actor.seed, "open-eth-long");

        let expires_at = unix_timestamp(&context) + RULE_TTL_SECONDS;
        let params = ArmParams {
            min_base_lots: MIN_LOTS,
            max_base_lots: MAX_LOTS,
            threshold_bps: THRESHOLD_BPS,
            ..default_arm_params(expires_at)
        };
        let mut case = Self { context, program_id, actor, wallet, trader_account };
        case.arm(&params);
        case.context.move_market_price_usd("BTC", BTC_PRICE_AFTER_DROP);
        case.context.move_market_price_usd("ETH", ETH_PRICE_AFTER_DROP);
        case
    }

    fn delegate(&self) -> Pubkey {
        delegate_address(&self.program_id, &self.trader_account, NONCE)
    }

    fn permission(&self) -> Pubkey {
        permission_address(&self.wallet, &self.delegate())
    }

    fn rule(&self) -> Pubkey {
        rule_address(&self.program_id, &self.trader_account)
    }

    /// The web app's arm transaction, as in `program.rs`.
    fn arm(&mut self, params: &ArmParams) {
        let delegate = self.delegate();
        let permission = self.permission();
        let ixs = vec![
            create_permission_ix(&self.wallet, &self.wallet, &delegate),
            set_permission_ix(&self.wallet, &delegate, POSITION_AUTHORITY_PERMISSION, Some(params.expires_at), Some(1)),
            arm_ix(&self.program_id, &self.wallet, &self.trader_account, &permission, &self.context, params),
        ];
        let seed = self.actor.seed.clone();
        if let Err(failed) = self.context.try_send_instructions_with_metadata(with_compute_budget(1_400_000, ixs), &seed) {
            print_logs("arm (FAILED)", &failed.meta.logs);
            panic!("arm failed: {:?}", failed.err);
        }
        assert_eq!(self.rule_state().status, STATUS_ARMED);
    }

    fn trip_accounts(&self) -> TripAccounts {
        let m = self.context.market("BTC");
        TripAccounts {
            rule: self.rule(),
            phoenix: phoenix_id(),
            hawkeye: hawkeye_id(),
            log_authority: key(PHOENIX_LOG_AUTHORITY.to_bytes()),
            global_config: key(PHOENIX_GLOBAL_CONFIGURATION.to_bytes()),
            delegate: self.delegate(),
            permission: self.permission(),
            trader_account: self.trader_account,
            perp_asset_map: perp_asset_map(&self.context),
            orderbook: parse_pubkey(&m.orderbook).unwrap(),
            spline: parse_pubkey(&m.spline).unwrap(),
            gti: gti(&self.context),
            atb: atb(&self.context),
        }
    }

    /// Sent the way the keeper will: 300,000 CU limit first, keeper pays.
    fn trip(&mut self) -> Result<Vec<String>, (TransactionError, Vec<String>)> {
        let ix = trip_ix(&self.program_id, &self.trip_accounts());
        self.context
            .try_send_instructions_with_metadata(with_compute_budget(TRIP_COMPUTE_UNIT_LIMIT, vec![ix]), KEEPER_SEED)
            .map(|tx| tx.logs)
            .map_err(|failed| (failed.err, failed.meta.logs))
    }

    fn rule_state(&self) -> Rule {
        let account = self.context.svm.get_account(&self.rule()).expect("rule account");
        assert_eq!(account.owner, self.program_id);
        assert_eq!(account.data.len(), RULE_LEN);
        Rule::decode(&account.data).expect("rule decodes")
    }

    fn btc_lots(&mut self) -> i64 {
        let trader = self.trader_account;
        hawkeye_asset(&mut self.context, trader, BTC_ASSET_ID).base_lots
    }

    fn raw(&self, k: &Pubkey) -> Option<(u64, Vec<u8>)> {
        self.context.svm.get_account(k).map(|a| (a.lamports, a.data))
    }

    /// Precondition: EC / MM below the rule's threshold, so `trip` gets past
    /// step 4 (7042) to the position check.
    fn assert_below_threshold(&mut self, label: &str) {
        let trader = self.trader_account;
        let margin = hawkeye_margin(&mut self.context, trader);
        print_margin(label, &margin);
        assert!(
            (margin.effective_collateral_quote_lots as i128) * 10_000
                < THRESHOLD_BPS as i128 * margin.maintenance_margin_quote_lots as i128,
            "{label}: the account must be below {THRESHOLD_BPS} bps"
        );
    }
}

/// a) Position 180 lots, rule min 160 / max 200: the trip sells 180, the
/// position is flat, the rule is tripped and the permission is spent.
#[test]
fn trip_sells_the_whole_position_when_it_is_below_the_maximum() {
    let mut c = Case::armed(180);
    assert_eq!(c.btc_lots(), 180, "BTC long of 180 lots");
    c.assert_below_threshold("a) before");
    let trader = c.trader_account;
    let before = hawkeye_margin(&mut c.context, trader);

    let logs = match c.trip() {
        Ok(logs) => logs,
        Err((err, logs)) => {
            print_logs("a) trip (FAILED)", &logs);
            panic!("a) trip failed: {err:?}");
        }
    };
    print_logs("a) trip", &logs);
    assert!(logs_contain(&logs, "base_lots=180 "), "a) Breaker read a position of 180 lots");
    assert!(logs_contain(&logs, "order_lots=180 "), "a) Breaker ordered min(200, 180) = 180 lots");
    assert!(logs_contain(&logs, "min_fill=160 "), "a) minimum fill 160 lots");
    // Positive control for case b's "no Phoenix order": here the order is a Phoenix CPI.
    assert!(logs_contain(&logs, &format!("Program {} invoke [2]", phoenix_id())), "a) Phoenix order placed");

    assert_eq!(c.btc_lots(), 0, "a) 180 lots sold, position flat");
    let after = hawkeye_margin(&mut c.context, trader);
    print_margin("a) after", &after);
    let lhs = after.effective_collateral_quote_lots as i128 * before.maintenance_margin_quote_lots as i128;
    let rhs = before.effective_collateral_quote_lots as i128 * after.maintenance_margin_quote_lots as i128;
    assert!(lhs > rhs, "a) buffer improved");
    assert_eq!(c.rule_state().status, STATUS_TRIPPED, "a) rule tripped");
    let permission = decode_permission(&c.context, &c.permission());
    assert_eq!(permission.permission, 0, "a) permission spent");
    assert_eq!(permission.allowed_signer_actions, 0, "a) no action left");
}

/// b) Position 150 lots, rule min 160: 7044 POSITION_BELOW_MIN, no order, and
/// rule, position and permission are unchanged.
#[test]
fn trip_rejects_a_position_below_the_minimum_and_changes_nothing() {
    let mut c = Case::armed(150);
    assert_eq!(c.btc_lots(), 150, "BTC long of 150 lots");
    c.assert_below_threshold("b) before");
    let (rule, permission, trader) = (c.rule(), c.permission(), c.trader_account);
    let raw_before = (c.raw(&rule), c.raw(&permission), c.raw(&trader));

    let (err, logs) = match c.trip() {
        Ok(logs) => {
            print_logs("b) trip (unexpected success)", &logs);
            panic!("b) trip was expected to fail");
        }
        Err(e) => e,
    };
    print_logs("b) trip", &logs);
    println!("RESULT b): {err:?}");
    assert_eq!(err, custom_at(1, code::POSITION_BELOW_MIN), "b) 7044");
    assert!(logs_contain(&logs, &format!("breaker: error {}", code::POSITION_BELOW_MIN)), "b) Breaker's own error");
    // Hawkeye is read before the check (margin, asset); Phoenix is never called.
    assert!(!logs_contain(&logs, &format!("Program {} invoke [2]", phoenix_id())), "b) no Phoenix order");

    assert_eq!((c.raw(&rule), c.raw(&permission), c.raw(&trader)), raw_before, "b) rule, permission and trader account bytes unchanged");
    assert_eq!(c.rule_state().status, STATUS_ARMED, "b) rule still armed");
    assert_eq!(c.btc_lots(), 150, "b) position unchanged");
    let p = decode_permission(&c.context, &permission);
    assert_eq!(p.permission, POSITION_AUTHORITY_PERMISSION, "b) permission unchanged");
    assert_eq!(p.allowed_signer_actions, 1, "b) the one action is still there");
}
