//! SPEC.md section 9, pure function: with maintenance factor m (basis points
//! of initial margin) the dollar buffer grows only if
//! s + f < m / (10_000 × L), and `arm` uses m = min(5000, risk_factors[0]).

use breaker::checks::slippage_within_cap;

/// Highest accepted `max_slippage_bps`, found by scanning every u16.
fn highest_accepted(leverage: u64, factor_bps: u16) -> Option<u16> {
    (0..=u16::MAX).filter(|&s| slippage_within_cap(s, leverage, factor_bps)).max()
}

#[test]
fn factor_5000_gives_the_spec_table() {
    assert_eq!(highest_accepted(20, 5000), Some(246));
    assert_eq!(highest_accepted(25, 5000), Some(196));
    assert_eq!(highest_accepted(40, 5000), Some(121));
}

#[test]
fn factor_above_5000_is_capped_at_5000() {
    // The test fixture stores 6700 for BTC; mainnet stores 5000 (docs/MAINNET-FACTS.md).
    for factor in [5001, 6700, 10_000, u16::MAX] {
        assert_eq!(highest_accepted(20, factor), Some(246), "factor {factor}");
        assert_eq!(highest_accepted(40, factor), Some(121), "factor {factor}");
    }
}

#[test]
fn factor_below_5000_tightens_the_cap() {
    // m = 4000, L = 20: bound 2% = 20_000 micro; 196 * 100 + 350 = 19_950 < 20_000.
    assert_eq!(highest_accepted(20, 4000), Some(196));
    assert!(!slippage_within_cap(197, 20, 4000));
    // m = 2500, L = 40: bound 6_250 micro; 58 -> 6_150 accepted, 59 -> 6_250 is not below.
    assert_eq!(highest_accepted(40, 2500), Some(58));
    assert!(!slippage_within_cap(59, 40, 2500));
    // m = 4999, L = 20: bound 24_995 micro; 246 -> 24_950 accepted, 247 -> 25_050 not.
    assert_eq!(highest_accepted(20, 4999), Some(246));
    // m = 4900, L = 20: bound 24_500 micro; 241 -> 24_450 accepted, 242 -> 24_550 not.
    assert_eq!(highest_accepted(20, 4900), Some(241));
}

#[test]
fn fee_alone_can_exceed_a_tiny_factor() {
    // m = 10, L = 20: bound 50 micro is below the 350 micro taker fee.
    assert_eq!(highest_accepted(20, 10), None);
    assert_eq!(highest_accepted(20, 0), None);
    assert_eq!(highest_accepted(1, 0), None);
}

#[test]
fn extreme_inputs_do_not_overflow() {
    assert_eq!(highest_accepted(u64::MAX, u16::MAX), None);
    assert!(slippage_within_cap(0, 1, 5000));
    assert!(!slippage_within_cap(u16::MAX, 1, 5000));
}
