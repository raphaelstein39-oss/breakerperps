//! Breaker error codes, returned as `ProgramError::Custom`. Every failure also
//! logs `breaker: error <code>: <what>` so the keeper and tests can tell
//! Breaker's own rejections apart from Phoenix's.

use pinocchio::msg;
use pinocchio::program_error::ProgramError;

pub mod code {
    // Accounts and addresses.
    pub const ACCOUNT_COUNT: u32 = 7000;
    pub const PROGRAM_ID: u32 = 7001;
    pub const PHOENIX_ACCOUNT: u32 = 7002;
    pub const DUPLICATE_ACCOUNT: u32 = 7003;
    pub const RULE_ADDRESS: u32 = 7004;
    pub const RULE_DATA: u32 = 7005;
    pub const TRADER_ACCOUNT: u32 = 7006;
    pub const NOT_CROSS_MARGIN: u32 = 7007;
    pub const DELEGATE: u32 = 7008;
    pub const PERMISSION_ADDRESS: u32 = 7009;
    pub const MARKET_ACCOUNT: u32 = 7010;
    pub const WRONG_AUTHORITY: u32 = 7011;
    pub const WRONG_RENT_RECIPIENT: u32 = 7012;
    // arm parameters.
    pub const RULE_STILL_ARMED: u32 = 7020;
    pub const ASSET_NOT_ALLOWED: u32 = 7021;
    pub const THRESHOLD: u32 = 7022;
    pub const LOT_RANGE: u32 = 7023;
    pub const SLIPPAGE_CAP: u32 = 7024;
    pub const EXPIRY: u32 = 7025;
    pub const PERMISSION_BITS: u32 = 7026;
    pub const PERMISSION_EXPIRY: u32 = 7027;
    pub const PERMISSION_ACTIONS: u32 = 7028;
    pub const MARKET_NOT_FOUND: u32 = 7029;
    // trip.
    pub const NOT_ARMED: u32 = 7040;
    pub const EXPIRED: u32 = 7041;
    pub const ABOVE_THRESHOLD: u32 = 7042;
    pub const NO_POSITION_ON_SIDE: u32 = 7043;
    pub const POSITION_BELOW_MIN: u32 = 7044;
    pub const HAWKEYE_RETURN: u32 = 7045;
    pub const SHRANK_TOO_LITTLE: u32 = 7046;
    pub const SHRANK_TOO_MUCH: u32 = 7047;
    pub const DIRECTION_CHANGED: u32 = 7048;
    pub const BUFFER_NOT_IMPROVED: u32 = 7049;
    pub const MATH: u32 = 7050;
}

#[cold]
pub fn fail(code: u32, what: &str) -> ProgramError {
    msg!(&format!("breaker: error {code}: {what}"));
    ProgramError::Custom(code)
}
