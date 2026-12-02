//! Shared helpers for the Breaker program tests. Real mainnet Phoenix, Hawkeye
//! and Ember binaries in LiteSVM, no mocks.

#![allow(dead_code)]

use std::path::PathBuf;

use phoenix_rise_litesvm_test::{
    PHOENIX_REPO_ROOT_ENV, SdkLocalnetContext, SdkLocalnetProgram, default_sdk_localnet_fixture,
    find_sdk_localnet_program_paths, sdk_localnet_vm_required,
};
use solana_pubkey::Pubkey;

/// Default (release) build: `cargo build-sbf` writes `target/deploy/breaker.so`.
/// The gate-probe build goes to `target/gate-probe/` and is never loaded here.
pub fn default_program_path() -> PathBuf {
    if let Ok(path) = std::env::var("BREAKER_SO") {
        let path = PathBuf::from(path);
        assert!(path.exists(), "BREAKER_SO points to a missing file");
        return path;
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let mut roots = vec![manifest_dir.clone(), manifest_dir.join("../..")];
    if let Ok(root) = std::env::var(PHOENIX_REPO_ROOT_ENV) {
        roots.push(PathBuf::from(root));
    }
    roots
        .into_iter()
        .flat_map(|root| {
            [
                root.join("target/deploy/breaker.so"),
                root.join("programs/breaker/target/deploy/breaker.so"),
            ]
        })
        .find(|p| p.exists())
        .expect("breaker.so missing; run cargo build-sbf --manifest-path programs/breaker/Cargo.toml")
}

/// Fresh LiteSVM context with the mainnet Phoenix programs and the default
/// Breaker build. Panics instead of skipping, so a missing binary can never
/// look like a pass.
pub fn new_context() -> (SdkLocalnetContext, Pubkey) {
    let program_paths = find_sdk_localnet_program_paths()
        .expect("Phoenix program binaries missing; set PHOENIX_MAINNET_BPF_PROGRAMS=1");
    assert!(
        sdk_localnet_vm_required(),
        "run with RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1 so nothing is skipped"
    );
    let program_id = Pubkey::new_from_array(breaker::ID);
    let fixture = default_sdk_localnet_fixture().expect("fixture should deserialize");
    let mut context = SdkLocalnetContext::new_with_programs(
        fixture,
        program_paths,
        [SdkLocalnetProgram::new(program_id, default_program_path())],
    );
    context.execute_setup();
    context.svm.warp_to_slot(200);
    context.send_fixture_transaction("oracleSetPrices");
    context.send_fixture_transaction("splineUpdatePrices");
    (context, program_id)
}
