#![allow(dead_code, unused_imports)]

pub mod arm;
pub mod checks;
#[cfg(feature = "upstream-example")]
mod close_position;
#[cfg(feature = "upstream-example")]
mod common;
mod cpi;
pub mod disarm;
pub mod errors;
pub mod rule;
pub mod trip;
#[cfg(feature = "upstream-example")]
mod state_views;
#[cfg(feature = "gate-probe")]
pub mod trip_probe;
#[cfg(feature = "upstream-example")]
mod withdraw_all;

use borsh::{BorshDeserialize, BorshSerialize};
#[cfg(feature = "upstream-example")]
use close_position::ClosePositionContext;
use phoenix_rise::ix::constants::compute_discriminant;
pub use phoenix_rise::ix::types::{SelfTradeBehavior, Side};
use pinocchio::account_info::AccountInfo;
use pinocchio::program_error::ProgramError;
use pinocchio::pubkey::Pubkey;
use pinocchio::{ProgramResult, entrypoint, msg};
#[cfg(feature = "upstream-example")]
use withdraw_all::WithdrawAllCollateralContext;

// Breaker's program address (SPEC.md 11d). The keypair is held by the owner outside
// the repo. packages/core/src/program-id.ts must match (tested there).
pinocchio_pubkey::declare_id!("FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro");

entrypoint!(process_instruction);

#[cfg(feature = "upstream-example")]
#[derive(Debug, Clone, Copy, BorshDeserialize, BorshSerialize, PartialEq, Eq)]
pub enum WithdrawMode {
    AllFreeCollateral,
    OrderFreeCollateralDelta,
}

#[cfg(feature = "upstream-example")]
#[derive(Debug, Clone, BorshDeserialize, BorshSerialize)]
pub struct ClosePositionAndWithdrawParams {
    pub withdraw_mode: WithdrawMode,
    pub side: Side,
    pub price_in_ticks: Option<u64>,
    pub num_base_lots: u64,
    pub num_quote_lots: Option<u64>,
    pub min_base_lots_to_fill: u64,
    pub min_quote_lots_to_fill: u64,
    pub self_trade_behavior: SelfTradeBehavior,
    pub match_limit: Option<u64>,
    pub client_order_id: u128,
    pub last_valid_slot: Option<u64>,
    pub cancel_existing: bool,
    pub global_trader_index_count: u8,
    pub active_trader_buffer_count: u8,
}

