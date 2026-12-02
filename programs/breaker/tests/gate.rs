//! Gate tests (GATE-TEST.md). Real mainnet Phoenix, Hawkeye and Ember
//! binaries in LiteSVM, no mocks. Run with:
//!
//! PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 \
//! cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture

use std::path::PathBuf;

use borsh::{BorshSerialize, to_vec};
use breaker::trip_probe::{DELEGATE_SEED, ProbePrice, TripProbeParams, probe_error};
use phoenix_rise::accounts::owned::{Permission, Trader};
use phoenix_rise::ix::HAWKEYE_PROGRAM_ID;
use phoenix_rise::ix::constants::{
    PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_LOG_AUTHORITY, PHOENIX_PROGRAM_ID, compute_discriminant,
};
use phoenix_rise::ix::hawkeye::{
    HawkeyeReturnData, HawkeyeTraderViewAccounts, ViewAssetReturn, ViewMarginReturn,
    create_hawkeye_view_margin_for_asset_ix, create_hawkeye_view_margin_ix,
    decode_hawkeye_return_data,
};
use phoenix_rise::ix::market_order::{MarketOrderParams, create_place_market_order_ix};
use phoenix_rise::ix::types::{OrderFlags, SelfTradeBehavior, Side};
use phoenix_rise::ix::withdraw_funds::{WithdrawFundsParams, create_withdraw_funds_ix};
use phoenix_rise_litesvm_test::{
    FixtureActor, FixtureMarket, PHOENIX_REPO_ROOT_ENV, SdkLocalnetContext, SdkLocalnetProgram,
    default_sdk_localnet_fixture, find_sdk_localnet_program_paths, parse_pubkey, parse_pubkeys,
    sdk_localnet_vm_required,
};
use solana_compute_budget_interface::ComputeBudgetInstruction;
use solana_instruction::{AccountMeta, Instruction};
use solana_instruction::error::InstructionError;
use solana_pubkey::Pubkey;
use solana_transaction_error::TransactionError;

const PROGRAM_ENV: &str = "BREAKER_SO";
const POSITION_AUTHORITY_PERMISSION: u64 = 1 << 13;
const SYSTEM_PROGRAM_ID: Pubkey = Pubkey::new_from_array([0; 32]);
const COMPUTE_UNIT_LIMIT: u32 = 1_400_000;

/// Collateral the test trader keeps after withdrawing (quote atoms, 6 decimals).
const KEEP_COLLATERAL_ATOMS: u64 = 560_000_000;
const BTC_LONG_LOTS: u64 = 500; // 0.05 BTC
const ETH_LONG_LOTS: u64 = 1_000; // 1 ETH
// Just above the best fixture bids (99,500 and 3,485), so a sell fills at or
// below mark, never above it.
const BTC_PRICE_AFTER_DROP: f64 = 99_600.0;
const ETH_PRICE_AFTER_DROP: f64 = 3_490.0;
/// Test threshold: effective collateral / maintenance margin < 2.0.
const TEST_THRESHOLD_BPS: i128 = 20_000;
const BTC_ASSET_ID: u32 = 0;
const ETH_ASSET_ID: u32 = 1;
const TRIP_LOTS: u64 = 200; // 0.02 BTC
const NONCE: u64 = 7;
const PERMISSION_TTL_SECONDS: i64 = 3_600;
/// Phoenix `OrderIocMinimumNotMet`, seen as custom error 0x6002.
const PHOENIX_IOC_MINIMUM_NOT_MET: u32 = 0x6002;
/// Phoenix `OrderReduceOnlyIncreaseExposure`, custom error 0x600c.
const PHOENIX_REDUCE_ONLY_INCREASE_EXPOSURE: u32 = 0x600c;
/// Cross margin per `rust/ix/src/register_trader.rs:68` (isolated: 1).
const CROSS_MARGIN_MAX_POSITIONS: u32 = 128;

// ---------------------------------------------------------------------------
// Context

