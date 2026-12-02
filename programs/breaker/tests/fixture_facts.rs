//! Facts about the test fixture that the program's allowlist and slippage cap
//! depend on, read from the fixture's perp asset map and orderbooks.

mod support;

use phoenix_rise::accounts::orderbook::Orderbook;
use phoenix_rise::accounts::perp_asset_map::PerpAssetMap;
use phoenix_rise_litesvm_test::parse_pubkey;

#[test]
fn fixture_asset_ids_and_leverage() {
    let (context, _) = support::new_context();
    let map_key = parse_pubkey(&context.fixture.addresses.perp_asset_map).unwrap();
    let data = context.account_data(&map_key);
    let map = PerpAssetMap::try_from_account_bytes(&data).unwrap();
    let mut seen = Vec::new();
    let mut factors = Vec::new();
    for entry in map.iter() {
        let entry = entry.unwrap();
        let params = entry.metadata.static_market_params();
        let tiers = entry.metadata.risk_params().leverage_tiers;
        let risk_factors = entry.metadata.risk_params().risk_factors;
        println!(
            "FIXTURE symbol={} asset_id={} market={} risk_factors={risk_factors:?} tiers={:?}",
            entry.symbol.as_str(),
            params.asset_id(),
            solana_pubkey::Pubkey::new_from_array(params.market_account),
            tiers
                .iter()
                .map(|t| (t.upper_bound_size.as_inner(), t.max_leverage.as_inner()))
                .collect::<Vec<_>>()
        );
        seen.push((entry.symbol.as_str().to_string(), params.asset_id()));
        factors.push((entry.symbol.as_str().to_string(), risk_factors[0]));
    }
    // Stored maintenance factors (risk_factors[0], bps of initial margin).
    // BTC's 6700 is above the 50% that arm caps at (SPEC.md section 9); the
    // "60%" seen in margin reads is BTC and ETH blended. Mainnet stores 5000
    // for SOL, BTC and ETH (docs/MAINNET-FACTS.md).
    for (symbol, expected) in [("BTC", 6700u16), ("ETH", 5000), ("SOL", 5000)] {
        let factor = factors.iter().find(|(s, _)| s == symbol).map(|(_, f)| *f);
        assert_eq!(factor, Some(expected), "fixture {symbol} maintenance factor");
    }
    for (symbol, id) in [("BTC", 0u32), ("ETH", 1), ("SOL", 2)] {
        assert!(
            seen.iter().any(|(s, i)| s == symbol && *i == id),
            "fixture {symbol} expected at asset id {id}, saw {seen:?}"
        );
        let market = context.market(symbol);
        let book_key = parse_pubkey(&market.orderbook).unwrap();
        let book_data = context.account_data(&book_key);
        let book = Orderbook::try_from_account_bytes(&book_data).unwrap();
        assert_eq!(book.header.asset_id, id, "{symbol} orderbook header asset id");
    }
}
