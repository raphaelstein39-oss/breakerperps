//! Read-only mainnet facts for Breaker (REVIEW-programm.md M2): for every
//! market in Phoenix's perp asset map the symbol, asset ID, tier-0 max
//! leverage, risk factors and isolated_only flag, and the arena counts of the
//! global trader index and active trader buffer, and Phoenix's liquidation
//! fee (REPORT-H6 H35): the global default and exchange portion from the
//! global configuration, and per market the override flag and rate; and per
//! market the transfer fee tiers, the haircut on a transfer to Phoenix's
//! backstop (H96, SPEC 8.1 and 9, draft 32). No
//! transaction is built or sent. Accounts are decoded with the same rise-public decoders the program
//! uses.
//!
//! Needs HELIUS_RPC_URL in the environment: any mainnet RPC URL. A Helius URL
//! holds an API key: it is handed to curl on stdin (never on the command line)
//! and never printed. The document names the endpoint only as "Helius RPC" or,
//! for Solana's public endpoint, by its address (H96: the reader may run on the
//! public RPC); any other endpoint is not named.
//!
//!   cargo run --manifest-path programs/breaker/Cargo.toml --example mainnet_facts -- docs/MAINNET-FACTS.md

use std::io::Write;
use std::process::{Command, Stdio};

use base64::Engine;
use breaker::rule::ALLOWED_ASSET_IDS;
use phoenix_rise::accounts::PhoenixAccount;
use phoenix_rise::accounts::global_config::GlobalConfig;
use phoenix_rise::accounts::multi_arena::MultiArenaHeader;
use phoenix_rise::accounts::perp_asset_map::PerpAssetMap;
use phoenix_rise::ix::constants::{PROD_PHOENIX_GLOBAL_CONFIGURATION, PROD_PHOENIX_PROGRAM_ID};
use serde_json::{Value, json};
use solana_pubkey::Pubkey;

fn rpc(url: &str, method: &str, params: Value) -> Value {
    let body = json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).to_string();
    let mut child = Command::new("curl")
        .args(["-s", "--fail", "--max-time", "30", "-K", "-"])
        .args(["-H", "content-type: application/json", "--data-binary", &body])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("curl must be installed");
    let config = format!("url = \"{}\"\n", url.replace('\\', "\\\\").replace('"', "\\\""));
    child.stdin.take().unwrap().write_all(config.as_bytes()).unwrap();
    let out = child.wait_with_output().unwrap();
    if !out.status.success() {
        panic!("RPC {method} failed (curl exit {:?}); URL not shown", out.status.code());
    }
    let value: Value = serde_json::from_slice(&out.stdout).expect("RPC response is JSON");
    if let Some(error) = value.get("error") {
        panic!("RPC {method} returned error code {}", error.get("code").unwrap_or(&Value::Null));
    }
    value["result"].clone()
}

/// getMultipleAccounts, base64; returns (context slot, data per account).
fn accounts(url: &str, keys: &[Pubkey]) -> (u64, Vec<(Pubkey, Vec<u8>)>) {
    let keys_json: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
    let result = rpc(
        url,
        "getMultipleAccounts",
        json!([keys_json, {"encoding": "base64", "commitment": "finalized"}]),
    );
    let slot = result["context"]["slot"].as_u64().expect("context slot");
    let data = result["value"]
        .as_array()
        .unwrap()
        .iter()
        .zip(keys)
        .map(|(account, key)| {
            assert!(!account.is_null(), "account {key} not found");
            assert_eq!(
                account["owner"].as_str().unwrap(),
                PROD_PHOENIX_PROGRAM_ID.to_string(),
                "{key} is not owned by Phoenix"
            );
            let b64 = account["data"][0].as_str().unwrap();
            (*key, base64::engine::general_purpose::STANDARD.decode(b64).unwrap())
        })
        .collect();
    (slot, data)
}

/// UTC date and time from Unix seconds (civil-from-days, H. Hinnant).
fn utc(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02} {:02}:{:02} UTC", rem / 3_600, rem % 3_600 / 60)
}

/// How the document names the RPC endpoint, without printing a key.
fn endpoint(url: &str) -> String {
    let host = url.split("://").nth(1).unwrap_or("").split(['/', '?', ':']).next().unwrap_or("");
    if host == "api.mainnet-beta.solana.com" {
        "Solana's public RPC at `https://api.mainnet-beta.solana.com`".into()
    } else if host.ends_with("helius-rpc.com") {
        "Helius RPC".into()
    } else {
        "an RPC endpoint not named here".into()
    }
}