fn find_program_path() -> Option<PathBuf> {
    if let Ok(path) = std::env::var(PROGRAM_ENV) {
        let path = PathBuf::from(path);
        if path.exists() {
            return Some(path);
        }
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let mut roots = vec![
        manifest_dir.clone(),
        manifest_dir.join("../.."),
        std::env::current_dir().unwrap_or_else(|_| manifest_dir.clone()),
    ];
    if let Ok(root) = std::env::var(PHOENIX_REPO_ROOT_ENV) {
        roots.push(PathBuf::from(root));
    }
    roots.into_iter().find_map(|root| {
        [
            root.join("target/deploy/breaker.so"),
            root.join("programs/breaker/target/deploy/breaker.so"),
        ]
        .into_iter()
        .find(|p| p.exists())
    })
}

/// Fresh LiteSVM context with mainnet Phoenix programs and the Breaker program.
/// Panics instead of skipping, so a missing binary can never look like a pass.
fn new_context() -> (SdkLocalnetContext, Pubkey) {
    let program_paths = find_sdk_localnet_program_paths()
        .expect("Phoenix program binaries missing; set PHOENIX_MAINNET_BPF_PROGRAMS=1");
    assert!(
        sdk_localnet_vm_required(),
        "run with RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 so nothing is skipped"
    );
    let program_path =
        find_program_path().expect("breaker.so missing; run cargo build-sbf for programs/breaker");
    let program_id = Pubkey::new_from_array(breaker::ID);
    let fixture = default_sdk_localnet_fixture().expect("fixture should deserialize");
    let mut context = SdkLocalnetContext::new_with_programs(
        fixture,
        program_paths,
        [SdkLocalnetProgram::new(program_id, program_path)],
    );
    context.execute_setup();
    context.svm.warp_to_slot(200);
    context.send_fixture_transaction("oracleSetPrices");
    context.send_fixture_transaction("splineUpdatePrices");
    (context, program_id)
}

fn key(bytes: [u8; 32]) -> Pubkey {
    Pubkey::new_from_array(bytes)
}

fn phoenix_id() -> Pubkey {
    key(PHOENIX_PROGRAM_ID.to_bytes())
}

fn hawkeye_id() -> Pubkey {
    key(HAWKEYE_PROGRAM_ID.to_bytes())
}

fn gti(context: &SdkLocalnetContext) -> Vec<Pubkey> {
    parse_pubkeys(&context.fixture.addresses.global_trader_index)
}

fn atb(context: &SdkLocalnetContext) -> Vec<Pubkey> {
    parse_pubkeys(&context.fixture.addresses.active_trader_buffer)
}

fn perp_asset_map(context: &SdkLocalnetContext) -> Pubkey {
    parse_pubkey(&context.fixture.addresses.perp_asset_map).unwrap()
}

fn with_compute_budget(mut instructions: Vec<Instruction>) -> Vec<Instruction> {
    instructions.insert(
        0,
        ComputeBudgetInstruction::set_compute_unit_limit(COMPUTE_UNIT_LIMIT),
    );
    instructions
}

fn print_logs(label: &str, logs: &[String]) {
    println!("\n=== {label} ===");
    for log in logs {
        println!("{log}");
    }
}

/// Send with a compute budget instruction; panic with logs on failure.
fn send(
    context: &mut SdkLocalnetContext,
    instructions: Vec<Instruction>,
    fee_payer_seed: &str,
    label: &str,
) -> Vec<String> {
    let tx = context.send_instructions_with_metadata(
        with_compute_budget(instructions),
        fee_payer_seed,
        label,
    );
    tx.logs
}

// ---------------------------------------------------------------------------
// Phoenix instructions used by the scenario

fn market_order_ix(
    context: &SdkLocalnetContext,
    actor: &FixtureActor,
    market: &FixtureMarket,
    side: Side,
    base_lots: u64,
    flags: OrderFlags,
) -> Instruction {
    let params = MarketOrderParams::builder()
        .trader(parse_pubkey(&actor.pubkey).unwrap())
        .trader_account(parse_pubkey(&actor.trader_account).unwrap())
        .perp_asset_map(perp_asset_map(context))
        .orderbook(parse_pubkey(&market.orderbook).unwrap())
        .spline_collection(parse_pubkey(&market.spline).unwrap())
        .global_trader_index(gti(context))
        .active_trader_buffer(atb(context))
        .side(side)
        .num_base_lots(base_lots)
        .min_base_lots_to_fill(base_lots)
        .min_quote_lots_to_fill(1)
        .self_trade_behavior(SelfTradeBehavior::CancelProvide)
        .order_flags(flags)
        .build()
        .unwrap();
    create_place_market_order_ix(params).unwrap().into()
}

fn withdraw_ix(context: &SdkLocalnetContext, actor: &FixtureActor, amount: u64) -> Instruction {
    let params = WithdrawFundsParams::builder()
        .trader(parse_pubkey(&actor.pubkey).unwrap())
        .trader_account(parse_pubkey(&actor.trader_account).unwrap())
        .perp_asset_map(perp_asset_map(context))
        .global_vault(parse_pubkey(&context.fixture.addresses.global_vault).unwrap())
        .trader_token_account(parse_pubkey(&actor.phoenix_token_account).unwrap())
        .global_trader_index(gti(context))
        .active_trader_buffer(atb(context))
        .withdraw_queue(parse_pubkey(&context.fixture.addresses.withdraw_queue).unwrap())
        .amount(amount)
        .build()
        .unwrap();
    create_withdraw_funds_ix(params).unwrap().into()
}

/// Hand-built like `programs/trader-onboarder/tests/trader_onboarder.rs:599`.
fn create_permission_ix(payer: &Pubkey, authority: &Pubkey, user: &Pubkey) -> Instruction {
    Instruction {
        program_id: phoenix_id(),
        accounts: vec![
            AccountMeta::new_readonly(phoenix_id(), false),
            AccountMeta::new_readonly(key(PHOENIX_LOG_AUTHORITY.to_bytes()), false),
            AccountMeta::new(*payer, true),
            AccountMeta::new(permission_address(authority, user), false),
            AccountMeta::new_readonly(*authority, false),
            AccountMeta::new_readonly(*user, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data: compute_discriminant("global:create_permission").to_vec(),
    }
}

/// Hand-built like `programs/trader-onboarder/tests/trader_onboarder.rs:619`,
/// with an expiry.
fn set_permission_ix(
    authority: &Pubkey,
    user: &Pubkey,
    permission: u64,
    expires_at_timestamp: Option<i64>,
    allowed_signer_actions: Option<i64>,
) -> Instruction {
    #[derive(BorshSerialize)]
    struct SetPermissionData {
        permission: u64,
        expires_at_timestamp: Option<i64>,
        allowed_signer_actions: Option<i64>,
    }
    let mut data = compute_discriminant("global:set_permission").to_vec();
    data.extend_from_slice(
        &to_vec(&SetPermissionData {
            permission,
            expires_at_timestamp,
            allowed_signer_actions,
        })
        .unwrap(),
    );
    Instruction {
        program_id: phoenix_id(),
        accounts: vec![
            AccountMeta::new_readonly(phoenix_id(), false),
            AccountMeta::new_readonly(key(PHOENIX_LOG_AUTHORITY.to_bytes()), false),
            AccountMeta::new(permission_address(authority, user), false),
            AccountMeta::new_readonly(*authority, true),
            AccountMeta::new_readonly(*user, false),
        ],
        data,
    }
}

fn permission_address(authority: &Pubkey, user: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[b"permission", authority.as_ref(), user.as_ref()],
        &phoenix_id(),
    )
    .0
}

fn delegate_address(program_id: &Pubkey, trader_account: &Pubkey, nonce: u64) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[DELEGATE_SEED, trader_account.as_ref(), &nonce.to_le_bytes()],
        program_id,
    )
}

