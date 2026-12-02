//! Gate probe (GATE-TEST.md): can a program-derived delegate that holds a
//! Phoenix permission place a reduce-only market order on a cross-margin
//! trader account, and can the program confirm in the same instruction that
//! the order helped?
//!
//! This is a test instrument, not `trip`. It takes test parameters so the gate
//! tests can provoke specific outcomes (tight price, increase, failing
//! post-check). The real `trip` takes accounts only (SPEC.md section 5).

use borsh::{BorshDeserialize, BorshSerialize};
use phoenix_rise::accounts::permission::PermissionAccount;
use phoenix_rise::accounts::trader::TraderHeader;
use phoenix_rise::ix;
use phoenix_rise::ix::HawkeyeInstruction;
use phoenix_rise::ix::constants::{
    PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_LOG_AUTHORITY, PHOENIX_PROGRAM_ID,
};
use phoenix_rise::ix::hawkeye::{
    HawkeyeReturnData, ViewAssetReturn, ViewMarginReturn, decode_hawkeye_return_data,
};
use phoenix_rise::ix::types::{OrderFlags, SelfTradeBehavior, Side};
use pinocchio::account_info::AccountInfo;
use pinocchio::cpi::ReturnData;
use pinocchio::instruction::{AccountMeta, Seed, Signer};
use pinocchio::program_error::ProgramError;
use pinocchio::pubkey::create_program_address;
use pinocchio::sysvars::Sysvar;
use pinocchio::sysvars::clock::Clock;
use pinocchio::{ProgramResult, msg};

use crate::cpi::{MAX_CPI_ACCOUNTS, check_key, check_program_id};

pub const DELEGATE_SEED: &[u8] = b"delegate";
pub const PERMISSION_SEED: &[u8] = b"permission";
const BPS: u128 = 10_000;

/// Error codes returned as `ProgramError::Custom`.
pub mod probe_error {
    pub const BAD_ACCOUNT: u32 = 6100;
    pub const BAD_DELEGATE: u32 = 6101;
    pub const BAD_PERMISSION: u32 = 6102;
    pub const HAWKEYE_RETURN: u32 = 6103;
    pub const NO_POSITION_ON_SIDE: u32 = 6104;
    pub const SHRANK_TOO_LITTLE: u32 = 6105;
    pub const SHRANK_TOO_MUCH: u32 = 6106;
    pub const DIRECTION_CHANGED: u32 = 6107;
    pub const BUFFER_NOT_IMPROVED: u32 = 6108;
    pub const MATH: u32 = 6109;
}

#[derive(Debug, Clone, Copy, BorshDeserialize, BorshSerialize, PartialEq, Eq)]
pub enum ProbePrice {
    /// Limit relative to Hawkeye's mark price at call time.
    SlippageBps(u16),
    /// Absolute limit in ticks.
    Ticks(u64),
}

#[derive(Debug, Clone, BorshDeserialize, BorshSerialize)]
pub struct TripProbeParams {
    pub nonce: u64,
    pub delegate_bump: u8,
    pub asset_id: u32,
    /// Direction of the position that must exist before the order.
    pub expect_long: bool,
    pub order_side: Side,
    pub num_base_lots: u64,
    pub min_base_lots_to_fill: u64,
    pub price: ProbePrice,
    pub last_valid_slot_offset: u64,
    /// Post-check: the absolute position must shrink by at least this much.
    pub required_shrink_lots: u64,
    pub global_trader_index_count: u8,
    pub active_trader_buffer_count: u8,
}

/// Fixed accounts, then `global_trader_index`, then `active_trader_buffer`.
pub const FIXED_ACCOUNT_COUNT: usize = 11;

