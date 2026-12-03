# Deploying

Two separate things: the web app (static, Cloudflare) and the Breaker
program (Solana mainnet, done by the owner). Nothing here is run by the
agent against mainnet.

## Web app

Cloudflare builds the app from GitHub (`main`) and serves it at
https://breakerperps.com.

| Setting | Value |
| --- | --- |
| Root directory | repository root |
| Install command | `bun install` |
| Build command | `bun run --cwd app build` |
| App folder | `app` |
| Output folder | `app/dist` |
| Build variable | `VITE_RPC_URL` (the only one) |

`VITE_RPC_URL` is a key-less RPC URL (the Helius secure URL). It ends up in
the public bundle, so it must never be the keyed URL. The build reads
nothing else from the environment.

Submodules are not needed for the app build.

The app is static: no server code, no wallet keys, no transactions on the
build side. Signing happens in the user's wallet.

### Check the build for a keyed URL

```
bun run --cwd app build
scripts/check-dist.sh app/dist
```

It fails (exit 1) if any file in the build contains `api-key=`, and prints
only the file names. It does not read `.env`.

### Bun version

Local builds and the clean-clone check (3 December) used bun 1.4.5.
`bun.lock` is the text lockfile, which needs bun 1.2 or later. Not yet
checked: which bun Cloudflare's build image installs. If it is older, the
build needs `BUN_VERSION`, which would be a second build variable; that is
the owner's call.

## Program

Only the default build is ever deployed (SPEC.md section 11c):

```
cargo build-sbf --manifest-path programs/breaker/Cargo.toml
```

Output: `programs/breaker/target/deploy/breaker.so`. Measured on 3 December
at commit 8814d6d with solana-cli 4.1.2 (Agave), platform-tools v1.54:

| | |
| --- | --- |
| Default build | 175,784 bytes, SBPF v0 (`e_flags` 0) |
| Rent, programdata account (175,784 + 45 bytes) | 1.22466072 SOL |
| Rent, program account (36 bytes) | 0.00114144 SOL |
| Paid by the deployer on a local validator, all in | 1.22669216 SOL |

The deploy first writes a buffer account of the same size and then moves
its lamports into the programdata account, so about 1.23 SOL plus fees is
needed once. A later upgrade needs a second buffer of the new size for the
duration of the upgrade; its lamports come back when it is consumed.

`solana program deploy` without `--max-len` allocates exactly the file
length (checked on the local validator). A larger `--max-len` leaves room
for bigger upgrades and costs rent for the extra bytes.

### SBPF version: check before deploying

The default build is SBPF v0. On mainnet, feature
`B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g` (SIMD-0500, "Disable
deployment of SBPF v0, v1 and v2 programs") was **inactive** on 3 December,
so a v0 deploy works today. If it activates first, the deploy is refused
("Detected sbpf_version required by the executable which are not enabled";
that is what a local validator with all features active returns). Check:

```
solana feature status B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g -u https://api.mainnet-beta.solana.com
```

If it is active, the program has to be built with `--arch v3` (Phoenix's
own mainnet programs are v3) and the full test suite rerun on that build
before deploying. That has not been done.

### Record the deployment

After the deploy, the owner records it in `deployments/mainnet.json`:

```json
{
  "commit": "<full git commit of the build>",
  "sha256": "<sha256sum of programs/breaker/target/deploy/breaker.so>",
  "date": "<YYYY-MM-DD>",
  "slot": <slot of the deploy transaction>
}
```

The web app reads this file at build time (SPEC.md section 11b). While it is
missing, empty or incomplete, the app says "Not deployed on mainnet" and
blocks arming, whatever the chain shows. With it, the app shows the commit
as recorded in the repo; program address and upgrade authority come from
chain.

After adding the file, build the app and check that the record was picked
up (the glob reads it from outside the Vite root; checked on 3 December in a
scratch clone: a valid record puts the commit in the bundle, a zero-byte
file, `{}` or no file do not):

```
bun run --cwd app build && grep -rl "<the recorded commit>" app/dist
```

### Compare the deployed program with the record

```
solana program dump FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro /tmp/breaker-mainnet.so -u https://api.mainnet-beta.solana.com
bun run scripts/compare-deployed.ts /tmp/breaker-mainnet.so deployments/mainnet.json
```

A dump is the programdata account's data, so it can be longer than the
deployed file: zero padding up to the allocated length (`--max-len`). The
ELF itself can end in zero bytes (the default build ends in 15), so the
padding cannot simply be stripped. The script accepts the dump only if some
prefix hashes to the recorded SHA-256 and every byte after it is zero.
Exit 0 on a match, 1 on a mismatch.

Proven on a local validator (3 December, solana-cli 4.1.2, the SBPF
features set as on mainnet):

| Case | Dump | Result |
| --- | --- | --- |
| Default deploy | 175,784 bytes | match, 0 bytes padding |
| Deploy with `--max-len 250000` | 250,000 bytes | match at 175,784, 74,216 zero bytes |
| The test-only build, compared with the default build's hash | 279,624 bytes | mismatch, exit 1 |
