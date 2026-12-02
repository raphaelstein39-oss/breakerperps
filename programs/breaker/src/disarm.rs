//! `disarm` (SPEC.md section 5). Signed by the stored authority only. Closes
//! the rule account and sends the rent to the stored rent recipient.
//!
//! Accounts:
//! 0. authority      signer
//! 1. rule           writable
//! 2. trader_account the rule's Phoenix trader account
//! 3. rent_recipient writable, the rule's stored rent recipient

use pinocchio::account_info::AccountInfo;
use pinocchio::program_error::ProgramError;
use pinocchio::{ProgramResult, msg};

use crate::checks::require_trader_of;
use crate::errors::{code, fail};
use crate::rule::load_rule;

pub const ACCOUNT_COUNT: usize = 4;

pub fn process(accounts: &[AccountInfo]) -> ProgramResult {
    let [authority, rule_account, trader_account, rent_recipient] = accounts else {
        return Err(fail(code::ACCOUNT_COUNT, "disarm takes 4 accounts"));
    };
    if !authority.is_signer() {
        return Err(ProgramError::MissingRequiredSignature);
    }
    let rule = load_rule(rule_account)?;
    if &rule.authority != authority.key() {
        return Err(fail(code::WRONG_AUTHORITY, "only the rule's authority can disarm"));
    }
    if &rule.trader_account != trader_account.key() {
        return Err(fail(code::TRADER_ACCOUNT, "trader account is not the rule's"));
    }
    require_trader_of(trader_account, authority.key())?;
    if &rule.rent_recipient != rent_recipient.key() {
        return Err(fail(code::WRONG_RENT_RECIPIENT, "rent recipient is not the rule's"));
    }
    if rent_recipient.key() == rule_account.key() {
        return Err(fail(code::DUPLICATE_ACCOUNT, "rent recipient is the rule account"));
    }

    let lamports = rule_account.lamports();
    {
        let mut to = rent_recipient.try_borrow_mut_lamports()?;
        *to = to
            .checked_add(lamports)
            .ok_or_else(|| fail(code::MATH, "rent recipient lamports"))?;
    }
    *rule_account.try_borrow_mut_lamports()? = 0;
    rule_account.close()?;
    msg!("breaker: disarmed");
    Ok(())
}