struct ProbeAccounts<'a> {
    phoenix_program: &'a AccountInfo,
    hawkeye_program: &'a AccountInfo,
    log_authority: &'a AccountInfo,
    global_config: &'a AccountInfo,
    delegate: &'a AccountInfo,
    permission: &'a AccountInfo,
    trader_account: &'a AccountInfo,
    perp_asset_map: &'a AccountInfo,
    orderbook: &'a AccountInfo,
    spline_collection: &'a AccountInfo,
    /// Trader account used in the delegate seeds. Equal to `trader_account`
    /// except in gate test G9, which asks whether a permission reaches
    /// another account. The real `trip` will require equality.
    delegate_seed_account: &'a AccountInfo,
    global_trader_index: &'a [AccountInfo],
    active_trader_buffer: &'a [AccountInfo],
}

fn custom(code: u32, what: &str) -> ProgramError {
    msg!(&format!("breaker-probe: error {code}: {what}"));
    ProgramError::Custom(code)
}

pub(crate) fn process(accounts: &[AccountInfo], params: &TripProbeParams) -> ProgramResult {
    let gti_count = params.global_trader_index_count as usize;
    let atb_count = params.active_trader_buffer_count as usize;
    let expected = FIXED_ACCOUNT_COUNT
        .checked_add(gti_count)
        .and_then(|n| n.checked_add(atb_count))
        .ok_or(ProgramError::InvalidInstructionData)?;
    if accounts.len() != expected {
        msg!("breaker-probe: invalid account count");
        return Err(ProgramError::NotEnoughAccountKeys);
    }
    let a = ProbeAccounts {
        phoenix_program: &accounts[0],
        hawkeye_program: &accounts[1],
        log_authority: &accounts[2],
        global_config: &accounts[3],
        delegate: &accounts[4],
        permission: &accounts[5],
        trader_account: &accounts[6],
        perp_asset_map: &accounts[7],
        orderbook: &accounts[8],
        spline_collection: &accounts[9],
        delegate_seed_account: &accounts[10],
        global_trader_index: &accounts[FIXED_ACCOUNT_COUNT..FIXED_ACCOUNT_COUNT + gti_count],
        active_trader_buffer: &accounts[FIXED_ACCOUNT_COUNT + gti_count..expected],
    };

    // Program IDs and fixed Phoenix accounts before any CPI.
    check_program_id(a.phoenix_program, &PHOENIX_PROGRAM_ID, "Phoenix")?;
    check_program_id(a.hawkeye_program, &ix::HAWKEYE_PROGRAM_ID, "Hawkeye")?;
    check_key(a.log_authority, &PHOENIX_LOG_AUTHORITY)?;
    check_key(a.global_config, &PHOENIX_GLOBAL_CONFIGURATION)?;
    let phoenix_id = a.phoenix_program.key();
    for (account, label) in [
        (a.trader_account, "trader account"),
        (a.permission, "permission account"),
        (a.orderbook, "orderbook"),
        (a.delegate_seed_account, "delegate seed account"),
    ] {
        if !account.is_owned_by(phoenix_id) {
            return Err(custom(probe_error::BAD_ACCOUNT, label));
        }
    }

    // Delegate PDA: ["delegate", trader_account, nonce].
    let nonce_bytes = params.nonce.to_le_bytes();
    let bump = [params.delegate_bump];
    let derived = create_program_address(
        &[DELEGATE_SEED, a.delegate_seed_account.key().as_ref(), &nonce_bytes, &bump],
        &crate::ID,
    )
    .map_err(|_| custom(probe_error::BAD_DELEGATE, "delegate seeds"))?;
    if &derived != a.delegate.key() {
        return Err(custom(probe_error::BAD_DELEGATE, "delegate address"));
    }

    // Permission PDA ["permission", authority, delegate] owned by Phoenix.
    let permission = {
        let data = a.permission.try_borrow_data()?;
        PermissionAccount::try_from_account_bytes(&data)
            .map_err(|_| custom(probe_error::BAD_PERMISSION, "permission decode"))?
    };
    if &permission.user() != a.delegate.key() {
        return Err(custom(probe_error::BAD_PERMISSION, "permission user is not the delegate"));
    }
    let permission_bump = [permission.bump()];
    let authority = permission.authority();
    let permission_address = create_program_address(
        &[PERMISSION_SEED, &authority, a.delegate.key().as_ref(), &permission_bump],
        phoenix_id,
    )
    .map_err(|_| custom(probe_error::BAD_PERMISSION, "permission seeds"))?;
    if &permission_address != a.permission.key() {
        return Err(custom(probe_error::BAD_PERMISSION, "permission address"));
    }
    log_permission("before", &permission);
    log_position_authority(a.trader_account)?;

    // Before: margin and position from Hawkeye.
    let margin_before = read_margin(&a)?;
    let asset_before = read_asset(&a, params.asset_id)?;
    log_state("before", &margin_before, &asset_before);

    let base_before = asset_before.base_lots as i128;
    if base_before == 0 || (base_before > 0) != params.expect_long {
        return Err(custom(probe_error::NO_POSITION_ON_SIDE, "no position on the expected side"));
    }

    let limit_ticks = price_limit(params, asset_before.mark_price_ticks)?;
    let last_valid_slot = Clock::get()?
        .slot
        .checked_add(params.last_valid_slot_offset)
        .ok_or_else(|| custom(probe_error::MATH, "slot"))?;
    msg!(&format!(
        "breaker-probe: order side={:?} num_base_lots={} min_fill={} limit_ticks={} last_valid_slot={}",
        params.order_side, params.num_base_lots, params.min_base_lots_to_fill, limit_ticks, last_valid_slot
    ));

    // The order, signed by the delegate PDA, reduce-only.
    place_order(&a, params, &nonce_bytes, &bump, limit_ticks, last_valid_slot)?;

    // After: fresh Hawkeye reads in the same instruction.
    let margin_after = read_margin(&a)?;
    let asset_after = read_asset(&a, params.asset_id)?;
    log_state("after", &margin_after, &asset_after);
    {
        let data = a.permission.try_borrow_data()?;
        if let Ok(p) = PermissionAccount::try_from_account_bytes(&data) {
            log_permission("after", &p);
        }
    }
    log_position_authority(a.trader_account)?;

    post_check(params, &margin_before, &asset_before, &margin_after, &asset_after)?;
    msg!("breaker-probe: post-check passed");
    Ok(())
}