fn main() {
    let out_path = std::env::args().nth(1).unwrap_or_else(|| "docs/MAINNET-FACTS.md".into());
    let url = std::env::var("HELIUS_RPC_URL")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .expect("HELIUS_RPC_URL is not set. Copy .env.example to .env in the repo root and fill it in.");

    let config_key = PROD_PHOENIX_GLOBAL_CONFIGURATION;
    let (config_slot, config_data) = accounts(&url, &[config_key]);
    let config = GlobalConfig::try_from_account_bytes(&config_data[0].1).expect("global config decodes");
    assert_eq!(config.account_key(), config_key.to_bytes(), "global config account_key");
    let map_key = Pubkey::new_from_array(config.perp_asset_map_key());
    let gti_key = Pubkey::new_from_array(config.global_trader_index_header_key());
    let atb_key = Pubkey::new_from_array(config.active_trader_buffer_header_key());

    let (slot, data) = accounts(&url, &[map_key, gti_key, atb_key]);
    let map = PerpAssetMap::try_from_account_bytes(&data[0].1).expect("perp asset map decodes");
    let gti_arenas = MultiArenaHeader::try_from_account_bytes(
        "gti",
        &data[1].1,
        PhoenixAccount::GlobalTraderIndexHeader.discriminant(),
    )
    .expect("GTI header decodes")
    .num_arenas();
    let atb_arenas = MultiArenaHeader::try_from_account_bytes(
        "atb",
        &data[2].1,
        PhoenixAccount::ActiveTraderBufferHeader.discriminant(),
    )
    .expect("ATB header decodes")
    .num_arenas();

    let mut rows = Vec::new();
    // Liquidation fee per market (rise-public 930d600: perp_asset_map/metadata.rs
    // lines 75, 76 and 125, read through `risk_params()` and `asset_flags()`).
    let mut fees = Vec::new();
    // Transfer fee tiers per market (rise-public 930d600: perp_asset_map/metadata.rs
    // lines 57-61 and 69): position size limit in base lots and fee rate in basis points.
    let mut tiers: Vec<(String, u32, Vec<(u64, u16)>)> = Vec::new();
    for entry in map.iter() {
        let entry = entry.expect("perp asset map entry decodes");
        let risk = entry.metadata.risk_params();
        fees.push((
            entry.symbol.as_str().to_string(),
            entry.metadata.static_market_params().asset_id(),
            entry.metadata.asset_flags().has_liquidation_fee_override,
            risk.liquidation_fee_bps,
        ));
        tiers.push((
            entry.symbol.as_str().to_string(),
            entry.metadata.static_market_params().asset_id() as u32,
            risk.transfer_fee_tiers.iter().map(|t| (t.position_size_limit.as_inner(), t.fee_rate)).collect(),
        ));
        rows.push((
            entry.metadata.static_market_params().asset_id(),
            entry.symbol.as_str().to_string(),
            risk.leverage_tiers[0].max_leverage.as_inner(),
            risk.risk_factors,
            risk.isolated_only,
        ));
    }
    rows.sort_by_key(|r| r.0);

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let mut md = String::new();
    md.push_str("# Mainnet facts\n\n");
    md.push_str(&format!(
        "Read-only from Solana mainnet over {} (`getMultipleAccounts`, commitment finalized) by `programs/breaker/examples/mainnet_facts.rs`, decoded with the rise-public account decoders at `930d600`. Global configuration `{config_key}` at slot {config_slot}; perp asset map `{map_key}` and arena headers at slot {slot}. Read on {} (Unix {now}). No transaction was sent.\n\n",
        endpoint(&url),
        utc(now)
    ));
    md.push_str("## Arena accounts\n\n| Group | Header | `num_arenas` |\n|---|---|---|\n");
    md.push_str(&format!("| Global trader index | `{gti_key}` | {gti_arenas} |\n"));
    md.push_str(&format!("| Active trader buffer | `{atb_key}` | {atb_arenas} |\n\n"));
    md.push_str(&format!("## Markets ({} perp asset map entries)\n\n", rows.len()));
    md.push_str("`risk_factors` = [maintenance, backstop, high risk] in basis points of initial margin (rise-public `rust/math/src/perp_metadata.rs` line 50). Max leverage is leverage tier 0.\n\n");
    md.push_str("| asset_id | Symbol | Tier-0 max leverage | risk_factors | isolated_only | On Breaker's allowlist |\n|---|---|---|---|---|---|\n");
    for (id, symbol, lev, rf, iso) in &rows {
        md.push_str(&format!(
            "| {id} | {symbol} | {lev}x | {rf:?} | {iso} | {} |\n",
            if ALLOWED_ASSET_IDS.contains(id) { "yes" } else { "no" }
        ));
    }
    md.push_str(&format!("\n## Allowlist check\n\n`ALLOWED_ASSET_IDS` = {ALLOWED_ASSET_IDS:?}.\n\n"));
    for id in ALLOWED_ASSET_IDS {
        match rows.iter().find(|r| r.0 == id) {
            Some((_, symbol, lev, rf, iso)) => md.push_str(&format!(
                "- {id}: {symbol}, {lev}x, maintenance factor {}, isolated_only {iso}\n",
                rf[0]
            )),
            None => md.push_str(&format!("- {id}: NOT FOUND among active perp markets\n")),
        }
    }
    // Global configuration, rise-public 930d600 global_config.rs line 249 and the accessor after it.
    let global_fee = config.global_liquidation_fee_bps();
    let exchange_portion = config.liquidation_fee_exchange_portion_bps();
    md.push_str("
## Liquidation fee

");
    md.push_str(&format!(
        "Global configuration at slot {config_slot}, perp asset map at slot {slot} (the same reads as above). Fields as rise-public `930d600` names them: `rust/accounts/src/global_config.rs` line 249 and the accessor after it, `rust/accounts/src/perp_asset_map/metadata.rs` lines 75, 76 and 125. A market's `liquidation_fee_bps` applies only if its `has_liquidation_fee_override` flag is set; otherwise the global default applies.

"
    ));
    md.push_str(&format!("- `global_liquidation_fee_bps`: {global_fee}
"));
    md.push_str(&format!("- `liquidation_fee_exchange_portion_bps`: {exchange_portion} (the share of each liquidation fee routed to the exchange fee pool)

"));
    md.push_str("| Symbol | asset_id | has_liquidation_fee_override | liquidation_fee_bps | Effective rate (bps) |
|---|---|---|---|---|
");
    for want in ["SOL", "BTC", "ETH", "NVDA"] {
        match fees.iter().find(|f| f.0 == want) {
            Some((symbol, id, has, bps)) => md.push_str(&format!(
                "| {symbol} | {id} | {has} | {bps} | {} |
",
                if *has { *bps } else { global_fee }
            )),
            None => md.push_str(&format!("| {want} | not found | | | |
")),
        }
    }
    md.push_str(
        "
## Transfer fee tiers

",
    );
    md.push_str(&format!(
        "Perp asset map at slot {slot}. Field `transfer_fee_tiers` as rise-public `930d600` names it: `rust/accounts/src/perp_asset_map/metadata.rs` lines 57-61 and 69, four tiers of (`position_size_limit` in base lots, `fee_rate` in basis points). The rate is the haircut on a transfer of a position to Phoenix's backstop. What the rate is applied to is not stated in rise-public; see `review/REPORT-LIQUIDATION.md`.

"
    ));
    md.push_str("| Symbol | asset_id | Tier 1 | Tier 2 | Tier 3 | Tier 4 | Lowest rate (bps) | Highest rate (bps) |
|---|---|---|---|---|---|---|---|
");
    for want in ["SOL", "BTC", "ETH", "NVDA"] {
        match tiers.iter().find(|t| t.0 == want) {
            Some((symbol, id, t)) => {
                let cells: Vec<String> = t.iter().map(|(limit, rate)| format!("{limit}: {rate}")).collect();
                let lo = t.iter().map(|x| x.1).min().unwrap_or(0);
                let hi = t.iter().map(|x| x.1).max().unwrap_or(0);
                md.push_str(&format!("| {symbol} | {id} | {} | {lo} | {hi} |
", cells.join(" | ")));
            }
            None => md.push_str(&format!("| {want} | not found | | | | | | |
")),
        }
    }
    print!("{md}");
    std::fs::write(&out_path, md).unwrap();
    eprintln!("wrote {out_path}");
}