// ---------------------------------------------------------------------------
// Hawkeye reads from outside the program (independent of trip_probe)

fn view_accounts(context: &SdkLocalnetContext, trader_account: Pubkey) -> HawkeyeTraderViewAccounts {
    HawkeyeTraderViewAccounts {
        phoenix_program_id: *PHOENIX_PROGRAM_ID,
        global_config: *PHOENIX_GLOBAL_CONFIGURATION,
        global_trader_index: gti(context),
        active_trader_buffer: atb(context),
        perp_asset_map: perp_asset_map(context),
        trader: trader_account,
    }
}

fn hawkeye_margin(context: &mut SdkLocalnetContext, trader_account: Pubkey) -> ViewMarginReturn {
    let ix = create_hawkeye_view_margin_ix(view_accounts(context, trader_account)).into();
    let tx = context.send_instructions_with_metadata(
        with_compute_budget(vec![ix]),
        "payer",
        "hawkeye-view-margin",
    );
    match decode_hawkeye_return_data(&tx.return_data.data).expect("decode Hawkeye margin") {
        HawkeyeReturnData::Margin(margin) => margin,
        _ => panic!("expected Hawkeye margin return"),
    }
}

fn hawkeye_asset(
    context: &mut SdkLocalnetContext,
    trader_account: Pubkey,
    asset_id: u32,
) -> ViewAssetReturn {
    let ix =
        create_hawkeye_view_margin_for_asset_ix(view_accounts(context, trader_account), asset_id)
            .into();
    let tx = context.send_instructions_with_metadata(
        with_compute_budget(vec![ix]),
        "payer",
        "hawkeye-view-asset",
    );
    match decode_hawkeye_return_data(&tx.return_data.data).expect("decode Hawkeye asset") {
        HawkeyeReturnData::Asset(asset) => asset,
        _ => panic!("expected Hawkeye asset return"),
    }
}