fn price_limit(params: &TripProbeParams, mark_price_ticks: u64) -> Result<u64, ProgramError> {
    let slippage = match params.price {
        ProbePrice::Ticks(ticks) => return Ok(ticks),
        ProbePrice::SlippageBps(bps) => bps as u128,
    };
    if slippage >= BPS {
        return Err(custom(probe_error::MATH, "slippage"));
    }
    let mark = mark_price_ticks as u128;
    let limit = if params.expect_long {
        // Selling a long: no lower than mark * (1 - s). Round up (tighter).
        let num = mark.checked_mul(BPS - slippage).ok_or_else(|| custom(probe_error::MATH, "mul"))?;
        num.div_ceil(BPS)
    } else {
        // Buying back a short: no higher than mark * (1 + s). Round down (tighter).
        mark.checked_mul(BPS + slippage).ok_or_else(|| custom(probe_error::MATH, "mul"))? / BPS
    };
    u64::try_from(limit).map_err(|_| custom(probe_error::MATH, "limit"))
}

fn post_check(
    params: &TripProbeParams,
    margin_before: &ViewMarginReturn,
    asset_before: &ViewAssetReturn,
    margin_after: &ViewMarginReturn,
    asset_after: &ViewAssetReturn,
) -> ProgramResult {
    let before = asset_before.base_lots as i128;
    let after = asset_after.base_lots as i128;
    if after != 0 && after.signum() != before.signum() {
        return Err(custom(probe_error::DIRECTION_CHANGED, "position flipped"));
    }
    let shrink = before.abs() - after.abs();
    msg!(&format!("breaker-probe: shrink_lots={shrink}"));
    if shrink < params.required_shrink_lots as i128 {
        return Err(custom(probe_error::SHRANK_TOO_LITTLE, "position shrank less than required"));
    }
    if shrink > params.num_base_lots as i128 {
        return Err(custom(probe_error::SHRANK_TOO_MUCH, "position shrank more than ordered"));
    }
    let ec0 = margin_before.effective_collateral_quote_lots as i128;
    let mm0 = margin_before.maintenance_margin_quote_lots as i128;
    let ec1 = margin_after.effective_collateral_quote_lots as i128;
    let mm1 = margin_after.maintenance_margin_quote_lots as i128;
    let improved = if mm1 == 0 {
        ec1 > 0
    } else {
        let lhs = ec1.checked_mul(mm0).ok_or_else(|| custom(probe_error::MATH, "lhs"))?;
        let rhs = ec0.checked_mul(mm1).ok_or_else(|| custom(probe_error::MATH, "rhs"))?;
        lhs > rhs
    };
    if !improved {
        return Err(custom(probe_error::BUFFER_NOT_IMPROVED, "buffer did not improve"));
    }
    Ok(())
}

