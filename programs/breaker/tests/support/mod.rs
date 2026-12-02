//! Shared helpers for the Breaker program tests. Real mainnet Phoenix, Hawkeye
//! and Ember binaries in LiteSVM, no mocks.

#![allow(dead_code)]

use std::path::PathBuf;

use borsh::{BorshSerialize, to_vec};
use breaker::arm::ArmParams;
use breaker::rule::{DELEGATE_SEED, PositionSide, RULE_SEED};
use phoenix_rise::accounts::owned::Permission;
use phoenix_rise::core::TraderKey;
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
use phoenix_rise::ix::register_trader::{RegisterTraderParams, create_register_trader_ix};
use phoenix_rise::ix::sync_parent_to_child::{
    SyncParentToChildParams, create_sync_parent_to_child_ix,
};
use phoenix_rise::ix::transfer_collateral::{
    TransferCollateralParams, create_transfer_collateral_ix,
};
use phoenix_rise::ix::types::{OrderFlags, SelfTradeBehavior, Side};
use phoenix_rise::ix::withdraw_funds::{WithdrawFundsParams, create_withdraw_funds_ix};
use phoenix_rise_litesvm_test::{
    FixtureActor, FixtureMarket, PHOENIX_REPO_ROOT_ENV, SdkLocalnetContext, SdkLocalnetProgram,
    default_sdk_localnet_fixture, find_sdk_localnet_program_paths, parse_pubkey, parse_pubkeys,
    sdk_localnet_vm_required,
};
use solana_compute_budget_interface::ComputeBudgetInstruction;
use solana_instruction::error::InstructionError;
use solana_instruction::{AccountMeta, Instruction};
use solana_pubkey::Pubkey;
use solana_transaction_error::TransactionError;

pub const SYSTEM_PROGRAM_ID: Pubkey = Pubkey::new_from_array([0; 32]);
/// SPEC.md section 7: the keeper sends trip with a 300,000 CU limit.
pub const TRIP_COMPUTE_UNIT_LIMIT: u32 = 300_000;
const SETUP_COMPUTE_UNIT_LIMIT: u32 = 1_400_000;

pub const KEEP_COLLATERAL_ATOMS: u64 = 560_000_000;
pub const BTC_LONG_LOTS: u64 = 500;
pub const ETH_LONG_LOTS: u64 = 1_000;
/// Third position for the compute measurement (REVIEW-programm.md S1).
pub const SOL_LONG_LOTS: u64 = 100;
pub const BTC_PRICE_AFTER_DROP: f64 = 99_600.0;
pub const ETH_PRICE_AFTER_DROP: f64 = 3_490.0;
/// Fixture asset IDs (tests/fixture_facts.rs).
pub const BTC_ASSET_ID: u32 = 0;
pub const ETH_ASSET_ID: u32 = 1;
pub const SOL_ASSET_ID: u32 = 2;
pub const NONCE: u64 = 7;
pub const RULE_TTL_SECONDS: i64 = 3_600;
pub const KEEPER_SEED: &str = "breaker-keeper";

// ---------------------------------------------------------------------------
// Context