fn print_margin(label: &str, margin: &ViewMarginReturn) {
    println!(
        "[{label}] collateral={} ec={} im={} mm={} ec/mm={:.4} risk_tier={} liquidatable={}",
        margin.collateral_quote_lots,
        margin.effective_collateral_quote_lots,
        margin.initial_margin_quote_lots,
        margin.maintenance_margin_quote_lots,
        margin.effective_collateral_quote_lots as f64 / margin.maintenance_margin_quote_lots as f64,
        margin.risk_tier,
        margin.is_liquidatable
    );
}

/// `ec1 / mm1 > ec0 / mm0`, cross-multiplied, like the program.
fn buffer_improved(before: &ViewMarginReturn, after: &ViewMarginReturn) -> bool {
    let ec0 = before.effective_collateral_quote_lots as i128;
    let mm0 = before.maintenance_margin_quote_lots as i128;
    let ec1 = after.effective_collateral_quote_lots as i128;
    let mm1 = after.maintenance_margin_quote_lots as i128;
    ec1 * mm0 > ec0 * mm1
}

fn decode_trader(context: &SdkLocalnetContext, trader_account: &Pubkey) -> Trader {
    Trader::try_from_account_bytes(&context.account_data(trader_account))
        .expect("trader account should decode")
}

fn decode_permission(context: &SdkLocalnetContext, permission: &Pubkey) -> Permission {
    Permission::try_from_account_bytes(&context.account_data(permission))
        .expect("permission account should decode")
}

fn unix_timestamp(context: &SdkLocalnetContext) -> i64 {
    let clock: solana_clock::Clock = context.svm.get_sysvar();
    clock.unix_timestamp
}

// ---------------------------------------------------------------------------
// Scenario

struct Scenario {
    context: SdkLocalnetContext,
    program_id: Pubkey,
    actor: FixtureActor,
    wallet: Pubkey,
    trader_account: Pubkey,
    delegate: Pubkey,
    delegate_bump: u8,
    permission: Pubkey,
    permission_expires_at: i64,
}

const KEEPER_SEED: &str = "breaker-keeper";

/// Trader `taker0` with a small cross-margin account, longs in BTC and ETH,
/// a single-use permission for the delegate PDA, and prices moved down until
/// the account is below the test threshold but above initial margin.
fn scenario() -> Scenario {
    let (mut context, program_id) = new_context();
    let actor = context.actor("taker0");
    let wallet = parse_pubkey(&actor.pubkey).unwrap();
    let trader_account = parse_pubkey(&actor.trader_account).unwrap();
    context.add_signer(KEEPER_SEED, 10_000_000_000);

    // Leave a small cross-margin account.
    let start = hawkeye_margin(&mut context, trader_account);
    let withdraw = start.collateral_quote_lots as u64 - KEEP_COLLATERAL_ATOMS;
    let ix = withdraw_ix(&context, &actor, withdraw);
    send(&mut context, vec![ix], &actor.seed, "withdraw-down");

    // Two longs in two markets on the same (cross-margin) trader account.
    let btc = context.market("BTC");
    let eth = context.market("ETH");
    let ix = market_order_ix(&context, &actor, &btc, Side::Bid, BTC_LONG_LOTS, OrderFlags::None);
    send(&mut context, vec![ix], &actor.seed, "open-btc-long");
    let ix = market_order_ix(&context, &actor, &eth, Side::Bid, ETH_LONG_LOTS, OrderFlags::None);
    send(&mut context, vec![ix], &actor.seed, "open-eth-long");
    print_margin("opened", &hawkeye_margin(&mut context, trader_account));

    // Single-use permission for the delegate PDA, signed by the trader wallet.
    let (delegate, delegate_bump) = delegate_address(&program_id, &trader_account, NONCE);
    let permission = permission_address(&wallet, &delegate);
    let permission_expires_at = unix_timestamp(&context) + PERMISSION_TTL_SECONDS;
    send(
        &mut context,
        vec![
            create_permission_ix(&wallet, &wallet, &delegate),
            set_permission_ix(
                &wallet,
                &delegate,
                POSITION_AUTHORITY_PERMISSION,
                Some(permission_expires_at),
                Some(1),
            ),
        ],
        &actor.seed,
        "grant-permission",
    );

    // Both prices down (oracle mark and spot, and the spline mid). The maker
    // levels from the fixture stay where they are; in this fixture they are
    // the only liquidity (with them cancelled, a 200-lot sell filled 0 lots).
    context.move_market_price_usd("BTC", BTC_PRICE_AFTER_DROP);
    context.move_market_price_usd("ETH", ETH_PRICE_AFTER_DROP);

    Scenario {
        context,
        program_id,
        actor,
        wallet,
        trader_account,
        delegate,
        delegate_bump,
        permission,
        permission_expires_at,
    }
}

