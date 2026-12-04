//! `trip::price_limit` called directly (native). REPORT-H13 task 2.
//!
//! Long sells no lower than mark * (1 - s), rounded up; short buys no higher
//! than mark * (1 + s), rounded down (SPEC.md section 5). Both round toward the
//! tighter limit. Expected values are worked out by hand in the comments; the
//! property test checks the defining inequalities in u128, not a second copy
//! of the formula.

use breaker::errors::code;
use breaker::rule::PositionSide::{self, Long, Short};
use breaker::trip::price_limit;
use pinocchio::program_error::ProgramError;

fn math() -> Result<u64, ProgramError> {
    Err(ProgramError::Custom(code::MATH))
}

#[test]
fn long_rounds_up() {
    // 10001 * 9850 / 10000 = 98,509,850 / 10,000 = 9850.985 -> 9851.
    assert_eq!(price_limit(Long, 150, 10_001), Ok(9_851));
    // Even case: 10000 * 9850 / 10000 = 9850.
    assert_eq!(price_limit(Long, 150, 10_000), Ok(9_850));
}

#[test]
fn short_rounds_down() {
    // 10001 * 10150 / 10000 = 101,510,150 / 10,000 = 10151.015 -> 10151.
    assert_eq!(price_limit(Short, 150, 10_001), Ok(10_151));
    // Even case: 10000 * 10150 / 10000 = 10150.
    assert_eq!(price_limit(Short, 150, 10_000), Ok(10_150));
}

#[test]
fn zero_slippage_returns_the_mark() {
    for side in [Long, Short] {
        for mark in [1, 10_000, 10_001, u64::MAX] {
            assert_eq!(price_limit(side, 0, mark), Ok(mark), "{side:?} mark {mark}");
        }
    }
}

#[test]
fn slippage_of_10000_bps_or_more_is_math() {
    for side in [Long, Short] {
        for s in [10_000, 10_001, u16::MAX] {
            assert_eq!(price_limit(side, s, 10_000), math(), "{side:?} s {s}");
        }
    }
}

#[test]
fn mark_zero_is_math() {
    for side in [Long, Short] {
        for s in [0, 150, 9_999] {
            assert_eq!(price_limit(side, s, 0), math(), "{side:?} s {s}");
        }
    }
}

#[test]
fn short_with_mark_u64_max_is_math() {
    // u64::MAX * 10150 / 10000 is above u64::MAX. With slippage 0 the mark comes
    // back unchanged (zero_slippage_returns_the_mark), so these cases use s > 0.
    for s in [1, 150, 9_999] {
        assert_eq!(price_limit(Short, s, u64::MAX), math(), "s {s}");
    }
}

// ---------------------------------------------------------------------------
// Property over many marks and slippages, fixed list plus a fixed-seed generator.

const BPS: u128 = 10_000;

/// What the function must return, decided without its formula: 7050 for
/// mark 0 or a short limit that does not fit in u64, otherwise Ok.
fn must_fail(side: PositionSide, s: u16, mark: u64) -> bool {
    if mark == 0 {
        return true;
    }
    match side {
        // limit <= mark and limit >= 1 for mark >= 1, s <= 9999.
        Long => false,
        // floor(mark * (10000 + s) / 10000) > u64::MAX
        // <=> mark * (10000 + s) >= (u64::MAX + 1) * 10000.
        Short => mark as u128 * (BPS + s as u128) >= (u64::MAX as u128 + 1) * BPS,
    }
}

fn holds(side: PositionSide, s: u16, mark: u64, limit: u64) -> bool {
    let (m, s, l) = (mark as u128, s as u128, limit as u128);
    match side {
        // limit * 10000 >= mark * (10000 - s) and (limit - 1) * 10000 < mark * (10000 - s)
        Long => l * BPS >= m * (BPS - s) && (l - 1) * BPS < m * (BPS - s),
        // limit * 10000 <= mark * (10000 + s) and (limit + 1) * 10000 > mark * (10000 + s)
        Short => l * BPS <= m * (BPS + s) && (l + 1) * BPS > m * (BPS + s),
    }
}

struct Lcg(u64);

impl Lcg {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        self.0
    }
}

#[test]
fn limit_is_the_tightest_whole_tick_for_every_mark_and_slippage() {
    let mut marks: Vec<u64> = vec![
        0, 1, 2, 3, 7, 99, 100, 101, 9_999, 10_000, 10_001, 12_345, 99_999, 1_000_003,
        (1 << 32) + 1, u64::MAX / 10_150, u64::MAX / 10_150 + 1, u64::MAX / 10_000, u64::MAX / 2, u64::MAX - 1, u64::MAX,
    ];
    let mut slips: Vec<u16> = vec![0, 1, 2, 49, 50, 99, 150, 196, 199, 200, 246, 999, 5_000, 9_998, 9_999];
    // Fixed seed: the same pairs on every run.
    let mut rng = Lcg(0x4255_4b45_5231_3133);
    for _ in 0..400 {
        let x = rng.next();
        marks.push(x >> (rng.next() % 64));
    }
    for _ in 0..100 {
        slips.push((rng.next() % 10_000) as u16);
    }

    let (mut ok, mut failed) = ([0u32; 2], [0u32; 2]);
    for (i, side) in [Long, Short].into_iter().enumerate() {
        for &mark in &marks {
            for &s in &slips {
                match price_limit(side, s, mark) {
                    Ok(limit) => {
                        assert!(!must_fail(side, s, mark), "{side:?} s {s} mark {mark}: expected 7050, got {limit}");
                        assert!(holds(side, s, mark, limit), "{side:?} s {s} mark {mark}: limit {limit} is not the tightest whole tick");
                        ok[i] += 1;
                    }
                    Err(e) => {
                        assert_eq!(e, ProgramError::Custom(code::MATH), "{side:?} s {s} mark {mark}");
                        assert!(must_fail(side, s, mark), "{side:?} s {s} mark {mark}: unexpected 7050");
                        failed[i] += 1;
                    }
                }
            }
        }
    }
    println!(
        "pairs: {} marks x {} slippages; long ok {} / 7050 {}; short ok {} / 7050 {}",
        marks.len(), slips.len(), ok[0], failed[0], ok[1], failed[1]
    );
    // Both paths are exercised on both sides where they exist.
    assert!(ok[0] > 0 && ok[1] > 0 && failed[0] > 0 && failed[1] > 0);
}