/// Default (release) build: `cargo build-sbf` writes `target/deploy/breaker.so`.
/// The gate-probe build goes to `target/gate-probe/` and is never loaded here.
pub fn default_program_path() -> PathBuf {
    if let Ok(path) = std::env::var("BREAKER_SO") {
        let path = PathBuf::from(path);
        assert!(path.exists(), "BREAKER_SO points to a missing file");
        return path;
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let mut roots = vec![manifest_dir.clone(), manifest_dir.join("../..")];
    if let Ok(root) = std::env::var(PHOENIX_REPO_ROOT_ENV) {
        roots.push(PathBuf::from(root));
    }
    roots
        .into_iter()
        .flat_map(|root| {
            [
                root.join("target/deploy/breaker.so"),
                root.join("programs/breaker/target/deploy/breaker.so"),
            ]
        })
        .find(|p| p.exists())
        .expect("breaker.so missing; run cargo build-sbf --manifest-path programs/breaker/Cargo.toml")
}

/// Fresh LiteSVM context with the mainnet Phoenix programs and the default
/// Breaker build. Panics instead of skipping, so a missing binary can never
/// look like a pass.
pub fn new_context() -> (SdkLocalnetContext, Pubkey) {
    let program_paths = find_sdk_localnet_program_paths()
        .expect("Phoenix program binaries missing; set PHOENIX_MAINNET_BPF_PROGRAMS=1");
    assert!(
        sdk_localnet_vm_required(),
        "run with RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 so nothing is skipped"
    );
    let program_id = Pubkey::new_from_array(breaker::ID);
    let fixture = default_sdk_localnet_fixture().expect("fixture should deserialize");
    let mut context = SdkLocalnetContext::new_with_programs(
        fixture,
        program_paths,
        [SdkLocalnetProgram::new(program_id, default_program_path())],
    );
    context.execute_setup();
    context.svm.warp_to_slot(200);
    context.send_fixture_transaction("oracleSetPrices");
    context.send_fixture_transaction("splineUpdatePrices");
    (context, program_id)
}

pub fn key(bytes: [u8; 32]) -> Pubkey {
    Pubkey::new_from_array(bytes)
}

pub fn phoenix_id() -> Pubkey {
    key(PHOENIX_PROGRAM_ID.to_bytes())
}

pub fn hawkeye_id() -> Pubkey {
    key(HAWKEYE_PROGRAM_ID.to_bytes())
}

pub fn gti(context: &SdkLocalnetContext) -> Vec<Pubkey> {
    parse_pubkeys(&context.fixture.addresses.global_trader_index)
}

pub fn atb(context: &SdkLocalnetContext) -> Vec<Pubkey> {
    parse_pubkeys(&context.fixture.addresses.active_trader_buffer)
}

pub fn perp_asset_map(context: &SdkLocalnetContext) -> Pubkey {
    parse_pubkey(&context.fixture.addresses.perp_asset_map).unwrap()
}

pub fn with_compute_budget(limit: u32, mut instructions: Vec<Instruction>) -> Vec<Instruction> {
    instructions.insert(0, ComputeBudgetInstruction::set_compute_unit_limit(limit));
    instructions
}

pub fn print_logs(label: &str, logs: &[String]) {
    println!("\n=== {label} ===");
    for log in logs {
        println!("{log}");
    }
}

/// Send with a compute budget instruction; panic with logs on failure.
pub fn send(
    context: &mut SdkLocalnetContext,
    instructions: Vec<Instruction>,
    fee_payer_seed: &str,
    label: &str,
) -> Vec<String> {
    context
        .send_instructions_with_metadata(
            with_compute_budget(SETUP_COMPUTE_UNIT_LIMIT, instructions),
            fee_payer_seed,
            label,
        )
        .logs
}

pub fn unix_timestamp(context: &SdkLocalnetContext) -> i64 {
    let clock: solana_clock::Clock = context.svm.get_sysvar();
    clock.unix_timestamp
}

pub fn set_unix_timestamp(context: &mut SdkLocalnetContext, unix_timestamp: i64) {
    let mut clock: solana_clock::Clock = context.svm.get_sysvar();
    clock.unix_timestamp = unix_timestamp;
    context.svm.set_sysvar(&clock);
}

// ---------------------------------------------------------------------------
// Phoenix instructions

pub fn market_order_ix(
    context: &SdkLocalnetContext,
    actor: &FixtureActor,
    market: &FixtureMarket,
    side: Side,
    base_lots: u64,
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
        .order_flags(OrderFlags::None)
        .build()
        .unwrap();
    create_place_market_order_ix(params).unwrap().into()
}

pub fn withdraw_ix(context: &SdkLocalnetContext, actor: &FixtureActor, amount: u64) -> Instruction {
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
pub fn create_permission_ix(payer: &Pubkey, authority: &Pubkey, user: &Pubkey) -> Instruction {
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

/// Hand-built like `programs/trader-onboarder/tests/trader_onboarder.rs:619`.
pub fn set_permission_ix(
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

pub fn permission_address(authority: &Pubkey, user: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"permission", authority.as_ref(), user.as_ref()], &phoenix_id()).0
}

pub fn delegate_address(program_id: &Pubkey, trader_account: &Pubkey, nonce: u64) -> Pubkey {
    Pubkey::find_program_address(
        &[DELEGATE_SEED, trader_account.as_ref(), &nonce.to_le_bytes()],
        program_id,
    )
    .0
}

pub fn rule_address(program_id: &Pubkey, trader_account: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[RULE_SEED, trader_account.as_ref()], program_id).0
}

/// Register an isolated subaccount 1 of the wallet with 40 USDC, like gate G9.
pub fn register_child_subaccount(context: &mut SdkLocalnetContext, actor: &FixtureActor) -> Pubkey {
    let wallet = parse_pubkey(&actor.pubkey).unwrap();
    let parent = parse_pubkey(&actor.trader_account).unwrap();
    let child = TraderKey::new_with_idx(wallet, 0, 1).pda();
    let register = create_register_trader_ix(
        RegisterTraderParams::builder()
            .payer(wallet)
            .trader(wallet)
            .trader_account(child)
            .max_positions(1)
            .trader_pda_index(0)
            .subaccount_index(1)
            .build()
            .unwrap(),
    )
    .unwrap()
    .into();
    let sync = create_sync_parent_to_child_ix(
        SyncParentToChildParams::builder()
            .trader_wallet(wallet)
            .parent_trader_account(parent)
            .child_trader_account(child)
            .global_trader_index(gti(context))
            .build()
            .unwrap(),
    )
    .unwrap()
    .into();
    let transfer = create_transfer_collateral_ix(
        TransferCollateralParams::builder()
            .trader(wallet)
            .src_trader_account(parent)
            .dst_trader_account(child)
            .perp_asset_map(perp_asset_map(context))
            .global_trader_index(gti(context))
            .active_trader_buffer(atb(context))
            .amount(40_000_000)
            .build()
            .unwrap(),
    )
    .unwrap()
    .into();
    send(context, vec![register, sync, transfer], &actor.seed, "register child subaccount 1");
    child
}

// ---------------------------------------------------------------------------
// Breaker instructions

pub fn arm_ix(
    program_id: &Pubkey,
    authority: &Pubkey,
    trader_account: &Pubkey,
    permission: &Pubkey,
    context: &SdkLocalnetContext,
    params: &ArmParams,
) -> Instruction {
    let mut data = compute_discriminant("global:arm").to_vec();
    data.extend_from_slice(&to_vec(params).unwrap());
    Instruction {
        program_id: *program_id,
        accounts: vec![
            AccountMeta::new(*authority, true),
            AccountMeta::new(rule_address(program_id, trader_account), false),
            AccountMeta::new_readonly(*trader_account, false),
            AccountMeta::new_readonly(*permission, false),
            AccountMeta::new_readonly(key(PHOENIX_GLOBAL_CONFIGURATION.to_bytes()), false),
            AccountMeta::new_readonly(perp_asset_map(context), false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data,
    }
}

pub fn disarm_ix(
    program_id: &Pubkey,
    authority: &Pubkey,
    trader_account: &Pubkey,
    rent_recipient: &Pubkey,
) -> Instruction {
    Instruction {
        program_id: *program_id,
        accounts: vec![
            AccountMeta::new_readonly(*authority, true),
            AccountMeta::new(rule_address(program_id, trader_account), false),
            AccountMeta::new_readonly(*trader_account, false),
            AccountMeta::new(*rent_recipient, false),
        ],
        data: compute_discriminant("global:disarm").to_vec(),
    }
}

/// The accounts of a trip, by role. Tests swap single roles to attack it.
#[derive(Clone, Debug)]
pub struct TripAccounts {
    pub rule: Pubkey,
    pub phoenix: Pubkey,
    pub hawkeye: Pubkey,
    pub log_authority: Pubkey,
    pub global_config: Pubkey,
    pub delegate: Pubkey,
    pub permission: Pubkey,
    pub trader_account: Pubkey,
    pub perp_asset_map: Pubkey,
    pub orderbook: Pubkey,
    pub spline: Pubkey,
    pub gti: Vec<Pubkey>,
    pub atb: Vec<Pubkey>,
}

pub fn trip_ix(program_id: &Pubkey, a: &TripAccounts) -> Instruction {
    let mut accounts = vec![
        AccountMeta::new(a.rule, false),
        AccountMeta::new_readonly(a.phoenix, false),
        AccountMeta::new_readonly(a.hawkeye, false),
        AccountMeta::new_readonly(a.log_authority, false),
        AccountMeta::new(a.global_config, false),
        AccountMeta::new_readonly(a.delegate, false),
        AccountMeta::new(a.permission, false),
        AccountMeta::new(a.trader_account, false),
        AccountMeta::new(a.perp_asset_map, false),
        AccountMeta::new(a.orderbook, false),
        AccountMeta::new(a.spline, false),
    ];
    accounts.extend(a.gti.iter().map(|k| AccountMeta::new(*k, false)));
    accounts.extend(a.atb.iter().map(|k| AccountMeta::new(*k, false)));
    Instruction {
        program_id: *program_id,
        accounts,
        data: compute_discriminant("global:trip").to_vec(),
    }
}

// ---------------------------------------------------------------------------
// Hawkeye reads from outside the program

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

pub fn hawkeye_margin(context: &mut SdkLocalnetContext, trader_account: Pubkey) -> ViewMarginReturn {
    let ix = create_hawkeye_view_margin_ix(view_accounts(context, trader_account)).into();
    let tx = context.send_instructions_with_metadata(
        with_compute_budget(SETUP_COMPUTE_UNIT_LIMIT, vec![ix]),
        "payer",
        "hawkeye-view-margin",
    );
    match decode_hawkeye_return_data(&tx.return_data.data).expect("decode Hawkeye margin") {
        HawkeyeReturnData::Margin(margin) => margin,
        _ => panic!("expected Hawkeye margin return"),
    }
}

pub fn hawkeye_asset(
    context: &mut SdkLocalnetContext,
    trader_account: Pubkey,
    asset_id: u32,
) -> ViewAssetReturn {
    let ix = create_hawkeye_view_margin_for_asset_ix(view_accounts(context, trader_account), asset_id)
        .into();
    let tx = context.send_instructions_with_metadata(
        with_compute_budget(SETUP_COMPUTE_UNIT_LIMIT, vec![ix]),
        "payer",
        "hawkeye-view-asset",
    );
    match decode_hawkeye_return_data(&tx.return_data.data).expect("decode Hawkeye asset") {
        HawkeyeReturnData::Asset(asset) => asset,
        _ => panic!("expected Hawkeye asset return"),
    }
}

pub fn print_margin(label: &str, margin: &ViewMarginReturn) {
    println!(
        "[{label}] collateral={} ec={} im={} mm={} ec/mm={:.4}",
        margin.collateral_quote_lots,
        margin.effective_collateral_quote_lots,
        margin.initial_margin_quote_lots,
        margin.maintenance_margin_quote_lots,
        margin.effective_collateral_quote_lots as f64 / margin.maintenance_margin_quote_lots as f64,
    );
}

pub fn decode_permission(context: &SdkLocalnetContext, permission: &Pubkey) -> Permission {
    Permission::try_from_account_bytes(&context.account_data(permission))
        .expect("permission account should decode")
}

// ---------------------------------------------------------------------------
// Results

pub fn custom_at(index: u8, code: u32) -> TransactionError {
    TransactionError::InstructionError(index, InstructionError::Custom(code))
}

pub fn logs_contain(logs: &[String], needle: &str) -> bool {
    logs.iter().any(|l| l.contains(needle))
}

/// True when Breaker made no CPI: neither Phoenix nor Hawkeye was invoked
/// from inside Breaker (depth 2).
pub fn no_cpi(logs: &[String]) -> bool {
    let phoenix = format!("Program {} invoke [2]", phoenix_id());
    let hawkeye = format!("Program {} invoke [2]", hawkeye_id());
    !logs_contain(logs, &phoenix) && !logs_contain(logs, &hawkeye)
}

/// Default arm parameters for the scenario: reduce the BTC long by exactly
/// 200 lots when EC / MM < 2.0, at most 2 % under mark.
pub fn default_arm_params(expires_at: i64) -> ArmParams {
    ArmParams {
        nonce: NONCE,
        asset_id: BTC_ASSET_ID,
        side: PositionSide::Long,
        threshold_bps: 20_000,
        max_base_lots: 200,
        min_base_lots: 200,
        max_slippage_bps: 200,
        expires_at,
    }
}

