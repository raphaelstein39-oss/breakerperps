//! `trip` (SPEC.md section 5). Permissionless, takes accounts only. Every
//! account is untrusted input and is checked before the first CPI.
//!
//! Accounts:
//! 0. rule            writable
//! 1. phoenix_program
//! 2. hawkeye_program
//! 3. log_authority   Phoenix log authority
//! 4. global_config   writable (rise-public `rust/ix/src/cpi.rs` line 1119)
//! 5. delegate        PDA `["delegate", trader_account, nonce]`
//! 6. permission      writable, Phoenix `["permission", authority, delegate]`
//! 7. trader_account  writable, the rule's trader account
//! 8. perp_asset_map  writable
//! 9. orderbook       writable, the rule's market
//! 10. spline         writable, the orderbook's spline collection
//! 11.. writable (`cpi.rs` 1125-1132): global trader index accounts (header
//!      first, then by count), then active trader buffer accounts (likewise)

use phoenix_rise::accounts::PhoenixAccount;
use phoenix_rise::accounts::multi_arena::MultiArenaHeader;
use phoenix_rise::accounts::orderbook::Orderbook;
use phoenix_rise::accounts::permission::PermissionAccount;
use phoenix_rise::accounts::spline_collection::SplineCollection;
use phoenix_rise::ix;
use phoenix_rise::ix::HawkeyeInstruction;
use phoenix_rise::ix::constants::{PHOENIX_LOG_AUTHORITY, PHOENIX_PROGRAM_ID};
use phoenix_rise::ix::hawkeye::{
    HawkeyeReturnData, ViewAssetReturn, ViewMarginReturn, decode_hawkeye_return_data,
};
use phoenix_rise::ix::types::{OrderFlags, SelfTradeBehavior, Side};
use pinocchio::account_info::AccountInfo;
use pinocchio::cpi::ReturnData;
use pinocchio::instruction::{AccountMeta, Seed, Signer};
use pinocchio::program_error::ProgramError;
use pinocchio::pubkey::{Pubkey, create_program_address, find_program_address};
use pinocchio::sysvars::Sysvar;
use pinocchio::sysvars::clock::Clock;
use pinocchio::{ProgramResult, msg};

use crate::arm::PERMISSION_SEED;
use crate::checks::{load_global_config, phoenix_id, require_perp_asset_map, require_phoenix_owner};
use crate::errors::{code, fail};
use crate::rule::{
    DELEGATE_SEED, PositionSide, Rule, STATUS, STATUS_ARMED, STATUS_TRIPPED, delegate_address,
    load_rule,
};

pub const FIXED_ACCOUNT_COUNT: usize = 11;
/// The order's `last_valid_slot` is the current slot plus this.
pub const ORDER_SLOT_WINDOW: u64 = 2;
const BPS: u128 = 10_000;
/// Upper bound for the account list of one Phoenix or Hawkeye CPI.
const MAX_CPI_ACCOUNTS: usize = 64;

/// Arena seeds, rise-public `rust/accounts/src/pda.rs` lines 7 to 14.
pub const GTI_SEED: &[u8] = b"global_trader_index";
pub const ATB_SEED: &[u8] = b"active_trader_buffer";

/// Seeds of arena `index` of a group: the prefix and the index as u16 little
/// endian. Index 0 is the header. Checked against the SDK in `tests/arena_pda.rs`.
pub fn arena_seeds(seed: &[u8], index: usize) -> (&[u8], [u8; 2]) {
    (seed, (index as u16).to_le_bytes())
}

struct TripAccounts<'a> {
    rule: &'a AccountInfo,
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
    global_trader_index: &'a [AccountInfo],
    active_trader_buffer: &'a [AccountInfo],
}

