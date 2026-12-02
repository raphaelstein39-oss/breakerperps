//! SPEC.md 11c: the gate probe is test-only. The default build (the one that
//! would be deployed) must not contain it.

mod support;

use phoenix_rise::ix::constants::compute_discriminant;
use solana_instruction::Instruction;
use solana_instruction::error::InstructionError;
use solana_transaction_error::TransactionError;

#[test]
fn default_build_rejects_trip_probe_instruction() {
    let (mut context, program_id) = support::new_context();
    context.add_signer("caller", 1_000_000_000);
    // Tag plus a plausible parameter blob; no accounts. With the probe compiled
    // in, this would reach the probe's parameter decoding instead.
    let mut data = compute_discriminant("global:trip_probe").to_vec();
    data.extend_from_slice(&[0u8; 64]);
    let ix = Instruction {
        program_id,
        accounts: vec![],
        data,
    };
    let failed = context
        .try_send_instructions_with_metadata(vec![ix], "caller")
        .expect_err("the default build must reject the trip_probe instruction");
    for log in &failed.meta.logs {
        println!("{log}");
    }
    assert_eq!(
        failed.err,
        TransactionError::InstructionError(0, InstructionError::InvalidInstructionData)
    );
    assert!(
        failed
            .meta
            .logs
            .iter()
            .any(|l| l.contains("unknown instruction discriminator")),
        "rejected as an unknown instruction, not inside the probe"
    );
}

#[test]
fn default_build_contains_no_probe_code() {
    let bytes = std::fs::read(support::default_program_path()).unwrap();
    for needle in [&b"breaker-probe"[..], &b"trip_probe"[..]] {
        assert!(
            !bytes.windows(needle.len()).any(|w| w == needle),
            "default breaker.so contains {:?}",
            String::from_utf8_lossy(needle)
        );
    }
}
