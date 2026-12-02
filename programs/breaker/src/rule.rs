//! The rule account (SPEC.md section 4). PDA `["rule", trader_account]`,
//! fixed little-endian layout, 8-byte discriminator.

use borsh::{BorshDeserialize, BorshSerialize};
use pinocchio::account_info::AccountInfo;
use pinocchio::program_error::ProgramError;
use pinocchio::pubkey::{Pubkey, create_program_address};

use crate::errors::{code, fail};

pub const RULE_SEED: &[u8] = b"rule";
pub const DELEGATE_SEED: &[u8] = b"delegate";

/// Market IDs Breaker may reduce (SPEC.md section 2: one crypto leg, by list).
/// Mainnet, read from the perp asset map on chain (`docs/MAINNET-FACTS.md`,
/// slot 476715967, 2 December 2026): SOL 0, BTC 1, ETH 2. The test fixture uses the same three IDs in another order
/// (BTC 0, ETH 1, SOL 2; `tests/fixture_facts.rs`).
pub const ALLOWED_ASSET_IDS: [u32; 3] = [0, 1, 2];

/// First 8 bytes of sha256("account:BreakerRule").
pub const RULE_DISCRIMINATOR: [u8; 8] = {
    let hash = sha2_const_stable::Sha256::new()
        .update(b"account:BreakerRule")
        .finalize();
    [hash[0], hash[1], hash[2], hash[3], hash[4], hash[5], hash[6], hash[7]]
};
pub const RULE_LEN: usize = 152;

pub const STATUS_ARMED: u8 = 1;
pub const STATUS_TRIPPED: u8 = 2;

/// Direction of the position the rule reduces.
#[derive(Debug, Clone, Copy, PartialEq, Eq, BorshDeserialize, BorshSerialize)]
#[borsh(use_discriminant = true)]
#[repr(u8)]
pub enum PositionSide {
    Long = 0,
    Short = 1,
}

impl PositionSide {
    fn from_u8(value: u8) -> Option<Self> {
        match value {
            0 => Some(Self::Long),
            1 => Some(Self::Short),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rule {
    pub trader_account: Pubkey,
    pub authority: Pubkey,
    pub rent_recipient: Pubkey,
    pub nonce: u64,
    pub asset_id: u32,
    pub side: PositionSide,
    pub status: u8,
    pub bump: u8,
    pub delegate_bump: u8,
    pub threshold_bps: u32,
    pub max_slippage_bps: u16,
    pub max_base_lots: u64,
    pub min_base_lots: u64,
    pub expires_at: i64,
}

// Byte offsets.
const TRADER: usize = 8;
const AUTHORITY: usize = 40;
const RENT_RECIPIENT: usize = 72;
const NONCE: usize = 104;
const ASSET_ID: usize = 112;
const SIDE: usize = 116;
pub const STATUS: usize = 117;
const BUMP: usize = 118;
const DELEGATE_BUMP: usize = 119;
const THRESHOLD: usize = 120;
const SLIPPAGE: usize = 124;
const MAX_LOTS: usize = 128;
const MIN_LOTS: usize = 136;
const EXPIRES_AT: usize = 144;

fn array<const N: usize>(data: &[u8], at: usize) -> [u8; N] {
    let mut out = [0u8; N];
    out.copy_from_slice(&data[at..at + N]);
    out
}

impl Rule {
    pub fn decode(data: &[u8]) -> Result<Self, ProgramError> {
        if data.len() != RULE_LEN || data[..8] != RULE_DISCRIMINATOR {
            return Err(fail(code::RULE_DATA, "rule account data"));
        }
        let side = PositionSide::from_u8(data[SIDE])
            .ok_or_else(|| fail(code::RULE_DATA, "rule side"))?;
        Ok(Self {
            trader_account: array(data, TRADER),
            authority: array(data, AUTHORITY),
            rent_recipient: array(data, RENT_RECIPIENT),
            nonce: u64::from_le_bytes(array(data, NONCE)),
            asset_id: u32::from_le_bytes(array(data, ASSET_ID)),
            side,
            status: data[STATUS],
            bump: data[BUMP],
            delegate_bump: data[DELEGATE_BUMP],
            threshold_bps: u32::from_le_bytes(array(data, THRESHOLD)),
            max_slippage_bps: u16::from_le_bytes(array(data, SLIPPAGE)),
            max_base_lots: u64::from_le_bytes(array(data, MAX_LOTS)),
            min_base_lots: u64::from_le_bytes(array(data, MIN_LOTS)),
            expires_at: i64::from_le_bytes(array(data, EXPIRES_AT)),
        })
    }

    pub fn encode(&self, data: &mut [u8]) -> Result<(), ProgramError> {
        if data.len() != RULE_LEN {
            return Err(fail(code::RULE_DATA, "rule account size"));
        }
        data.fill(0);
        data[..8].copy_from_slice(&RULE_DISCRIMINATOR);
        data[TRADER..TRADER + 32].copy_from_slice(&self.trader_account);
        data[AUTHORITY..AUTHORITY + 32].copy_from_slice(&self.authority);
        data[RENT_RECIPIENT..RENT_RECIPIENT + 32].copy_from_slice(&self.rent_recipient);
        data[NONCE..NONCE + 8].copy_from_slice(&self.nonce.to_le_bytes());
        data[ASSET_ID..ASSET_ID + 4].copy_from_slice(&self.asset_id.to_le_bytes());
        data[SIDE] = self.side as u8;
        data[STATUS] = self.status;
        data[BUMP] = self.bump;
        data[DELEGATE_BUMP] = self.delegate_bump;
        data[THRESHOLD..THRESHOLD + 4].copy_from_slice(&self.threshold_bps.to_le_bytes());
        data[SLIPPAGE..SLIPPAGE + 2].copy_from_slice(&self.max_slippage_bps.to_le_bytes());
        data[MAX_LOTS..MAX_LOTS + 8].copy_from_slice(&self.max_base_lots.to_le_bytes());
        data[MIN_LOTS..MIN_LOTS + 8].copy_from_slice(&self.min_base_lots.to_le_bytes());
        data[EXPIRES_AT..EXPIRES_AT + 8].copy_from_slice(&self.expires_at.to_le_bytes());
        Ok(())
    }
}

/// Load an existing rule: owned by Breaker, right size and discriminator, and
/// its key is `["rule", stored trader_account, stored bump]`.
pub fn load_rule(rule_account: &AccountInfo) -> Result<Rule, ProgramError> {
    if !rule_account.is_owned_by(&crate::ID) {
        return Err(fail(code::RULE_ADDRESS, "rule account not owned by Breaker"));
    }
    let rule = {
        let data = rule_account.try_borrow_data()?;
        Rule::decode(&data)?
    };
    let derived = create_program_address(
        &[RULE_SEED, rule.trader_account.as_ref(), &[rule.bump]],
        &crate::ID,
    )
    .map_err(|_| fail(code::RULE_ADDRESS, "rule seeds"))?;
    if &derived != rule_account.key() {
        return Err(fail(code::RULE_ADDRESS, "rule address"));
    }
    Ok(rule)
}

/// The delegate PDA `["delegate", trader_account, nonce]` with the stored bump.
pub fn delegate_address(rule: &Rule) -> Result<Pubkey, ProgramError> {
    create_program_address(
        &[
            DELEGATE_SEED,
            rule.trader_account.as_ref(),
            &rule.nonce.to_le_bytes(),
            &[rule.delegate_bump],
        ],
        &crate::ID,
    )
    .map_err(|_| fail(code::DELEGATE, "delegate seeds"))
}
