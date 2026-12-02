#[cfg(feature = "upstream-example")]
use phoenix_rise::cpi as rise_cpi;
#[cfg(feature = "upstream-example")]
use phoenix_rise::ix::PhoenixIxError;
#[cfg(feature = "upstream-example")]
use phoenix_rise::ix::types::Instruction;
use pinocchio::account_info::AccountInfo;
#[cfg(feature = "upstream-example")]
use pinocchio::instruction::AccountMeta;
use pinocchio::program_error::ProgramError;
use pinocchio::pubkey::Pubkey;
use pinocchio::{ProgramResult, msg};
use solana_pubkey::Pubkey as SolanaPubkey;

pub(crate) const MAX_CPI_ACCOUNTS: usize = 64;
#[cfg(feature = "upstream-example")]
pub(crate) const MAX_FLIGHT_PROXY_ACCOUNTS: usize = 96;

#[cfg(feature = "upstream-example")]
pub(crate) fn invoke_rise_ix<const MAX_ACCOUNTS: usize>(
    ix: &Instruction,
    program: &AccountInfo,
    accounts: &[&AccountInfo],
) -> ProgramResult {
    let mut metas: [AccountMeta<'_>; MAX_ACCOUNTS] =
        core::array::from_fn(|_| AccountMeta::readonly(program.key()));

    if let Err(error) = rise_cpi::invoke_instruction(ix, program, accounts, &mut metas) {
        match error {
            ProgramError::IncorrectProgramId => {
                msg!("breaker: CPI program account mismatch");
            }
            ProgramError::NotEnoughAccountKeys => {
                msg!("breaker: CPI account count mismatch");
            }
            ProgramError::InvalidAccountData => {
                msg!("breaker: CPI account key mismatch");
            }
            _ => {}
        }
        return Err(error);
    }
    Ok(())
}

pub(crate) fn check_key(account: &AccountInfo, expected: &SolanaPubkey) -> ProgramResult {
    if to_solana_pubkey(account.key()) != *expected {
        msg!("breaker: account key mismatch");
        return Err(ProgramError::InvalidAccountData);
    }
    Ok(())
}

pub(crate) fn check_program_id(
    account: &AccountInfo,
    expected: &SolanaPubkey,
    label: &'static str,
) -> ProgramResult {
    if to_solana_pubkey(account.key()) != *expected {
        msg!(&format!(
            "breaker: {label} program id mismatch"
        ));
        return Err(ProgramError::IncorrectProgramId);
    }
    Ok(())
}

#[cfg(feature = "upstream-example")]
pub(crate) fn to_solana_pubkeys(accounts: &[AccountInfo]) -> Vec<SolanaPubkey> {
    accounts
        .iter()
        .map(|account| to_solana_pubkey(account.key()))
        .collect()
}

pub(crate) fn to_solana_pubkey(key: &Pubkey) -> SolanaPubkey {
    SolanaPubkey::new_from_array(*key)
}

#[cfg(feature = "upstream-example")]
pub(crate) fn map_ix_error(_error: PhoenixIxError) -> ProgramError {
    ProgramError::InvalidInstructionData
}