pub fn process(accounts: &[AccountInfo]) -> ProgramResult {
    let (a, rule) = validate(accounts)?;

    // 4. Margin before; trip only below the threshold.
    let margin_before = read_margin(&a)?;
    let ec0 = margin_before.effective_collateral_quote_lots as i128;
    let mm0 = margin_before.maintenance_margin_quote_lots as i128;
    let below = ec0
        .checked_mul(BPS as i128)
        .zip((rule.threshold_bps as i128).checked_mul(mm0))
        .map(|(lhs, rhs)| lhs < rhs)
        .ok_or_else(|| fail(code::MATH, "threshold"))?;
    if !below {
        msg!(&format!(
            "breaker: not below threshold ec={} mm={} threshold_bps={}",
            ec0, mm0, rule.threshold_bps
        ));
        return Err(fail(code::ABOVE_THRESHOLD, "account is not below the threshold"));
    }

    // 5. Position on the rule's side, at least the minimum.
    let asset_before = read_asset(&a, rule.asset_id)?;
    let size_before = asset_before.base_lots as i128;
    let on_side = match rule.side {
        PositionSide::Long => size_before > 0,
        PositionSide::Short => size_before < 0,
    };
    if !on_side {
        return Err(fail(code::NO_POSITION_ON_SIDE, "no position on the rule's side"));
    }
    let size_abs = size_before.unsigned_abs();
    if size_abs < rule.min_base_lots as u128 {
        return Err(fail(code::POSITION_BELOW_MIN, "position is smaller than the minimum fill"));
    }

    // 6. Price limit, rounded toward the tighter side.
    let limit_ticks = price_limit(rule.side, rule.max_slippage_bps, asset_before.mark_price_ticks)?;

    // 7. The order: opposite side, reduce-only, signed by the delegate.
    let num_base_lots = (rule.max_base_lots as u128).min(size_abs) as u64;
    let last_valid_slot = Clock::get()?
        .slot
        .checked_add(ORDER_SLOT_WINDOW)
        .ok_or_else(|| fail(code::MATH, "slot"))?;
    msg!(&format!(
        "breaker: trip before ec={} mm={} base_lots={} mark_ticks={} order_lots={} min_fill={} limit_ticks={}",
        ec0, mm0, size_before, asset_before.mark_price_ticks, num_base_lots, rule.min_base_lots, limit_ticks
    ));
    place_order(&a, &rule, num_base_lots, limit_ticks, last_valid_slot)?;

    // 8 and 9. Fresh reads after the order.
    let margin_after = read_margin(&a)?;
    let asset_after = read_asset(&a, rule.asset_id)?;
    post_check(&rule, &margin_before, &asset_before, &margin_after, &asset_after)?;

    // 10. Only now mark the rule tripped.
    let mut data = a.rule.try_borrow_mut_data()?;
    if data[STATUS] != STATUS_ARMED {
        return Err(fail(code::NOT_ARMED, "rule changed during trip"));
    }
    data[STATUS] = STATUS_TRIPPED;
    msg!(&format!(
        "breaker: tripped after ec={} mm={} base_lots={}",
        margin_after.effective_collateral_quote_lots,
        margin_after.maintenance_margin_quote_lots,
        asset_after.base_lots
    ));
    Ok(())
}