#[cfg(feature = "upstream-example")]
#[derive(Debug, Clone, BorshDeserialize, BorshSerialize)]
pub struct WithdrawAllCollateralParams {
    pub global_trader_index_count: u8,
    pub active_trader_buffer_count: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PhoenixCloseAndWithdrawInstruction {
    #[cfg(feature = "upstream-example")]
    ClosePositionAndWithdraw,
    #[cfg(feature = "upstream-example")]
    ClosePositionAndWithdrawWithBuilders,
    #[cfg(feature = "upstream-example")]
    WithdrawAllCollateral,
    Arm,
    Disarm,
    Trip,
    #[cfg(feature = "gate-probe")]
    TripProbe,
}

impl PhoenixCloseAndWithdrawInstruction {
    fn from_tag(tag: &[u8]) -> Option<Self> {
        if tag == compute_discriminant("global:arm") {
            return Some(Self::Arm);
        }
        if tag == compute_discriminant("global:disarm") {
            return Some(Self::Disarm);
        }
        if tag == compute_discriminant("global:trip") {
            return Some(Self::Trip);
        }
        #[cfg(feature = "gate-probe")]
        if tag == compute_discriminant("global:trip_probe") {
            return Some(Self::TripProbe);
        }
        #[cfg(feature = "upstream-example")]
        if tag == compute_discriminant("global:close_position_and_withdraw") {
            return Some(Self::ClosePositionAndWithdraw);
        }
        #[cfg(feature = "upstream-example")]
        if tag == compute_discriminant("global:close_position_and_withdraw_with_builders") {
            return Some(Self::ClosePositionAndWithdrawWithBuilders);
        }
        #[cfg(feature = "upstream-example")]
        if tag == compute_discriminant("global:withdraw_all_collateral") {
            return Some(Self::WithdrawAllCollateral);
        }
        None
    }
}

#[inline(always)]
pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    instruction_data: &[u8],
) -> ProgramResult {
    if program_id != &ID {
        return Err(ProgramError::IncorrectProgramId);
    }
    if instruction_data.len() < 8 {
        msg!("close-position-and-withdraw: missing instruction discriminator");
        return Err(ProgramError::InvalidInstructionData);
    }

    let (tag, data) = instruction_data.split_at(8);
    let instruction = PhoenixCloseAndWithdrawInstruction::from_tag(tag).ok_or_else(|| {
        msg!("close-position-and-withdraw: unknown instruction discriminator");
        ProgramError::InvalidInstructionData
    })?;

    match instruction {
        PhoenixCloseAndWithdrawInstruction::Arm => {
            let params = arm::ArmParams::try_from_slice(data).map_err(|_| {
                msg!("breaker: invalid arm params");
                ProgramError::InvalidInstructionData
            })?;
            arm::process(accounts, &params)
        }
        PhoenixCloseAndWithdrawInstruction::Disarm => {
            if !data.is_empty() {
                msg!("breaker: disarm takes no data");
                return Err(ProgramError::InvalidInstructionData);
            }
            disarm::process(accounts)
        }
        PhoenixCloseAndWithdrawInstruction::Trip => {
            // Accounts only: no caller-supplied parameters.
            if !data.is_empty() {
                msg!("breaker: trip takes no data");
                return Err(ProgramError::InvalidInstructionData);
            }
            trip::process(accounts)
        }
        #[cfg(feature = "upstream-example")]
        PhoenixCloseAndWithdrawInstruction::ClosePositionAndWithdraw => {
            let params = ClosePositionAndWithdrawParams::try_from_slice(data).map_err(|_| {
                msg!("close-position-and-withdraw: invalid close-position params");
                ProgramError::InvalidInstructionData
            })?;
            let context = ClosePositionContext::load(
                accounts,
                params.global_trader_index_count as usize,
                params.active_trader_buffer_count as usize,
                false,
            )?;
            context.invoke(&params)
        }
        #[cfg(feature = "upstream-example")]
        PhoenixCloseAndWithdrawInstruction::ClosePositionAndWithdrawWithBuilders => {
            let params = ClosePositionAndWithdrawParams::try_from_slice(data).map_err(|_| {
                msg!("close-position-and-withdraw: invalid close-position params");
                ProgramError::InvalidInstructionData
            })?;
            let context = ClosePositionContext::load(
                accounts,
                params.global_trader_index_count as usize,
                params.active_trader_buffer_count as usize,
                true,
            )?;
            context.invoke(&params)
        }
        #[cfg(feature = "upstream-example")]
        PhoenixCloseAndWithdrawInstruction::WithdrawAllCollateral => {
            let params = WithdrawAllCollateralParams::try_from_slice(data).map_err(|_| {
                msg!("close-position-and-withdraw: invalid withdraw-all params");
                ProgramError::InvalidInstructionData
            })?;
            let context = WithdrawAllCollateralContext::load(
                accounts,
                params.global_trader_index_count as usize,
                params.active_trader_buffer_count as usize,
            )?;
            context.invoke()
        }
        #[cfg(feature = "gate-probe")]
        PhoenixCloseAndWithdrawInstruction::TripProbe => {
            let params = trip_probe::TripProbeParams::try_from_slice(data).map_err(|_| {
                msg!("breaker-probe: invalid trip-probe params");
                ProgramError::InvalidInstructionData
            })?;
            trip_probe::process(accounts, &params)
        }
    }
}
