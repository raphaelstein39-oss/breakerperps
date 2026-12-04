//! `trip::post_check` called directly (native, no LiteSVM). REPORT-H13 task 1.
//!
//! In the default build no LiteSVM test reaches codes 7046 to 7049: Phoenix's
//! own minimum fill and reduce-only flag stop every bad fill first. These
//! tests build the rule and both Hawkeye returns by hand and check the exact
//! code for each case. Every expectation below is derived from SPEC.md
//! section 5 and the task text, not from running the code.
//!
//! Order of the checks in `post_check`: direction, then quantity (too little,
//! too much), then buffer.
//!
//! 7050 (MATH) in post_check cannot happen. The two products are
//! `ec1 * mm0` and `ec0 * mm1` in i128, with ec an i64 and mm a u64:
//!   |ec| <= 2^63 (i64::MIN), mm <= 2^64 - 1
//!   |ec * mm| <= 2^63 * (2^64 - 1) = 2^127 - 2^63 < 2^127 - 1 = i128::MAX
//!   and the most negative product, -2^63 * (2^64 - 1) = -(2^127 - 2^63),
//!   is above i128::MIN = -2^127.
//! So `checked_mul` never returns None and no case forces 7050. The test
//! `extreme_values_never_give_math` only shows that the largest inputs end in
//! 7049 or Ok, not 7050.

use breaker::errors::code;
use breaker::rule::{PositionSide, Rule, STATUS_ARMED};
use breaker::trip::post_check;
use bytemuck::Zeroable;
use phoenix_rise::ix::hawkeye::{ViewAssetReturn, ViewMarginReturn};
use pinocchio::program_error::ProgramError;

fn rule(side: PositionSide, min: u64, max: u64) -> Rule {
    Rule {
        trader_account: [1; 32],
        authority: [2; 32],
        rent_recipient: [2; 32],
        nonce: 7,
        asset_id: 0,
        side,
        status: STATUS_ARMED,
        bump: 255,
        delegate_bump: 254,
        threshold_bps: 20_000,
        max_slippage_bps: 150,
        max_base_lots: max,
        min_base_lots: min,
        expires_at: 0,
    }
}

fn margin(ec: i64, mm: u64) -> ViewMarginReturn {
    let mut m = ViewMarginReturn::zeroed();
    m.effective_collateral_quote_lots = ec;
    m.maintenance_margin_quote_lots = mm;
    m
}

fn asset(base_lots: i64) -> ViewAssetReturn {
    let mut a = ViewAssetReturn::zeroed();
    a.base_lots = base_lots;
    a.mark_price_ticks = 10_000;
    a
}

/// Buffer before 1.5x (3000 / 2000). The default "after" is 1.6x (1600 / 1000):
/// 1600 * 2000 = 3,200,000 > 3000 * 1000 = 3,000,000, so it improved.
const EC0: i64 = 3_000;
const MM0: u64 = 2_000;
const EC1: i64 = 1_600;
const MM1: u64 = 1_000;

fn check(r: &Rule, before: i64, after: i64, (ec0, mm0): (i64, u64), (ec1, mm1): (i64, u64)) -> Result<(), ProgramError> {
    post_check(r, &margin(ec0, mm0), &asset(before), &margin(ec1, mm1), &asset(after))
}

fn err(c: u32) -> Result<(), ProgramError> {
    Err(ProgramError::Custom(c))
}

fn long() -> Rule {
    rule(PositionSide::Long, 160, 200)
}

fn short() -> Rule {
    rule(PositionSide::Short, 160, 200)
}

// ---------------------------------------------------------------------------
// Success and the bounds

#[test]
fn long_400_to_200_with_better_buffer_succeeds() {
    assert_eq!(check(&long(), 400, 200, (EC0, MM0), (EC1, MM1)), Ok(()));
}

#[test]
fn short_minus_400_to_minus_200_with_better_buffer_succeeds() {
    assert_eq!(check(&short(), -400, -200, (EC0, MM0), (EC1, MM1)), Ok(()));
}

#[test]
fn shrink_exactly_min_succeeds() {
    // 400 -> 240: shrink 160 = min.
    assert_eq!(check(&long(), 400, 240, (EC0, MM0), (EC1, MM1)), Ok(()));
    assert_eq!(check(&short(), -400, -240, (EC0, MM0), (EC1, MM1)), Ok(()));
}

#[test]
fn shrink_exactly_max_succeeds() {
    // 400 -> 200: shrink 200 = max.
    assert_eq!(check(&long(), 400, 200, (EC0, MM0), (EC1, MM1)), Ok(()));
    assert_eq!(check(&short(), -400, -200, (EC0, MM0), (EC1, MM1)), Ok(()));
}

// ---------------------------------------------------------------------------
// 7046 SHRANK_TOO_LITTLE