/// Steps 1 to 3 of SPEC.md section 5: everything checked before any CPI.
#[inline(never)]
fn validate(accounts: &[AccountInfo]) -> Result<(TripAccounts<'_>, Rule), ProgramError> {
    if accounts.len() < FIXED_ACCOUNT_COUNT + 2 {
        return Err(fail(code::ACCOUNT_COUNT, "trip accounts"));
    }
    let rule_account = &accounts[0];
    if !rule_account.is_writable() {
        return Err(fail(code::RULE_ADDRESS, "rule account must be writable"));
    }
    let rule = load_rule(rule_account)?;

    // 1. Armed and not expired, on the on-chain clock.
    if rule.status != STATUS_ARMED {
        return Err(fail(code::NOT_ARMED, "rule is not armed"));
    }
    if Clock::get()?.unix_timestamp >= rule.expires_at {
        return Err(fail(code::EXPIRED, "rule has expired"));
    }

    // 2. Program IDs against constants.
    if accounts[1].key() != &PHOENIX_PROGRAM_ID.to_bytes() {
        return Err(fail(code::PROGRAM_ID, "Phoenix program id"));
    }
    if accounts[2].key() != &ix::HAWKEYE_PROGRAM_ID.to_bytes() {
        return Err(fail(code::PROGRAM_ID, "Hawkeye program id"));
    }

    // 3. Accounts against each other and against the rule.
    let trader_account = &accounts[7];
    if trader_account.key() != &rule.trader_account {
        return Err(fail(code::TRADER_ACCOUNT, "trader account is not the rule's"));
    }
    require_phoenix_owner(trader_account, "trader account owner")?;

    if accounts[3].key() != &PHOENIX_LOG_AUTHORITY.to_bytes() {
        return Err(fail(code::PHOENIX_ACCOUNT, "log authority"));
    }
    let config = load_global_config(&accounts[4])?;

    let delegate = &accounts[5];
    if delegate.key() != &delegate_address(&rule)? {
        return Err(fail(code::DELEGATE, "delegate is not the rule's delegate"));
    }
    check_permission_address(&accounts[6], &rule.authority, delegate.key())?;

    require_perp_asset_map(&accounts[8], &config)?;
    check_market(&accounts[9], &accounts[10], rule.asset_id)?;

    // Global trader index and active trader buffer: header from the global
    // configuration, arena count from the header, arenas at their PDAs.
    let gti_start = FIXED_ACCOUNT_COUNT;
    let gti_count = arena_group(
        &accounts[gti_start..],
        &config.global_trader_index_header_key(),
        PhoenixAccount::GlobalTraderIndexHeader,
        GTI_SEED,
    )?;
    let atb_start = gti_start + gti_count;
    let atb_count = arena_group(
        accounts.get(atb_start..).unwrap_or(&[]),
        &config.active_trader_buffer_header_key(),
        PhoenixAccount::ActiveTraderBufferHeader,
        ATB_SEED,
    )?;
    let end = atb_start + atb_count;
    if accounts.len() != end {
        return Err(fail(code::ACCOUNT_COUNT, "trip account count"));
    }

    // No account in two roles.
    for i in 0..accounts.len() {
        for j in (i + 1)..accounts.len() {
            if accounts[i].key() == accounts[j].key() {
                return Err(fail(code::DUPLICATE_ACCOUNT, "an account appears in two roles"));
            }
        }
    }

    let a = TripAccounts {
        rule: rule_account,
        phoenix_program: &accounts[1],
        hawkeye_program: &accounts[2],
        log_authority: &accounts[3],
        global_config: &accounts[4],
        delegate,
        permission: &accounts[6],
        trader_account,
        perp_asset_map: &accounts[8],
        orderbook: &accounts[9],
        spline_collection: &accounts[10],
        global_trader_index: &accounts[gti_start..atb_start],
        active_trader_buffer: &accounts[atb_start..end],
    };
    Ok((a, rule))
}

#[inline(never)]
fn check_permission_address(
    permission: &AccountInfo,
    authority: &Pubkey,
    delegate: &Pubkey,
) -> ProgramResult {
    require_phoenix_owner(permission, "permission owner")?;
    let bump = {
        let data = permission.try_borrow_data()?;
        let account = PermissionAccount::try_from_account_bytes(&data)
            .map_err(|_| fail(code::PERMISSION_ADDRESS, "not a Phoenix permission account"))?;
        account.bump()
    };
    let derived = create_program_address(
        &[PERMISSION_SEED, authority.as_ref(), delegate.as_ref(), &[bump]],
        &phoenix_id(),
    )
    .map_err(|_| fail(code::PERMISSION_ADDRESS, "permission seeds"))?;
    if &derived != permission.key() {
        return Err(fail(code::PERMISSION_ADDRESS, "permission is not the rule delegate's"));
    }
    Ok(())
}

