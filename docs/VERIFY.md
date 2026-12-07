# Verify the program on mainnet

The Breaker program on Solana mainnet is byte for byte the default build of this repository. This page shows how to check that yourself, with public tools and without a key.

| | |
|---|---|
| Program ID | `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro` |
| ProgramData account | `7ti7BgrVmwW1sgJaScHgdgR6xe3g4SePsBfBYxpA7Y7e` |
| Upgrade authority | `88zqz3Bi4J7Xwcc4djFCQBB8VBR6Kx5mm5g6hQ8Ki5ar` (kept on purpose, see below) |
| Built from | commit `ba378ea27131d7c94a2c575b219ef1a13d59954d` |
| Deployed | 4 December 2026, slot 477545939 |
| Program file | 166,488 bytes, sha256 `551b51b778d7192f4967261c3f87fe6d5c941060b20ac0a386e5772069aa831b` |

`deployments/mainnet.json` records the commit, the sha256, the date, the slot, the program ID and the upgrade authority. The web app uses only the first four; it reads program ID and upgrade authority from chain.

## What you need

The toolchain in `docs/SETUP.md`: Solana CLI 4.1.2 (Agave) with `cargo build-sbf` 4.1.0 and platform-tools v1.54, git, and Bun 1.4.5 for the comparison script. The program's hash depends on the Agave and platform-tools versions; `cargo build-sbf` brings its own Rust compiler.

## 1. Build

```sh
git clone --recurse-submodules https://github.com/raphaelstein39-oss/breakerperps.git breaker
cd breaker
git checkout 0c7463beb344c3bdb4bc771c90339c52941054e6    # (ba378ea in the development repository, as recorded in deployments/mainnet.json)
git submodule update --init
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3
sha256sum programs/breaker/target/deploy/breaker.so
# 551b51b778d7192f4967261c3f87fe6d5c941060b20ac0a386e5772069aa831b
```

This is the default build, the only one that may be deployed. It has no features: the gate probe and the instructions inherited from rise-public's example exist only in the test-only build (`docs/SETUP.md`), and `programs/breaker/tests/probe_absent.rs` checks that the default build rejects them.

The current `main` builds the same file. Since `ba378ea`, only `programs/breaker/examples/mainnet_facts.rs` changed in `programs/breaker` and `vendor`, and an example is not part of the program. A build of `main` at `a34826e` on 7 December 2026 gave the same 166,488 bytes and the same sha256.

## 2. Read the program from chain

```sh
solana program dump FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro /tmp/breaker-mainnet.so -u https://api.mainnet-beta.solana.com
```

## 3. Compare

```sh
git checkout main
bun --no-env-file run scripts/compare-deployed.ts /tmp/breaker-mainnet.so deployments/mainnet.json
# MATCH: the first 166488 bytes hash to 551b51b7… (commit ba378ea…); the remaining 0 bytes are zero padding
```

- A program account can be larger than the file deployed into it; the rest is zero padding. The script looks for a prefix of the dump that hashes to the sha256 in `deployments/mainnet.json` and is followed only by zero bytes (`packages/core/src/dump-compare.ts`). It does not strip the zeros first, because a program file can itself end in zero bytes. Here there is no padding.
- `--no-env-file` keeps Bun from loading a `.env` in the working directory. The comparison needs no environment.
- Without Bun: `sha256sum /tmp/breaker-mainnet.so` gives the same hash as long as the dump has no padding, as now.

## 4. Upgrade authority

```sh
solana program show FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro -u https://api.mainnet-beta.solana.com
# Authority: 88zqz3Bi4J7Xwcc4djFCQBB8VBR6Kx5mm5g6hQ8Ki5ar
# Last Deployed In Slot: 477545939
# Data Length: 166488 (0x28a58) bytes
```

The command reads only and signs nothing. The check on 5 December passed `-k` with a throwaway keypair file, because that machine had no default keypair configured.

The upgrade authority is kept (`SPEC.md` section 11b). Whoever holds it can replace the program, and then the steps above stop matching. Check again before you rely on it. The web app shows the program ID and the upgrade authority from chain, and the build commit from `deployments/mainnet.json`, labelled as recorded in the repository.

## Done so far

- 5 December 2026: dump of the deployed program and `compare-deployed.ts`, MATCH with 0 bytes padding.
- 7 December 2026: a fresh build of `ba378ea` with the toolchain above, byte for byte equal to the program data on chain; a build of `main` at `a34826e`, same sha256.

Not used: `solana-verify` and its container builds. The native build above is reproducible as it is.
