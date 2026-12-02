//! REVIEW-programm.md follow-up: `arm` must read the maintenance factor from
//! `risk_factors[0]` and the leverage from tier 0. The read is a pure function
//! over the perp asset map bytes, checked here against the unchanged fixture,
//! where BTC is the only market whose factor (6700) differs from the others.

mod support;

use breaker::checks::market_risk_from_data;
use phoenix_rise_litesvm_test::parse_pubkey;
use support::{BTC_ASSET_ID, ETH_ASSET_ID};

fn perp_asset_map_data() -> Vec<u8> {
    let (context, _) = support::new_context();
    let key = parse_pubkey(&context.fixture.addresses.perp_asset_map).unwrap();
    context.account_data(&key)
}

#[test]
fn btc_reads_factor_6700_and_tier_0_leverage() {
    let data = perp_asset_map_data();
    let risk = market_risk_from_data(&data, BTC_ASSET_ID).unwrap();
    assert_eq!(risk.maintenance_factor_bps, 6700, "risk_factors[0] of BTC");
    assert_eq!(risk.max_leverage, 20, "leverage tier 0 of BTC");
}

#[test]
fn eth_reads_factor_5000() {
    let data = perp_asset_map_data();
    let risk = market_risk_from_data(&data, ETH_ASSET_ID).unwrap();
    assert_eq!(risk.maintenance_factor_bps, 5000);
    assert_eq!(risk.max_leverage, 20);
}

#[test]
fn unknown_market_and_garbage_data_are_rejected() {
    let data = perp_asset_map_data();
    assert!(market_risk_from_data(&data, 9_999).is_err());
    assert!(market_risk_from_data(&[0u8; 64], BTC_ASSET_ID).is_err());
}