/// Orderbook: Phoenix-owned orderbook of the rule's asset
/// (`OrderbookHeader.asset_id`, rise-public `rust/accounts/src/orderbook/header.rs:97`).
/// Spline: Phoenix-owned spline collection whose market is that orderbook
/// (`SplineCollection::market`, `rust/accounts/src/spline_collection.rs:384`).
#[inline(never)]
fn check_market(orderbook: &AccountInfo, spline: &AccountInfo, asset_id: u32) -> ProgramResult {
    require_phoenix_owner(orderbook, "orderbook owner")?;
    {
        let data = orderbook.try_borrow_data()?;
        let book = Orderbook::try_from_account_bytes(&data)
            .map_err(|_| fail(code::MARKET_ACCOUNT, "not a Phoenix orderbook"))?;
        if book.header.asset_id != asset_id {
            return Err(fail(code::MARKET_ACCOUNT, "orderbook is not the rule's market"));
        }
    }
    require_phoenix_owner(spline, "spline owner")?;
    let data = spline.try_borrow_data()?;
    let collection = SplineCollection::try_from_account_bytes(&data)
        .map_err(|_| fail(code::MARKET_ACCOUNT, "not a Phoenix spline collection"))?;
    if &collection.market() != orderbook.key() {
        return Err(fail(code::MARKET_ACCOUNT, "spline collection is not the orderbook's"));
    }
    Ok(())
}

/// A multi-arena group: the header account equals the key in the global
/// configuration (`rust/accounts/src/global_config.rs:191-196`), the arena
/// count comes from its header (`num_arenas`, `rust/accounts/src/multi_arena.rs:44`),
/// and arena `i >= 1` is Phoenix's PDA `[seed, i as u16 LE]`
/// (`rust/accounts/src/pda.rs:7-14`). Returns the account count.
#[inline(never)]
fn arena_group(
    accounts: &[AccountInfo],
    header_key: &Pubkey,
    kind: PhoenixAccount,
    seed: &[u8],
) -> Result<usize, ProgramError> {
    let header = accounts
        .first()
        .ok_or_else(|| fail(code::ACCOUNT_COUNT, "missing arena header"))?;
    if header.key() != header_key {
        return Err(fail(code::PHOENIX_ACCOUNT, "arena header address"));
    }
    require_phoenix_owner(header, "arena header owner")?;
    let count = {
        let data = header.try_borrow_data()?;
        MultiArenaHeader::try_from_account_bytes("arena", &data, kind.discriminant())
            .map_err(|_| fail(code::PHOENIX_ACCOUNT, "arena header data"))?
            .num_arenas() as usize
    };
    if count == 0 || accounts.len() < count {
        return Err(fail(code::ACCOUNT_COUNT, "arena accounts"));
    }
    for (index, arena) in accounts.iter().enumerate().take(count).skip(1) {
        let (prefix, index_bytes) = arena_seeds(seed, index);
        let (derived, _) = find_program_address(&[prefix, &index_bytes], &phoenix_id());
        if arena.key() != &derived {
            return Err(fail(code::PHOENIX_ACCOUNT, "arena address"));
        }
        require_phoenix_owner(arena, "arena owner")?;
    }
    Ok(count)
}

/// Long sells no lower than mark * (1 - s), rounded up; short buys no higher
/// than mark * (1 + s), rounded down. Both round toward the tighter limit.
pub fn price_limit(side: PositionSide, slippage_bps: u16, mark_price_ticks: u64) -> Result<u64, ProgramError> {
    let s = slippage_bps as u128;
    if s >= BPS {
        return Err(fail(code::MATH, "slippage"));
    }
    let mark = mark_price_ticks as u128;
    let limit = match side {
        PositionSide::Long => mark
            .checked_mul(BPS - s)
            .ok_or_else(|| fail(code::MATH, "limit"))?
            .div_ceil(BPS),
        PositionSide::Short => {
            mark.checked_mul(BPS + s).ok_or_else(|| fail(code::MATH, "limit"))? / BPS
        }
    };
    if limit == 0 {
        return Err(fail(code::MATH, "zero limit"));
    }
    u64::try_from(limit).map_err(|_| fail(code::MATH, "limit"))
}