impl Scenario {
    fn probe_params(&self) -> TripProbeParams {
        TripProbeParams {
            nonce: NONCE,
            delegate_bump: self.delegate_bump,
            asset_id: BTC_ASSET_ID,
            expect_long: true,
            order_side: Side::Ask,
            num_base_lots: TRIP_LOTS,
            min_base_lots_to_fill: TRIP_LOTS,
            price: ProbePrice::SlippageBps(200),
            last_valid_slot_offset: 5,
            required_shrink_lots: TRIP_LOTS,
            global_trader_index_count: gti(&self.context).len() as u8,
            active_trader_buffer_count: atb(&self.context).len() as u8,
        }
    }

    /// The trip_probe instruction for a target trader account and market.
    fn probe_ix_for(
        &self,
        params: &TripProbeParams,
        market_symbol: &str,
        target_trader_account: Pubkey,
        delegate_seed_account: Pubkey,
        delegate: Pubkey,
        permission: Pubkey,
    ) -> Instruction {
        let market = self.context.market(market_symbol);
        let mut accounts = vec![
            AccountMeta::new_readonly(phoenix_id(), false),
            AccountMeta::new_readonly(hawkeye_id(), false),
            AccountMeta::new_readonly(key(PHOENIX_LOG_AUTHORITY.to_bytes()), false),
            AccountMeta::new(key(PHOENIX_GLOBAL_CONFIGURATION.to_bytes()), false),
            AccountMeta::new_readonly(delegate, false),
            AccountMeta::new(permission, false),
            AccountMeta::new(target_trader_account, false),
            AccountMeta::new(perp_asset_map(&self.context), false),
            AccountMeta::new(parse_pubkey(&market.orderbook).unwrap(), false),
            AccountMeta::new(parse_pubkey(&market.spline).unwrap(), false),
            AccountMeta::new_readonly(delegate_seed_account, false),
        ];
        accounts.extend(gti(&self.context).into_iter().map(|k| AccountMeta::new(k, false)));
        accounts.extend(atb(&self.context).into_iter().map(|k| AccountMeta::new(k, false)));
        let mut data = compute_discriminant("global:trip_probe").to_vec();
        data.extend_from_slice(&to_vec(params).unwrap());
        Instruction {
            program_id: self.program_id,
            accounts,
            data,
        }
    }

    fn probe_ix(&self, params: &TripProbeParams) -> Instruction {
        self.probe_ix_for(
            params,
            "BTC",
            self.trader_account,
            self.trader_account,
            self.delegate,
            self.permission,
        )
    }

    /// Sent the way the keeper will: legacy transaction, compute budget
    /// instruction first, a separate keeper as fee payer, default limits.
    fn try_probe(
        &mut self,
        params: &TripProbeParams,
    ) -> Result<litesvm::types::TransactionMetadata, litesvm::types::FailedTransactionMetadata>
    {
        let ix = self.probe_ix(params);
        self.context
            .try_send_instructions_with_metadata(with_compute_budget(vec![ix]), KEEPER_SEED)
    }

    fn margin(&mut self) -> ViewMarginReturn {
        let trader_account = self.trader_account;
        hawkeye_margin(&mut self.context, trader_account)
    }

    fn btc(&mut self) -> ViewAssetReturn {
        let trader_account = self.trader_account;
        hawkeye_asset(&mut self.context, trader_account, BTC_ASSET_ID)
    }

    fn permission_state(&self) -> Permission {
        decode_permission(&self.context, &self.permission)
    }

    fn assert_primary_position_authority_is_wallet(&self) {
        let trader = decode_trader(&self.context, &self.trader_account);
        assert_eq!(trader.authority, self.wallet);
        assert_eq!(
            trader.position_authority, self.wallet,
            "primary position authority must stay the trader wallet"
        );
    }

    fn snapshot(&mut self) -> Snapshot {
        let trader_account = self.trader_account;
        let margin = self.margin();
        let btc = hawkeye_asset(&mut self.context, trader_account, BTC_ASSET_ID);
        let eth = hawkeye_asset(&mut self.context, trader_account, ETH_ASSET_ID);
        let permission = self.permission_state();
        let trader = decode_trader(&self.context, &self.trader_account);
        Snapshot {
            btc_lots: btc.base_lots,
            eth_lots: eth.base_lots,
            collateral: margin.collateral_quote_lots,
            ec: margin.effective_collateral_quote_lots,
            mm: margin.maintenance_margin_quote_lots,
            permission_bits: permission.permission,
            actions_remaining: permission.allowed_signer_actions,
            position_authority: trader.position_authority,
        }
    }