#[inline(never)]
fn take_hawkeye_return() -> Result<HawkeyeReturnData, ProgramError> {
    read_hawkeye_return(pinocchio::cpi::get_return_data())
}

fn read_hawkeye_return(return_data: Option<ReturnData>) -> Result<HawkeyeReturnData, ProgramError> {
    let return_data =
        return_data.ok_or_else(|| custom(probe_error::HAWKEYE_RETURN, "no return data"))?;
    if return_data.program_id() != &ix::HAWKEYE_PROGRAM_ID.to_bytes() {
        return Err(custom(probe_error::HAWKEYE_RETURN, "return data not from Hawkeye"));
    }
    // Checks the magic and the exact length (hawkeye.rs decode_hawkeye_return_data).
    decode_hawkeye_return_data(return_data.as_slice())
        .map_err(|_| custom(probe_error::HAWKEYE_RETURN, "bad magic or length"))
}

#[inline(never)]
fn place_order(
    a: &ProbeAccounts<'_>,
    params: &TripProbeParams,
    nonce_bytes: &[u8; 8],
    bump: &[u8; 1],
    limit_ticks: u64,
    last_valid_slot: u64,
) -> ProgramResult {
    let order = ix::cpi::phoenix::PlaceMarketOrderDelegated {
        phoenix_program: a.phoenix_program,
        log_authority: a.log_authority,
        global_config: a.global_config,
        trader_wallet: a.delegate,
        permission_account: a.permission,
        trader_account: a.trader_account,
        perp_asset_map: a.perp_asset_map,
        global_trader_index: a.global_trader_index,
        active_trader_buffer: a.active_trader_buffer,
        orderbook: a.orderbook,
        spline_collection: a.spline_collection,
    };
    let mut scratch = ix::cpi::CpiScratch::<
        { MAX_CPI_ACCOUNTS },
        { ix::cpi::phoenix::PlaceMarketOrderDelegated::MAX_DATA_LEN },
    >::new(a.phoenix_program);
    let seeds = [
        Seed::from(DELEGATE_SEED),
        Seed::from(a.delegate_seed_account.key().as_ref()),
        Seed::from(nonce_bytes.as_ref()),
        Seed::from(bump.as_ref()),
    ];
    let signer = Signer::from(&seeds);
    order.invoke_signed(
        ix::cpi::phoenix::PlaceMarketOrderDelegatedArgs {
            side: params.order_side,
            price_in_ticks: Some(limit_ticks),
            num_base_lots: params.num_base_lots,
            num_quote_lots: None,
            min_base_lots_to_fill: params.min_base_lots_to_fill,
            min_quote_lots_to_fill: 0,
            self_trade_behavior: SelfTradeBehavior::Abort,
            match_limit: None,
            client_order_id: 0,
            last_valid_slot: Some(last_valid_slot),
            order_flags: OrderFlags::ReduceOnly,
            cancel_existing: false,
        },
        &[signer],
        &mut scratch,
    )
}