pub fn post_check(
    rule: &Rule,
    margin_before: &ViewMarginReturn,
    asset_before: &ViewAssetReturn,
    margin_after: &ViewMarginReturn,
    asset_after: &ViewAssetReturn,
) -> ProgramResult {
    let before = asset_before.base_lots as i128;
    let after = asset_after.base_lots as i128;
    if after != 0 && after.signum() != before.signum() {
        return Err(fail(code::DIRECTION_CHANGED, "position changed direction"));
    }
    let shrink = before.abs() - after.abs();
    if shrink < rule.min_base_lots as i128 {
        return Err(fail(code::SHRANK_TOO_LITTLE, "position shrank less than the minimum"));
    }
    if shrink > rule.max_base_lots as i128 {
        return Err(fail(code::SHRANK_TOO_MUCH, "position shrank more than the maximum"));
    }
    let ec0 = margin_before.effective_collateral_quote_lots as i128;
    let mm0 = margin_before.maintenance_margin_quote_lots as i128;
    let ec1 = margin_after.effective_collateral_quote_lots as i128;
    let mm1 = margin_after.maintenance_margin_quote_lots as i128;
    let improved = if mm1 == 0 {
        ec1 > 0
    } else {
        let lhs = ec1.checked_mul(mm0).ok_or_else(|| fail(code::MATH, "buffer lhs"))?;
        let rhs = ec0.checked_mul(mm1).ok_or_else(|| fail(code::MATH, "buffer rhs"))?;
        lhs > rhs
    };
    if !improved {
        return Err(fail(code::BUFFER_NOT_IMPROVED, "buffer did not improve"));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// CPIs

#[inline(never)]
fn place_order(
    a: &TripAccounts<'_>,
    rule: &Rule,
    num_base_lots: u64,
    limit_ticks: u64,
    last_valid_slot: u64,
) -> ProgramResult {
    let side = match rule.side {
        PositionSide::Long => Side::Ask,
        PositionSide::Short => Side::Bid,
    };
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
    let nonce_bytes = rule.nonce.to_le_bytes();
    let bump = [rule.delegate_bump];
    let seeds = [
        Seed::from(DELEGATE_SEED),
        Seed::from(rule.trader_account.as_ref()),
        Seed::from(nonce_bytes.as_ref()),
        Seed::from(bump.as_ref()),
    ];
    let signer = Signer::from(&seeds);
    order.invoke_signed(
        ix::cpi::phoenix::PlaceMarketOrderDelegatedArgs {
            side,
            price_in_ticks: Some(limit_ticks),
            num_base_lots,
            num_quote_lots: None,
            min_base_lots_to_fill: rule.min_base_lots,
            min_quote_lots_to_fill: 0,
            // Owner decision, 2 December (SPEC.md section 5 step 7): Phoenix
            // cancels the trader's own resting order if the reducing order
            // would trade against it, and the trip goes on.
            self_trade_behavior: SelfTradeBehavior::CancelProvide,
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
fn invoke_view_margin(a: &TripAccounts<'_>) -> ProgramResult {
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
fn take_hawkeye_return() -> Result<HawkeyeReturnData, ProgramError> {
    read_hawkeye_return(pinocchio::cpi::get_return_data())
}

/// Return data must come from Hawkeye; the decoder checks magic and length
/// (rise-public `rust/ix/src/hawkeye.rs`, `decode_hawkeye_return_data`).
fn read_hawkeye_return(return_data: Option<ReturnData>) -> Result<HawkeyeReturnData, ProgramError> {
    let return_data = return_data.ok_or_else(|| fail(code::HAWKEYE_RETURN, "no return data"))?;
    if return_data.program_id() != &ix::HAWKEYE_PROGRAM_ID.to_bytes() {
        return Err(fail(code::HAWKEYE_RETURN, "return data not from Hawkeye"));
    }
    decode_hawkeye_return_data(return_data.as_slice())
        .map_err(|_| fail(code::HAWKEYE_RETURN, "bad Hawkeye return data"))
}

#[inline(never)]
fn read_margin(a: &TripAccounts<'_>) -> Result<ViewMarginReturn, ProgramError> {
    invoke_view_margin(a)?;
    match take_hawkeye_return()? {
        HawkeyeReturnData::Margin(margin) => Ok(margin),
        _ => Err(fail(code::HAWKEYE_RETURN, "expected a margin return")),
    }
}

#[inline(never)]
fn read_asset(a: &TripAccounts<'_>, asset_id: u32) -> Result<ViewAssetReturn, ProgramError> {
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
        _ => Err(fail(code::HAWKEYE_RETURN, "expected an asset return for the rule's asset")),
    }
}