    /// Send trip_probe expecting failure; return the error and the logs.
    fn probe_fails(
        &mut self,
        params: &TripProbeParams,
        label: &str,
    ) -> (TransactionError, Vec<String>) {
        match self.try_probe(params) {
            Ok(tx) => {
                print_logs(&format!("{label} (unexpected success)"), &tx.logs);
                panic!("{label}: trip_probe was expected to fail");
            }
            Err(failed) => {
                print_logs(label, &failed.meta.logs);
                println!("RESULT {label}: {:?}", failed.err);
                (failed.err, failed.meta.logs)
            }
        }
    }

    fn probe_succeeds(&mut self, params: &TripProbeParams, label: &str) -> Vec<String> {
        match self.try_probe(params) {
            Ok(tx) => {
                print_logs(label, &tx.logs);
                println!("RESULT {label}: ok, {} CU", tx.compute_units_consumed);
                tx.logs
            }
            Err(failed) => {
                print_logs(&format!("{label} (FAILED)"), &failed.meta.logs);
                panic!("{label}: trip_probe failed: {:?}", failed.err);
            }
        }
    }

    /// The scenario precondition: below the test threshold, above IM.
    fn assert_in_trip_zone(&mut self) -> ViewMarginReturn {
        let margin = self.margin();
        print_margin("trip zone", &margin);
        let ec = margin.effective_collateral_quote_lots as i128;
        let mm = margin.maintenance_margin_quote_lots as i128;
        let im = margin.initial_margin_quote_lots as i128;
        assert!(mm > 0);
        assert!(
            ec * 10_000 < TEST_THRESHOLD_BPS * mm,
            "account must be below the test threshold"
        );
        assert!(ec > im, "account must still be above initial margin");
        margin
    }
}

#[derive(Debug, PartialEq, Eq, Clone)]
struct Snapshot {
    btc_lots: i64,
    eth_lots: i64,
    collateral: i64,
    ec: i64,
    mm: u64,
    permission_bits: u64,
    actions_remaining: i64,
    position_authority: Pubkey,
}

fn custom_error_at_probe(code: u32) -> TransactionError {
    // Instruction 0 is the compute budget instruction, 1 is trip_probe.
    TransactionError::InstructionError(1, InstructionError::Custom(code))
}

fn logs_contain(logs: &[String], needle: &str) -> bool {
    logs.iter().any(|l| l.contains(needle))
}

/// True when the Phoenix program itself reported the failure.
fn phoenix_failed(logs: &[String]) -> bool {
    let phoenix = format!("Program {} failed", phoenix_id());
    logs_contain(logs, &phoenix)
}

/// The values trip_probe logged for "before" or "after".
#[derive(Debug, PartialEq, Eq)]
struct ProbeLog {
    ec: i64,
    mm: u64,
    base_lots: i64,
}

fn probe_log(logs: &[String], label: &str) -> ProbeLog {
    let prefix = format!("breaker-probe: {label} ec=");
    let line = logs
        .iter()
        .find_map(|l| l.split_once(&prefix).map(|(_, rest)| format!("ec={rest}")))
        .unwrap_or_else(|| panic!("no probe log line for {label}"));
    let field = |name: &str| -> String {
        line.split_whitespace()
            .find_map(|kv| kv.strip_prefix(&format!("{name}=")).map(str::to_string))
            .unwrap_or_else(|| panic!("no {name} in {line}"))
    };
    ProbeLog {
        ec: field("ec").parse().unwrap(),
        mm: field("mm").parse().unwrap(),
        base_lots: field("base_lots").parse().unwrap(),
    }
}

fn transaction_shape(scenario: &Scenario, params: &TripProbeParams) -> (usize, usize, usize) {
    let ix = scenario.probe_ix(params);
    let keeper = scenario.context.signer_pubkey(KEEPER_SEED);
    let message = solana_message::Message::new(&with_compute_budget(vec![ix]), Some(&keeper));
    let signatures = message.header.num_required_signatures as usize;
    let message_bytes = message.serialize().len();
    // Legacy transaction: shortvec signature count + 64 bytes per signature + message.
    let size = 1 + 64 * signatures + message_bytes;
    (message.account_keys.len(), signatures, size)
}

// ---------------------------------------------------------------------------
// G1 + G2

