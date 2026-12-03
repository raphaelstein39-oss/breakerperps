//! Golden vectors for the web app's TypeScript encoders
//! (`packages/core/test/vectors.json`). The instructions come from the same
//! helpers the LiteSVM tests send, so a byte-equal TS encoder builds what
//! these tests prove. Without BREAKER_WRITE_VECTORS=1 the test compares with
//! the committed file and fails on any drift.

mod support;

use breaker::arm::ArmParams;
use breaker::rule::{DELEGATE_SEED, PositionSide, RULE_LEN, RULE_SEED, Rule, STATUS_ARMED, STATUS_TRIPPED};
use phoenix_rise::accounts::PhoenixAccount;
use phoenix_rise::accounts::pda::{derive_active_trader_buffer_address, derive_global_trader_index_address};
use phoenix_rise::core::TraderKey;
use phoenix_rise::ix::constants::{PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_LOG_AUTHORITY, PROD_PHOENIX_PROGRAM_ID};
use phoenix_rise_litesvm_test::SdkLocalnetContext;
use serde_json::{Value, json};
use solana_instruction::Instruction;
use solana_pubkey::Pubkey;
use phoenix_rise_litesvm_test::parse_pubkey;
use support::*;

const POSITION_AUTHORITY_PERMISSION: u64 = 1 << 13;

fn ix_json(ix: &Instruction) -> Value {
    json!({
        "programId": ix.program_id.to_string(),
        "accounts": ix.accounts.iter().map(|m| json!({
            "pubkey": m.pubkey.to_string(),
            "isSigner": m.is_signer,
            "isWritable": m.is_writable,
        })).collect::<Vec<_>>(),
        "data": ix.data.iter().map(|b| format!("{b:02x}")).collect::<String>(),
    })
}

fn case(context: &SdkLocalnetContext, name: &str, market: &str, wallet: Pubkey, params: ArmParams, status: u8) -> Value {
    let program_id = Pubkey::new_from_array(breaker::ID);
    let trader_account = TraderKey::new_with_idx(wallet, 0, 0).pda();
    let delegate = delegate_address(&program_id, &trader_account, params.nonce);
    let permission = permission_address(&wallet, &delegate);
    let arm = vec![
        create_permission_ix(&wallet, &wallet, &delegate),
        set_permission_ix(&wallet, &delegate, POSITION_AUTHORITY_PERMISSION, Some(params.expires_at), Some(1)),
        arm_ix(&program_id, &wallet, &trader_account, &permission, context, &params),
    ];
    let revoke = vec![
        disarm_ix(&program_id, &wallet, &trader_account, &wallet),
        set_permission_ix(&wallet, &delegate, 0, None, None),
    ];
    let (_, bump) = Pubkey::find_program_address(&[RULE_SEED, trader_account.as_ref()], &program_id);
    let (_, delegate_bump) = Pubkey::find_program_address(
        &[DELEGATE_SEED, trader_account.as_ref(), &params.nonce.to_le_bytes()],
        &program_id,
    );
    let rule = Rule {
        trader_account: trader_account.to_bytes(),
        authority: wallet.to_bytes(),
        rent_recipient: wallet.to_bytes(),
        nonce: params.nonce,
        asset_id: params.asset_id,
        side: params.side,
        status,
        bump,
        delegate_bump,
        threshold_bps: params.threshold_bps,
        max_slippage_bps: params.max_slippage_bps,
        max_base_lots: params.max_base_lots,
        min_base_lots: params.min_base_lots,
        expires_at: params.expires_at,
    };
    let m = context.market(market);
    let trip = TripAccounts {
        rule: rule_address(&program_id, &trader_account),
        phoenix: phoenix_id(),
        hawkeye: hawkeye_id(),
        log_authority: key(PHOENIX_LOG_AUTHORITY.to_bytes()),
        global_config: key(PHOENIX_GLOBAL_CONFIGURATION.to_bytes()),
        delegate,
        permission,
        trader_account,
        perp_asset_map: perp_asset_map(context),
        orderbook: parse_pubkey(&m.orderbook).unwrap(),
        spline: parse_pubkey(&m.spline).unwrap(),
        gti: gti(context),
        atb: atb(context),
    };
    let mut rule_data = vec![0u8; RULE_LEN];
    rule.encode(&mut rule_data).unwrap();
    json!({
        "name": name,
        "ruleStatus": status,
        "ruleAccountData": rule_data.iter().map(|b| format!("{b:02x}")).collect::<String>(),
        "wallet": wallet.to_string(),
        "traderAccount": trader_account.to_string(),
        "params": {
            "nonce": params.nonce.to_string(),
            "assetId": params.asset_id,
            "side": match params.side { PositionSide::Long => "long", PositionSide::Short => "short" },
            "thresholdBps": params.threshold_bps,
            "maxBaseLots": params.max_base_lots.to_string(),
            "minBaseLots": params.min_base_lots.to_string(),
            "maxSlippageBps": params.max_slippage_bps,
            "expiresAt": params.expires_at.to_string(),
        },
        "rule": rule_address(&program_id, &trader_account).to_string(),
        "delegate": delegate.to_string(),
        "permission": permission.to_string(),
        "armInstructions": arm.iter().map(ix_json).collect::<Vec<_>>(),
        "revokeInstructions": revoke.iter().map(ix_json).collect::<Vec<_>>(),
        "trip": {
            "orderbook": trip.orderbook.to_string(),
            "spline": trip.spline.to_string(),
            "gti": trip.gti.iter().map(|k| k.to_string()).collect::<Vec<_>>(),
            "atb": trip.atb.iter().map(|k| k.to_string()).collect::<Vec<_>>(),
            "instruction": ix_json(&trip_ix(&program_id, &trip)),
        },
    })
}