#[inline(never)]
fn invoke_view_margin(a: &ProbeAccounts<'_>) -> ProgramResult {
    let view = ix::cpi::hawkeye::ViewMargin {
        hawkeye_program: a.hawkeye_program,
        phoenix_program: a.phoenix_program,
        global_config: a.global_config,
        global_trader_index: a.global_trader_index,
        active_trader_buffer: a.active_trader_buffer,
        perp_asset_map: a.perp_asset_map,
        trader: a.trader_account,
    };
    let mut scratch = ix::cpi::CpiScratch::<
        { MAX_CPI_ACCOUNTS },
        { ix::cpi::hawkeye::ViewMargin::DATA_LEN },
    >::new(a.hawkeye_program);
    view.invoke(ix::cpi::hawkeye::ViewMarginArgs, &mut scratch)
}

#[inline(never)]
fn read_margin(a: &ProbeAccounts<'_>) -> Result<ViewMarginReturn, ProgramError> {
    invoke_view_margin(a)?;
    match take_hawkeye_return()? {
        HawkeyeReturnData::Margin(margin) => Ok(margin),
        _ => Err(custom(probe_error::HAWKEYE_RETURN, "expected margin return")),
    }
}

#[inline(never)]
fn read_asset(a: &ProbeAccounts<'_>, asset_id: u32) -> Result<ViewAssetReturn, ProgramError> {
    let mut data = [0u8; 16];
    data[..8].copy_from_slice(&HawkeyeInstruction::ViewMarginForAsset.discriminant());
    data[8..12].copy_from_slice(&asset_id.to_le_bytes());

    let mut refs: Vec<&AccountInfo> =
        Vec::with_capacity(4 + a.global_trader_index.len() + a.active_trader_buffer.len());
    refs.push(a.phoenix_program);
    refs.push(a.global_config);
    refs.extend(a.global_trader_index.iter());
    refs.extend(a.active_trader_buffer.iter());
    refs.push(a.perp_asset_map);
    refs.push(a.trader_account);
    let mut metas: Vec<AccountMeta> =
        refs.iter().map(|account| AccountMeta::readonly(account.key())).collect();

    let return_data =
        phoenix_rise::cpi::invoke_with_return_data(a.hawkeye_program, &refs, &mut metas, &data)?;
    match read_hawkeye_return(return_data)? {
        HawkeyeReturnData::Asset(asset) if asset.asset_id == asset_id => Ok(asset),
        _ => Err(custom(probe_error::HAWKEYE_RETURN, "expected asset return for this asset")),
    }
}

fn log_state(label: &str, margin: &ViewMarginReturn, asset: &ViewAssetReturn) {
    msg!(&format!(
        "breaker-probe: {label} ec={} mm={} im={} risk_tier={} base_lots={} mark_ticks={}",
        margin.effective_collateral_quote_lots,
        margin.maintenance_margin_quote_lots,
        margin.initial_margin_quote_lots,
        margin.risk_tier,
        asset.base_lots,
        asset.mark_price_ticks
    ));
}

fn log_permission(label: &str, permission: &PermissionAccount) {
    msg!(&format!(
        "breaker-probe: permission {label} bits={} expires_at={} actions_remaining={}",
        permission.permission_bits(),
        permission.expires_at_timestamp(),
        permission.num_signer_actions_remaining()
    ));
}

fn log_position_authority(trader_account: &AccountInfo) -> ProgramResult {
    let data = trader_account.try_borrow_data()?;
    let header = TraderHeader::try_read_from_account_bytes(&data)
        .map_err(|_| custom(probe_error::BAD_ACCOUNT, "trader header"))?;
    let primary = header.position_authority == header.authority;
    msg!(&format!(
        "breaker-probe: trader position_authority_is_wallet={primary}"
    ));
    Ok(())
}
