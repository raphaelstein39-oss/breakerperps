//! REVIEW-programm.md S2: the arena loop in `trip` (indices >= 1) never runs
//! against the fixture or mainnet, which have one arena each. This pure test
//! checks the seeds `trip` derives arena addresses from against the SDK's
//! `rust/accounts/src/pda.rs` lines 7 to 14, for indices 1 to 3.
//!
//! The program searches the bump with pinocchio's `find_program_address`,
//! which is a syscall on chain and returns nothing on the host. The test runs
//! the same search over the same seeds with `solana_pubkey`.

use breaker::checks::phoenix_id;
use breaker::trip::{ATB_SEED, GTI_SEED, arena_seeds};
use phoenix_rise::accounts::pda::{
    derive_active_trader_buffer_address, derive_global_trader_index_address,
};
use phoenix_rise::ix::constants::PROD_PHOENIX_PROGRAM_ID;
use solana_pubkey::Pubkey;

fn breaker_arena_address(seed: &[u8], index: usize) -> Pubkey {
    let (prefix, index_bytes) = arena_seeds(seed, index);
    Pubkey::find_program_address(&[prefix, &index_bytes], &Pubkey::new_from_array(phoenix_id())).0
}

#[test]
fn trip_uses_the_mainnet_phoenix_program_id() {
    assert_eq!(Pubkey::new_from_array(phoenix_id()), PROD_PHOENIX_PROGRAM_ID);
}

#[test]
fn arena_addresses_match_the_sdk_for_index_1_to_3() {
    for index in 1..=3u16 {
        assert_eq!(
            breaker_arena_address(GTI_SEED, index as usize),
            derive_global_trader_index_address(&PROD_PHOENIX_PROGRAM_ID, index),
            "global trader index arena {index}"
        );
        assert_eq!(
            breaker_arena_address(ATB_SEED, index as usize),
            derive_active_trader_buffer_address(&PROD_PHOENIX_PROGRAM_ID, index),
            "active trader buffer arena {index}"
        );
    }
}
