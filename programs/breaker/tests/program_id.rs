//! SPEC.md 11d: Breaker declares its own program address, not the address of
//! Phoenix's example program (rise-public
//! `programs/close-position-and-withdraw/src/lib.rs` line 19).

use solana_pubkey::Pubkey;

const EXAMPLE_PROGRAM_ID: &str = "6oy4nTsJWjAyMX86fxbWVK7UfpWPzzG6AdLouhLNkoen";
const BREAKER_PROGRAM_ID: &str = "FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro";

#[test]
fn declared_id_is_breaker_and_not_the_example_id() {
    let declared = Pubkey::new_from_array(breaker::ID);
    assert_ne!(declared.to_string(), EXAMPLE_PROGRAM_ID, "still the rise-public example ID");
    assert_eq!(declared.to_string(), BREAKER_PROGRAM_ID);
}
