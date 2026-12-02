//! Checks on Phoenix accounts shared by arm, disarm and trip.

use phoenix_rise::accounts::global_config::GlobalConfig;
use phoenix_rise::accounts::perp_asset_map::PerpAssetMap;
use phoenix_rise::accounts::trader::TraderHeader;
use phoenix_rise::ix::constants::{PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_PROGRAM_ID};
use pinocchio::account_info::AccountInfo;
use pinocchio::program_error::ProgramError;
use pinocchio::pubkey::{Pubkey, find_program_address};

use crate::errors::{code, fail};

pub const TRADER_SEED: &[u8] = b"trader";

/// Taker fee used for the slippage cap, SPEC.md section 9: f = 0.035 %.
pub const TAKER_FEE_MICRO: u128 = 350;
const MICRO: u128 = 1_000_000;

pub fn phoenix_id() -> Pubkey {
    PHOENIX_PROGRAM_ID.to_bytes()
}

pub fn require_phoenix_owner(account: &AccountInfo, what: &str) -> Result<(), ProgramError> {
    if !account.is_owned_by(&phoenix_id()) {
        return Err(fail(code::PHOENIX_ACCOUNT, what));
    }
    Ok(())
}

/// "The trader account belongs to the signer" (SPEC.md section 5, arm).
///
/// - Owned by Phoenix, and the Trader discriminant checks out
///   (`TraderHeader::try_read_from_account_bytes`,
///   rise-public `rust/accounts/src/trader/mod.rs:256`).
/// - `TraderHeader.authority` equals the wallet
///   (`rust/accounts/src/trader/mod.rs:118`, `pub authority: [u8; 32]`).
/// - It is the cross-margin account: `trader_subaccount_index == 0`
///   (`rust/accounts/src/trader/mod.rs:126`; `CROSS_MARGIN_SUBACCOUNT_IDX = 0`
///   in `rust/api/src/trader_key.rs:11`).
/// - Its address is Phoenix's trader PDA for that wallet,
///   `["trader", authority, [pda_index, subaccount_index]]`
///   (`rust/api/src/trader_key.rs:27-29`).
#[inline(never)]
pub fn require_trader_of(trader_account: &AccountInfo, wallet: &Pubkey) -> Result<(), ProgramError> {
    if !trader_account.is_owned_by(&phoenix_id()) {
        return Err(fail(code::TRADER_ACCOUNT, "trader account not owned by Phoenix"));
    }
    let (pda_index, subaccount_index) = {
        let data = trader_account.try_borrow_data()?;
        let header = TraderHeader::try_read_from_account_bytes(&data)
            .map_err(|_| fail(code::TRADER_ACCOUNT, "not a Phoenix trader account"))?;
        if &header.authority != wallet {
            return Err(fail(code::TRADER_ACCOUNT, "trader account authority is not the signer"));
        }
        (header.trader_pda_index, header.trader_subaccount_index)
    };
    if subaccount_index != 0 {
        return Err(fail(code::NOT_CROSS_MARGIN, "trader account is not the cross-margin account"));
    }
    let (derived, _) = find_program_address(
        &[TRADER_SEED, wallet.as_ref(), &[pda_index, subaccount_index]],
        &phoenix_id(),
    );
    if &derived != trader_account.key() {
        return Err(fail(code::TRADER_ACCOUNT, "trader account address"));
    }
    Ok(())
}

/// Phoenix's global configuration account: constant address, Phoenix-owned.
#[inline(never)]
pub fn load_global_config(account: &AccountInfo) -> Result<GlobalConfig, ProgramError> {
    if account.key() != &PHOENIX_GLOBAL_CONFIGURATION.to_bytes() {
        return Err(fail(code::PHOENIX_ACCOUNT, "global config address"));
    }
    require_phoenix_owner(account, "global config owner")?;
    let data = account.try_borrow_data()?;
    GlobalConfig::try_from_account_bytes(&data)
        .map_err(|_| fail(code::PHOENIX_ACCOUNT, "global config data"))
}

/// The perp asset map named by the global configuration.
pub fn require_perp_asset_map(
    account: &AccountInfo,
    global_config: &GlobalConfig,
) -> Result<(), ProgramError> {
    if account.key() != &global_config.perp_asset_map_key() {
        return Err(fail(code::PHOENIX_ACCOUNT, "perp asset map address"));
    }
    require_phoenix_owner(account, "perp asset map owner")
}

/// Highest max leverage of the market, i.e. leverage tier 0. Tiers are
/// non-increasing (rise-public `rust/math/src/leverage_tiers.rs:55`), so tier 0
/// gives the smallest maintenance rate and the tightest slippage cap.
#[inline(never)]
pub fn max_leverage(perp_asset_map: &AccountInfo, asset_id: u32) -> Result<u64, ProgramError> {
    let data = perp_asset_map.try_borrow_data()?;
    let map = PerpAssetMap::try_from_account_bytes(&data)
        .map_err(|_| fail(code::PHOENIX_ACCOUNT, "perp asset map data"))?;
    for entry in map.iter() {
        let entry = entry.map_err(|_| fail(code::PHOENIX_ACCOUNT, "perp asset map entry"))?;
        if entry.metadata.static_market_params().asset_id() == asset_id {
            let leverage = entry.metadata.risk_params().leverage_tiers[0].max_leverage.as_inner();
            if leverage == 0 {
                return Err(fail(code::MARKET_NOT_FOUND, "market has no leverage tier"));
            }
            return Ok(leverage);
        }
    }
    Err(fail(code::MARKET_NOT_FOUND, "market not in perp asset map"))
}

/// SPEC.md section 9: the dollar buffer grows only if s + f < 1 / (2 L).
/// In integers: (s_bps * 100 + f_micro) * 2 * L < 1_000_000.
pub fn slippage_within_cap(max_slippage_bps: u16, max_leverage: u64) -> bool {
    let cost_micro = (max_slippage_bps as u128) * 100 + TAKER_FEE_MICRO;
    cost_micro * 2 * (max_leverage as u128) < MICRO
}
