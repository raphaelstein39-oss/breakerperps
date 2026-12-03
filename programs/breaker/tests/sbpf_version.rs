//! SPEC.md 11e: Breaker is built and deployed as SBPF v3, because SIMD-0500
//! (feature B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g) refuses every other
//! format once active. The suites load whatever file the build left in
//! target/, so this test makes them fail when they ran on another format.
//!
//! The version is the ELF header's e_flags (solana-sbpf 0.21.1 `elf.rs`
//! line 1285: 0 = v0 ... 3 = v3). The strict loader that v3 uses requires
//! e_machine EM_BPF = 247 (`elf.rs` line 513); v0 builds carry EM_SBPF = 263.

mod support;

fn elf_machine_and_flags(path: &std::path::Path) -> (u16, u32) {
    let bytes = std::fs::read(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    assert!(bytes.len() > 52 && &bytes[..4] == b"\x7fELF", "{} is not an ELF file", path.display());
    (
        u16::from_le_bytes([bytes[18], bytes[19]]),
        u32::from_le_bytes([bytes[48], bytes[49], bytes[50], bytes[51]]),
    )
}

#[test]
fn default_build_is_sbpf_v3() {
    let path = support::default_program_path();
    assert_eq!(
        elf_machine_and_flags(&path),
        (247, 3),
        "{} is not SBPF v3; build with cargo build-sbf --arch v3",
        path.display()
    );
}

#[cfg(feature = "test-only")]
#[test]
fn test_only_build_is_sbpf_v3() {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let path = [root.join("target/test-only/breaker.so"), root.join("../../target/test-only/breaker.so")]
        .into_iter()
        .find(|p| p.exists())
        .expect("test-only breaker.so missing");
    assert_eq!(
        elf_machine_and_flags(&path),
        (247, 3),
        "{} is not SBPF v3; build with --arch v3",
        path.display()
    );
}