fn hex(data: &[u8]) -> String {
    data.iter().map(|b| format!("{b:02x}")).collect()
}

/// Permission account bytes as Phoenix writes them: granted for one order,
/// then after SetPermission(0, None, None).
fn permission_accounts(context: &mut SdkLocalnetContext) -> Value {
    let program_id = Pubkey::new_from_array(breaker::ID);
    let actor = context.actor("taker0");
    let wallet = parse_pubkey(&actor.pubkey).unwrap();
    let trader_account = parse_pubkey(&actor.trader_account).unwrap();
    let delegate = delegate_address(&program_id, &trader_account, NONCE);
    let permission = permission_address(&wallet, &delegate);
    let expires_at = unix_timestamp(context) + RULE_TTL_SECONDS;
    send(
        context,
        vec![
            create_permission_ix(&wallet, &wallet, &delegate),
            set_permission_ix(&wallet, &delegate, POSITION_AUTHORITY_PERMISSION, Some(expires_at), Some(1)),
        ],
        &actor.seed,
        "vector permission",
    );
    let granted = context.account_data(&permission);
    send(context, vec![set_permission_ix(&wallet, &delegate, 0, None, None)], &actor.seed, "vector revoke");
    let revoked = context.account_data(&permission);
    json!({
        "authority": wallet.to_string(),
        "user": delegate.to_string(),
        "expiresAt": expires_at.to_string(),
        "granted": hex(&granted),
        "revoked": hex(&revoked),
    })
}

fn vectors() -> Value {
    let (mut context, _) = new_context();
    let permission_accounts = permission_accounts(&mut context);
    let cases = vec![
        case(&context, "btc long, mainnet asset id 1", "BTC", Pubkey::new_from_array([7; 32]), ArmParams {
            nonce: 1_796_250_000_123,
            asset_id: 1,
            side: PositionSide::Long,
            threshold_bps: 22_000,
            max_base_lots: 40_000,
            min_base_lots: 32_000,
            max_slippage_bps: 120,
            expires_at: 1_796_850_000,
        }, STATUS_ARMED),
        case(&context, "sol short, large values", "SOL", Pubkey::new_from_array([200; 32]), ArmParams {
            nonce: u64::MAX - 5,
            asset_id: 0,
            side: PositionSide::Short,
            threshold_bps: 10_001,
            max_base_lots: u64::MAX,
            min_base_lots: 1,
            max_slippage_bps: 196,
            expires_at: i64::MAX - 1,
        }, STATUS_TRIPPED),
    ];
    json!({
        "programId": Pubkey::new_from_array(breaker::ID).to_string(),
        "phoenixProgramId": phoenix_id().to_string(),
        "permissionAccountDiscriminant": PhoenixAccount::PermissionAccount.discriminant().iter().map(|b| format!("{b:02x}")).collect::<String>(),
        "perpAssetMap": perp_asset_map(&context).to_string(),
        "permissionAccounts": permission_accounts,
        "phoenixGlobalConfiguration": key(PHOENIX_GLOBAL_CONFIGURATION.to_bytes()).to_string(),
        "phoenixLogAuthority": key(PHOENIX_LOG_AUTHORITY.to_bytes()).to_string(),
        // Arena PDAs for index 1 to 3 from the Rust SDK (rise-public rust/accounts/src/pda.rs):
        // the fixture and mainnet have only the header, so the trip vectors never contain one.
        "arenaAddresses": {
            "globalTraderIndex": (1..=3u16).map(|i| derive_global_trader_index_address(&PROD_PHOENIX_PROGRAM_ID, i).to_string()).collect::<Vec<_>>(),
            "activeTraderBuffer": (1..=3u16).map(|i| derive_active_trader_buffer_address(&PROD_PHOENIX_PROGRAM_ID, i).to_string()).collect::<Vec<_>>(),
        },
        "cases": cases,
    })
}

#[test]
fn ts_vectors_match_the_committed_file() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/core/test/vectors.json");
    let fresh = serde_json::to_string_pretty(&vectors()).unwrap() + "\n";
    if std::env::var("BREAKER_WRITE_VECTORS").as_deref() == Ok("1") {
        std::fs::write(&path, &fresh).unwrap();
        println!("VECTORS written to {}", path.display());
    }
    let committed = std::fs::read_to_string(&path).expect("packages/core/test/vectors.json missing; run with BREAKER_WRITE_VECTORS=1");
    assert_eq!(committed, fresh, "vectors drifted; regenerate with BREAKER_WRITE_VECTORS=1 and rerun the TS tests");
}