#[test]
fn shrink_min_minus_one_is_too_little() {
    // 400 -> 241: shrink 159.
    assert_eq!(check(&long(), 400, 241, (EC0, MM0), (EC1, MM1)), err(code::SHRANK_TOO_LITTLE));
    assert_eq!(check(&short(), -400, -241, (EC0, MM0), (EC1, MM1)), err(code::SHRANK_TOO_LITTLE));
}

#[test]
fn shrink_zero_is_too_little() {
    assert_eq!(check(&long(), 400, 400, (EC0, MM0), (EC1, MM1)), err(code::SHRANK_TOO_LITTLE));
    assert_eq!(check(&short(), -400, -400, (EC0, MM0), (EC1, MM1)), err(code::SHRANK_TOO_LITTLE));
}

#[test]
fn grown_position_is_too_little() {
    // 400 -> 450: shrink -50, below the minimum.
    assert_eq!(check(&long(), 400, 450, (EC0, MM0), (EC1, MM1)), err(code::SHRANK_TOO_LITTLE));
    assert_eq!(check(&short(), -400, -450, (EC0, MM0), (EC1, MM1)), err(code::SHRANK_TOO_LITTLE));
}

// ---------------------------------------------------------------------------
// 7047 SHRANK_TOO_MUCH

#[test]
fn shrink_max_plus_one_is_too_much() {
    // 400 -> 199: shrink 201.
    assert_eq!(check(&long(), 400, 199, (EC0, MM0), (EC1, MM1)), err(code::SHRANK_TOO_MUCH));
    assert_eq!(check(&short(), -400, -199, (EC0, MM0), (EC1, MM1)), err(code::SHRANK_TOO_MUCH));
}

// ---------------------------------------------------------------------------
// 7048 DIRECTION_CHANGED, and flat

#[test]
fn long_becoming_short_is_direction_changed() {
    // 400 -> -200: |after| = 200, shrink 200 would be within range; only the
    // direction is wrong.
    assert_eq!(check(&long(), 400, -200, (EC0, MM0), (EC1, MM1)), err(code::DIRECTION_CHANGED));
}

#[test]
fn short_becoming_long_is_direction_changed() {
    assert_eq!(check(&short(), -400, 200, (EC0, MM0), (EC1, MM1)), err(code::DIRECTION_CHANGED));
}

#[test]
fn flat_is_not_a_direction_change() {
    // 180 -> 0: shrink 180, between 160 and 200.
    assert_eq!(check(&long(), 180, 0, (EC0, MM0), (EC1, MM1)), Ok(()));
    assert_eq!(check(&short(), -180, 0, (EC0, MM0), (EC1, MM1)), Ok(()));
}

// ---------------------------------------------------------------------------
// 7049 BUFFER_NOT_IMPROVED

#[test]
fn worse_buffer_is_not_improved() {
    // Before 1.5x; after 1400 / 1000 = 1.4x: 1400 * 2000 = 2,800,000 < 3000 * 1000 = 3,000,000.
    assert_eq!(check(&long(), 400, 200, (EC0, MM0), (1_400, 1_000)), err(code::BUFFER_NOT_IMPROVED));
}

#[test]
fn equal_buffer_is_not_improved_the_comparison_is_strict() {
    // After 1500 / 1000 = 1.5x, the same as before:
    // ec1 * mm0 = 1500 * 2000 = 3,000,000 == ec0 * mm1 = 3000 * 1000 = 3,000,000.
    assert_eq!(check(&long(), 400, 200, (EC0, MM0), (1_500, 1_000)), err(code::BUFFER_NOT_IMPROVED));
}

#[test]
fn no_maintenance_margin_after_needs_positive_collateral() {
    // mm1 == 0: improved only if ec1 > 0.
    assert_eq!(check(&long(), 400, 200, (EC0, MM0), (0, 0)), err(code::BUFFER_NOT_IMPROVED));
    assert_eq!(check(&long(), 400, 200, (EC0, MM0), (-1, 0)), err(code::BUFFER_NOT_IMPROVED));
    assert_eq!(check(&long(), 400, 200, (EC0, MM0), (1, 0)), Ok(()));
}

// mm0 == 0: no maintenance margin before the sale (REPORT-H13b task 1). The
// special case in post_check is on mm1 only; with mm1 != 0 the cross product
// is used, and its left side ec1 * mm0 is then 0 for every ec1.