#[test]
fn gate_g1_g2_delegated_reduce_only_and_post_read() {
    let mut s = scenario();
    s.assert_primary_position_authority_is_wallet();
    let trader = decode_trader(&s.context, &s.trader_account);
    assert_eq!(trader.max_positions, CROSS_MARGIN_MAX_POSITIONS, "cross-margin trader account");
    let permission = s.permission_state();
    println!("permission before: {permission:?}");
    assert_eq!(permission.permission, POSITION_AUTHORITY_PERMISSION);
    assert_eq!(permission.allowed_signer_actions, 1);
    assert_eq!(permission.expires_at_timestamp, s.permission_expires_at);
    assert_eq!(permission.delegated_key, s.delegate);
    assert_eq!(permission.permission_authority, s.wallet);

    let margin_before = s.assert_in_trip_zone();
    let btc_before = s.btc();
    assert_eq!(btc_before.base_lots, BTC_LONG_LOTS as i64);

    let params = s.probe_params();
    let (accounts, signatures, size) = transaction_shape(&s, &params);
    let result = s.try_probe(&params);
    let tx = match result {
        Ok(tx) => tx,
        Err(failed) => {
            print_logs("trip-probe (FAILED)", &failed.meta.logs);
            panic!("G1 trip_probe failed: {:?}", failed.err);
        }
    };
    print_logs("trip-probe", &tx.logs);
    println!(
        "MEASURE trip_probe compute_units={} accounts={} signatures={} tx_bytes={}",
        tx.compute_units_consumed, accounts, signatures, size
    );

    // G1: the delegated reduce-only order filled and the position shrank.
    let btc_after = s.btc();
    let margin_after = s.margin();
    print_margin("after trip", &margin_after);
    assert_eq!(btc_after.base_lots, (BTC_LONG_LOTS - TRIP_LOTS) as i64);
    assert!(tx.logs.iter().any(|l| l.contains("breaker-probe: post-check passed")));
    // Still the permission path: wallet stays primary position authority,
    // and the single use was consumed.
    s.assert_primary_position_authority_is_wallet();
    let permission = s.permission_state();
    println!("permission after: {permission:?}");
    assert_eq!(permission.allowed_signer_actions, 0);

    // G2: the in-instruction Hawkeye reads match independent reads.
    let logged_before = probe_log(&tx.logs, "before");
    let logged_after = probe_log(&tx.logs, "after");
    assert_eq!(
        logged_before,
        ProbeLog {
            ec: margin_before.effective_collateral_quote_lots,
            mm: margin_before.maintenance_margin_quote_lots,
            base_lots: btc_before.base_lots,
        }
    );
    assert_eq!(
        logged_after,
        ProbeLog {
            ec: margin_after.effective_collateral_quote_lots,
            mm: margin_after.maintenance_margin_quote_lots,
            base_lots: btc_after.base_lots,
        }
    );
    // The fill was at or below mark: collateral did not rise, so the
    // improvement comes from the lower maintenance margin, not from the price.
    assert!(
        margin_after.effective_collateral_quote_lots <= margin_before.effective_collateral_quote_lots
    );
    assert!(buffer_improved(&margin_before, &margin_after));
}

// ---------------------------------------------------------------------------
// G5: single-use permission across a rejected attempt and two valid calls

#[test]
fn gate_g5_single_use_permission() {
    let mut s = scenario();
    let start = s.snapshot();
    assert_eq!(start.actions_remaining, 1);
    assert_eq!(start.permission_bits, POSITION_AUTHORITY_PERMISSION);

    // (a) The order fills inside the instruction, then the post-check fails
    // on purpose (requires more shrink than the order size).
    let mut params = s.probe_params();
    params.required_shrink_lots = TRIP_LOTS + 1;
    let (err, logs) = s.probe_fails(&params, "G5a");
    assert_eq!(err, custom_error_at_probe(probe_error::SHRANK_TOO_LITTLE));
    assert!(logs_contain(&logs, "breaker-probe: after ec="), "the order ran before the post-check");
    assert!(logs_contain(&logs, "breaker-probe: shrink_lots=200"));
    assert!(!phoenix_failed(&logs));
    let after_a = s.snapshot();
    println!(
        "G5a permission: bits={} actions={}",
        after_a.permission_bits, after_a.actions_remaining
    );
    assert_eq!(after_a, start, "rejected attempt changed nothing, permission still has 1 action");

    // (b) A valid call fills and uses the single action.
    let params = s.probe_params();
    let logs = s.probe_succeeds(&params, "G5b");
    assert!(logs_contain(&logs, "breaker-probe: post-check passed"));
    let after_b = s.snapshot();
    println!(
        "G5b permission: bits={} actions={}",
        after_b.permission_bits, after_b.actions_remaining
    );
    assert_eq!(after_b.btc_lots, start.btc_lots - TRIP_LOTS as i64);
    assert_eq!(after_b.actions_remaining, 0);
    assert_eq!(after_b.position_authority, s.wallet);

    // (c) A second valid call is rejected by Phoenix.
    let (err, logs) = s.probe_fails(&params, "G5c");
    assert!(phoenix_failed(&logs), "Phoenix must be the program that rejects");
    assert_eq!(
        err,
        TransactionError::InstructionError(1, InstructionError::IncorrectAuthority)
    );
    assert!(logs_contain(
        &logs,
        "Permission account does not have position authority permission"
    ));
    assert_eq!(s.snapshot(), after_b, "nothing changed");
}

