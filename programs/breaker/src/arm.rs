//! `arm` (SPEC.md section 5). Signed by the trader wallet.
//!
//! Accounts:
//! 0. authority      signer, writable (pays rent for the rule account)
//! 1. rule           writable, PDA `["rule", trader_account]`
//! 2. trader_account Phoenix cross-margin trader account of the authority
//! 3. permission     Phoenix permission `["permission", authority, delegate]`
//! 4. global_config  Phoenix global configuration
//! 5. perp_asset_map Phoenix perp asset map (max leverage and maintenance factor)
//! 6. system_program

use borsh::{BorshDeserialize, BorshSerialize};
use phoenix_rise::accounts::permission::PermissionAccount;
use pinocchio::account_info::AccountInfo;
use pinocchio::instruction::{AccountMeta, Instruction, Seed, Signer};
use pinocchio::program_error::ProgramError;
use pinocchio::pubkey::{Pubkey, create_program_address, find_program_address};
use pinocchio::sysvars::Sysvar;
use pinocchio::sysvars::clock::Clock;
use pinocchio::sysvars::rent::Rent;
use pinocchio::{ProgramResult, msg};

use crate::checks::{
    load_global_config, market_risk, phoenix_id, require_perp_asset_map, require_trader_of,
    slippage_within_cap,
};
use crate::errors::{code, fail};
use crate::rule::{
    ALLOWED_ASSET_IDS, DELEGATE_SEED, PositionSide, RULE_LEN, RULE_SEED, Rule, STATUS_ARMED,
};

/// Phoenix `POSITION_AUTHORITY_PERMISSION` (1 << 13), SPEC.md section 6.
pub const POSITION_AUTHORITY_PERMISSION: u64 = 1 << 13;
pub const PERMISSION_SEED: &[u8] = b"permission";
const SYSTEM_PROGRAM_ID: Pubkey = [0u8; 32];

#[derive(Debug, Clone, BorshDeserialize, BorshSerialize)]
pub struct ArmParams {
    pub nonce: u64,
    pub asset_id: u32,
    pub side: PositionSide,
    pub threshold_bps: u32,
    pub max_base_lots: u64,
    pub min_base_lots: u64,
    pub max_slippage_bps: u16,
    pub expires_at: i64,
}

pub const ACCOUNT_COUNT: usize = 7;