#[test]
fn no_maintenance_margin_before_or_after_needs_positive_collateral_after() {
    // mm0 = 0, mm1 = 0, ec0 = -100. mm1 == 0, so improved only if ec1 > 0.
    //   ec1 = 50: 50 > 0, Ok.
    //   ec1 = 0:  0 > 0 is false, 7049.
    //   ec1 = -1: -1 > 0 is false, 7049.
    // Without the special case (cross product): ec1 * mm0 = 50 * 0 = 0 and
    // ec0 * mm1 = -100 * 0 = 0, 0 > 0 is false, so ec1 = 50 would be 7049.
    assert_eq!(check(&long(), 400, 200, (-100, 0), (50, 0)), Ok(()));
    assert_eq!(check(&long(), 400, 200, (-100, 0), (0, 0)), err(code::BUFFER_NOT_IMPROVED));
    assert_eq!(check(&long(), 400, 200, (-100, 0), (-1, 0)), err(code::BUFFER_NOT_IMPROVED));
}

#[test]
fn no_maintenance_margin_before_with_negative_collateral_counts_any_collateral_after_as_better() {
    // mm0 = 0, ec0 = -100; mm1 = 500, ec1 = -1000.
    //   ec1 * mm0 = -1000 * 0 = 0
    //   ec0 * mm1 = -100 * 500 = -50,000
    //   0 > -50,000, so Ok.
    // The comparison says "better" here for every ec1, because ec1 * mm0 is 0
    // whatever ec1 is and the right side is negative. This test records that
    // behaviour; it is not the behaviour one would want.
    assert_eq!(check(&long(), 400, 200, (-100, 0), (-1_000, 500)), Ok(()));
}

#[test]
fn no_maintenance_margin_and_no_collateral_before_is_not_improved() {
    // mm0 = 0, ec0 = 0; mm1 = 500, ec1 = 100.
    //   ec1 * mm0 = 100 * 0 = 0
    //   ec0 * mm1 = 0 * 500 = 0
    //   0 > 0 is false, so 7049.
    assert_eq!(check(&long(), 400, 200, (0, 0), (100, 500)), err(code::BUFFER_NOT_IMPROVED));
}

#[test]
fn negative_collateral_before() {
    // Account below zero before the sale. post_check compares ec1 * mm0 > ec0 * mm1.
    //
    // Case 1: ec0 = -100, mm0 = 1000; ec1 = -50, mm1 = 800.
    //   ec1 * mm0 = -50 * 1000 = -50,000
    //   ec0 * mm1 = -100 * 800 = -80,000
    //   -50,000 > -80,000, so improved: Ok. (Ratio -0.100 -> -0.0625.)
    assert_eq!(check(&long(), 400, 200, (-100, 1_000), (-50, 800)), Ok(()));
    // Case 2: ec0 = -100, mm0 = 1000; ec1 = -90, mm1 = 500.
    //   ec1 * mm0 = -90 * 1000 = -90,000
    //   ec0 * mm1 = -100 * 500 = -50,000
    //   -90,000 < -50,000, so not improved: 7049. (Ratio -0.10 -> -0.18: the
    //   collateral loss weighs more against the smaller margin.)
    assert_eq!(check(&long(), 400, 200, (-100, 1_000), (-90, 500)), err(code::BUFFER_NOT_IMPROVED));
}

#[test]
fn extreme_values_never_give_math() {
    // See the header: the products fit in i128. Largest magnitudes:
    // ec1 = i64::MIN, mm0 = u64::MAX against ec0 = i64::MAX, mm1 = u64::MAX:
    // lhs = -2^63 * (2^64-1) < rhs = (2^63-1) * (2^64-1): not improved.
    assert_eq!(
        check(&long(), 400, 200, (i64::MAX, u64::MAX), (i64::MIN, u64::MAX)),
        err(code::BUFFER_NOT_IMPROVED)
    );
    // ec1 = i64::MAX, mm0 = u64::MAX against ec0 = i64::MIN, mm1 = u64::MAX: improved.
    assert_eq!(check(&long(), 400, 200, (i64::MIN, u64::MAX), (i64::MAX, u64::MAX)), Ok(()));
}

// ---------------------------------------------------------------------------
// Order of the checks

#[test]
fn direction_and_quantity_both_wrong_gives_direction_changed() {
    // 400 -> -300: direction changed, and shrink 100 is below the minimum.
    assert_eq!(check(&long(), 400, -300, (EC0, MM0), (EC1, MM1)), err(code::DIRECTION_CHANGED));
    // -400 -> 150: direction changed, shrink 250 above the maximum.
    assert_eq!(check(&short(), -400, 150, (EC0, MM0), (EC1, MM1)), err(code::DIRECTION_CHANGED));
}

#[test]
fn quantity_and_buffer_both_wrong_gives_the_quantity_code() {
    let worse = (1_400, 1_000);
    // 400 -> 350: shrink 50, and the buffer is worse.
    assert_eq!(check(&long(), 400, 350, (EC0, MM0), worse), err(code::SHRANK_TOO_LITTLE));
    // 400 -> 100: shrink 300, and the buffer is worse.
    assert_eq!(check(&long(), 400, 100, (EC0, MM0), worse), err(code::SHRANK_TOO_MUCH));
}