// ---------------------------------------------------------------------------
// G3: fill below min_base_lots_to_fill

#[test]
fn gate_g3_min_fill_not_met() {
    let mut s = scenario();
    let start = s.snapshot();

    // Partial: sell the whole 500 lots with a limit of 99,400. Only the
    // 99,500 bid level (400 lots) is inside the limit.
    let mut params = s.probe_params();
    params.num_base_lots = BTC_LONG_LOTS;
    params.min_base_lots_to_fill = BTC_LONG_LOTS;
    params.required_shrink_lots = BTC_LONG_LOTS;
    params.price = ProbePrice::Ticks(99_400);
    let (err, logs) = s.probe_fails(&params, "G3 partial fill");
    assert_eq!(err, custom_error_at_probe(PHOENIX_IOC_MINIMUM_NOT_MET));
    assert!(logs_contain(&logs, "OrderIocMinimumNotMet"));
    assert!(logs_contain(&logs, "Filled base: 400 base lots"));
    assert!(phoenix_failed(&logs));
    assert_eq!(s.snapshot(), start);

    // Nothing inside the limit: 200 lots at no less than 99,600 (best bid 99,500).
    let mut params = s.probe_params();
    params.price = ProbePrice::Ticks(99_600);
    let (err, logs) = s.probe_fails(&params, "G3 no fill");
    assert_eq!(err, custom_error_at_probe(PHOENIX_IOC_MINIMUM_NOT_MET));
    assert!(logs_contain(&logs, "OrderIocMinimumNotMet"));
    assert_eq!(s.snapshot(), start);
}

// ---------------------------------------------------------------------------
// G4: an order that would increase or flip the position

#[test]
fn gate_g4_reduce_only_blocks_increase_and_flip() {
    let mut s = scenario();
    let start = s.snapshot();

    // Increase: buy 100 lots on the long, limit above the asks.
    let mut params = s.probe_params();
    params.order_side = Side::Bid;
    params.num_base_lots = 100;
    params.min_base_lots_to_fill = 100;
    params.required_shrink_lots = 0;
    params.price = ProbePrice::Ticks(101_500);
    let (err, logs) = s.probe_fails(&params, "G4 increase");
    assert_eq!(err, custom_error_at_probe(PHOENIX_REDUCE_ONLY_INCREASE_EXPOSURE));
    assert!(logs_contain(&logs, "OrderReduceOnlyIncreaseExposure"));
    assert!(phoenix_failed(&logs), "Phoenix must be the program that rejects");
    assert_eq!(s.snapshot(), start);

    // Flip: sell 900 lots on a 500-lot long; the book has 900 lots down to 99,000.
    let mut params = s.probe_params();
    params.num_base_lots = 900;
    params.min_base_lots_to_fill = 900;
    params.required_shrink_lots = 1;
    params.price = ProbePrice::Ticks(98_500);
    // Phoenix clamps a reduce-only order to the position (900 -> 500), so the
    // minimum fill of 900 cannot be met.
    let (err, logs) = s.probe_fails(&params, "G4 flip, min fill 900");
    assert_eq!(err, custom_error_at_probe(PHOENIX_IOC_MINIMUM_NOT_MET));
    assert!(logs_contain(
        &logs,
        "Original order size: BaseLots(900), new order size: BaseLots(500)"
    ));
    assert!(logs_contain(&logs, "Filled base: 500 base lots"));
    assert!(phoenix_failed(&logs), "Phoenix must be the program that rejects");
    assert_eq!(s.snapshot(), start);

    // Flip with a minimum fill of 1: Phoenix does not reject, it clamps the
    // order to the position and closes it. The position never turns short.
    params.min_base_lots_to_fill = 1;
    let logs = s.probe_succeeds(&params, "G4 flip, min fill 1");
    assert!(logs_contain(
        &logs,
        "Original order size: BaseLots(900), new order size: BaseLots(500)"
    ));
    let after = s.snapshot();
    assert_eq!(after.btc_lots, 0, "closed, not flipped");
    assert_eq!(after.eth_lots, start.eth_lots);
}