pub fn process(accounts: &[AccountInfo], params: &ArmParams) -> ProgramResult {
    if accounts.len() != ACCOUNT_COUNT {
        return Err(fail(code::ACCOUNT_COUNT, "arm takes 7 accounts"));
    }
    let [authority, rule_account, trader_account, permission, global_config, perp_asset_map, system_program] =
        accounts
    else {
        return Err(fail(code::ACCOUNT_COUNT, "arm accounts"));
    };

    if !authority.is_signer() {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if system_program.key() != &SYSTEM_PROGRAM_ID {
        return Err(fail(code::PROGRAM_ID, "system program"));
    }
    require_trader_of(trader_account, authority.key())?;

    // Parameters.
    let now = Clock::get()?.unix_timestamp;
    if !ALLOWED_ASSET_IDS.contains(&params.asset_id) {
        return Err(fail(code::ASSET_NOT_ALLOWED, "asset is not on the allowlist"));
    }
    if params.threshold_bps <= 10_000 {
        return Err(fail(code::THRESHOLD, "threshold must be above 10000 bps"));
    }
    if params.min_base_lots == 0 || params.min_base_lots > params.max_base_lots {
        return Err(fail(code::LOT_RANGE, "need 0 < min_base_lots <= max_base_lots"));
    }
    if params.expires_at <= now {
        return Err(fail(code::EXPIRY, "expiry must be in the future"));
    }
    let config = load_global_config(global_config)?;
    require_perp_asset_map(perp_asset_map, &config)?;
    let risk = market_risk(perp_asset_map, params.asset_id)?;
    if !slippage_within_cap(params.max_slippage_bps, risk.max_leverage, risk.maintenance_factor_bps) {
        msg!(&format!(
            "breaker: slippage {} bps at max leverage {}x, maintenance factor {} bps is at or above the cap",
            params.max_slippage_bps, risk.max_leverage, risk.maintenance_factor_bps
        ));
        return Err(fail(code::SLIPPAGE_CAP, "slippage at or above the cap"));
    }

    // Delegate and its permission.
    let nonce_bytes = params.nonce.to_le_bytes();
    let (delegate, delegate_bump) = find_program_address(
        &[DELEGATE_SEED, trader_account.key().as_ref(), &nonce_bytes],
        &crate::ID,
    );
    check_permission(permission, authority.key(), &delegate, params.expires_at)?;

    // Rule account.
    let (rule_key, bump) =
        find_program_address(&[RULE_SEED, trader_account.key().as_ref()], &crate::ID);
    if rule_account.key() != &rule_key {
        return Err(fail(code::RULE_ADDRESS, "rule address"));
    }
    if rule_account.is_owned_by(&crate::ID) {
        let existing = {
            let data = rule_account.try_borrow_data()?;
            Rule::decode(&data)?
        };
        if existing.status == STATUS_ARMED && now < existing.expires_at {
            return Err(fail(code::RULE_STILL_ARMED, "an armed rule is never overwritten"));
        }
    } else if rule_account.is_owned_by(&SYSTEM_PROGRAM_ID) && rule_account.data_is_empty() {
        create_rule_account(authority, rule_account, system_program, trader_account.key(), bump)?;
    } else {
        return Err(fail(code::RULE_ADDRESS, "rule account has an unexpected owner"));
    }

    let rule = Rule {
        trader_account: *trader_account.key(),
        authority: *authority.key(),
        rent_recipient: *authority.key(),
        nonce: params.nonce,
        asset_id: params.asset_id,
        side: params.side,
        status: STATUS_ARMED,
        bump,
        delegate_bump,
        threshold_bps: params.threshold_bps,
        max_slippage_bps: params.max_slippage_bps,
        max_base_lots: params.max_base_lots,
        min_base_lots: params.min_base_lots,
        expires_at: params.expires_at,
    };
    let mut data = rule_account.try_borrow_mut_data()?;
    rule.encode(&mut data)?;
    msg!(&format!(
        "breaker: armed asset_id={} side={:?} threshold_bps={} max_base_lots={} min_base_lots={} max_slippage_bps={} expires_at={} nonce={}",
        rule.asset_id,
        rule.side,
        rule.threshold_bps,
        rule.max_base_lots,
        rule.min_base_lots,
        rule.max_slippage_bps,
        rule.expires_at,
        rule.nonce
    ));
    Ok(())
}

/// The permission is Phoenix's PDA for (authority, delegate) and carries
/// exactly the position-authority bit, the rule's expiry and one action.
#[inline(never)]
fn check_permission(
    permission: &AccountInfo,
    authority: &Pubkey,
    delegate: &Pubkey,
    expires_at: i64,
) -> ProgramResult {
    if !permission.is_owned_by(&phoenix_id()) {
        return Err(fail(code::PERMISSION_ADDRESS, "permission not owned by Phoenix"));
    }
    let data = permission.try_borrow_data()?;
    let account = PermissionAccount::try_from_account_bytes(&data)
        .map_err(|_| fail(code::PERMISSION_ADDRESS, "not a Phoenix permission account"))?;
    if &account.authority() != authority || &account.user() != delegate {
        return Err(fail(code::PERMISSION_ADDRESS, "permission is not for this wallet and delegate"));
    }
    let derived = create_program_address(
        &[PERMISSION_SEED, authority.as_ref(), delegate.as_ref(), &[account.bump()]],
        &phoenix_id(),
    )
    .map_err(|_| fail(code::PERMISSION_ADDRESS, "permission seeds"))?;
    if &derived != permission.key() {
        return Err(fail(code::PERMISSION_ADDRESS, "permission address"));
    }
    if account.permission_bits() != POSITION_AUTHORITY_PERMISSION {
        return Err(fail(code::PERMISSION_BITS, "permission must be exactly position authority"));
    }
    if account.expires_at_timestamp() != expires_at {
        return Err(fail(code::PERMISSION_EXPIRY, "permission expiry differs from the rule"));
    }
    if account.num_signer_actions_remaining() != 1 {
        return Err(fail(code::PERMISSION_ACTIONS, "permission must have exactly one action"));
    }
    Ok(())
}

/// Create the rule PDA. Works even if someone sent lamports to the address
/// first (a plain CreateAccount would fail): top up, allocate, assign.
#[inline(never)]
fn create_rule_account(
    payer: &AccountInfo,
    rule_account: &AccountInfo,
    system_program: &AccountInfo,
    trader_account: &Pubkey,
    bump: u8,
) -> ProgramResult {
    let bump_bytes = [bump];
    let seeds = [
        Seed::from(RULE_SEED),
        Seed::from(trader_account.as_ref()),
        Seed::from(bump_bytes.as_ref()),
    ];
    let signer = [Signer::from(&seeds)];

    let required = Rent::get()?.minimum_balance(RULE_LEN);
    let missing = required.saturating_sub(rule_account.lamports());
    if missing > 0 {
        let mut data = [0u8; 12];
        data[..4].copy_from_slice(&2u32.to_le_bytes()); // Transfer
        data[4..].copy_from_slice(&missing.to_le_bytes());
        let metas = [AccountMeta::writable_signer(payer.key()), AccountMeta::writable(rule_account.key())];
        let ix = Instruction { program_id: system_program.key(), data: &data, accounts: &metas };
        pinocchio::cpi::invoke(&ix, &[payer, rule_account])?;
    }

    let mut data = [0u8; 12];
    data[..4].copy_from_slice(&8u32.to_le_bytes()); // Allocate
    data[4..].copy_from_slice(&(RULE_LEN as u64).to_le_bytes());
    let metas = [AccountMeta::writable_signer(rule_account.key())];
    let ix = Instruction { program_id: system_program.key(), data: &data, accounts: &metas };
    pinocchio::cpi::invoke_signed(&ix, &[rule_account], &signer)?;

    let mut data = [0u8; 36];
    data[..4].copy_from_slice(&1u32.to_le_bytes()); // Assign
    data[4..].copy_from_slice(&crate::ID);
    let metas = [AccountMeta::writable_signer(rule_account.key())];
    let ix = Instruction { program_id: system_program.key(), data: &data, accounts: &metas };
    pinocchio::cpi::invoke_signed(&ix, &[rule_account], &signer)
}
