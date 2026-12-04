# Deploying

Two separate things: the web app (static, Cloudflare) and the Breaker
program (Solana mainnet, done by the owner). Nothing here is run by the
agent against mainnet.

## Web app

Cloudflare Pages project `breaker`, set up by the owner (3 December).

| Branch | Published as |
| --- | --- |
| `release` | Production: https://breakerperps.com and https://breaker-dqg.pages.dev |
| `main` | Preview |

| Setting | Value |
| --- | --- |
| Build command | `bun install --frozen-lockfile && bun run --cwd app build && bash scripts/check-dist.sh app/dist` |
| Output directory | `app/dist` |
| Build variables | `VITE_RPC_URL`, `SKIP_DEPENDENCY_INSTALL=1` |

`VITE_RPC_URL` is the Helius secure URL without a key. It ends up in the
public bundle, so it must never be the keyed URL. The build reads nothing
else from the environment. `SKIP_DEPENDENCY_INSTALL=1` stops Cloudflare's
own install step; the build command installs from `bun.lock` instead.

There is no `BUN_VERSION`: the build image brings bun 1.4.4. `bun.lock` is
the text lockfile, which needs bun 1.2 or later.

Submodules are not needed for the app build.

The app is static: no server code, no wallet keys, no transactions on the
build side. Signing happens in the user's wallet.

### Publishing

```
git push origin main:release
```

Only the owner runs this. Agents never push to `release` (`CLAUDE.md`, hard
limits).

### Check the build for a keyed URL

The last step of the build command. Locally:

```
bun run --cwd app build
bash scripts/check-dist.sh app/dist
```

It fails (exit 1) if any file in the build contains `api-key=`, and prints
only the file names. It does not read `.env`.

Checked on 3 December at commit 5969395 in a fresh clone of `main` with the
build command above (bun 1.4.5 locally, `VITE_RPC_URL` set to a placeholder,
`SKIP_DEPENDENCY_INSTALL=1`): install, build and check pass with nothing else
installed; a file with `api-key=` placed in `app/dist` makes the check fail
with exit 1. Not checked: the build on Cloudflare's image with bun 1.4.4.

## Program

The deployed build is the default (non-test) build in SBPF v3 (SPEC.md
sections 11c and 11e):

```
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3
```

Output: `programs/breaker/target/deploy/breaker.so`. Before deploying, run
both program suites on this build and on the v3 test-only build (commands in
`CLAUDE.md`); `tests/sbpf_version.rs` fails if either file is not v3.

The file to deploy was measured on 4 December at commit e216af4 with
solana-cli 4.1.2 (Agave), platform-tools v1.54. The two columns of
3 December are kept as history: the v3 file of that day is the one before
`post_check` and `price_limit` became `pub` (REPORT-H13), which changed the
binary.

| | v3, the file to deploy (4 December, e216af4) | v3 before H13 (3 December, 02984b5) | v0 fallback (3 December, 02984b5) |
| --- | --- | --- | --- |
| File | 166,488 bytes, `e_machine` 247, `e_flags` 3 | 166,392 bytes, `e_machine` 247, `e_flags` 3 | 175,784 bytes, `e_machine` 263, `e_flags` 0 |
| SHA-256 | `551b51b778d7192f4967261c3f87fe6d5c941060b20ac0a386e5772069aa831b` | `9b208cd7b88d518581737c006ba277a9a73b80d90b3d5ea8eb6f1fffe329c404` | `e6305de1…2437ee97` |
| Rent, programdata account (file + 45 bytes) | 1.15996056 SOL (`solana rent 166533`) | 1.1592924 SOL | 1.22466072 SOL |
| Rent, program account (36 bytes) | 0.00114144 SOL | 0.00114144 SOL | 0.00114144 SOL |
| Paid by the deployer on a local validator, all in | 1.161947 SOL: the two rents and 169 fees of 5,000 lamports | 1.16127884 SOL | 1.22669216 SOL |
| Program suites, `BREAKER_SO` on this file | 79 and 95 passed, 0 skipped | 49 and 65 passed, 0 skipped (with the v3 and arm-cost tests) | 47 and 62 passed, 0 skipped (2 December, before the v3 and arm-cost tests) |
| Compute units, arm transaction (create permission, set permission, arm) | 43,168 | 43,170 | 43,178 |
| Compute units, trip with two / three positions | 172,567 / 187,835 | 176,836 / 193,065 | 176,865 / 193,094 |
| Compute units, trip that cancels an own resting bid | 191,666 | 203,527 | 203,556 |
| Compute units, trip on a local validator with mainnet's BTC book and a real trader account | not measured on this file | 302,394 (3 December) | not measured |

The compute units of the two v3 columns come from different test code, not
only from different files: the 3 December file (`9b208cd7…`) measured 43,168,
172,538 / 187,806 and 191,637 under the tests of 4 December (commit 0f940b5).
Under the same tests the file to deploy uses 29 compute units more per trip
and the same for arm.

With `--with-compute-unit-price 1` the same deploy cost 45,176 lamports more
(1.161992176 SOL), on a local validator.

The fixture numbers understate a real book: the keeper's trip against a cloned
mainnet account and order book used 302,394 compute units. The keeper sets
the limit from a simulation (plus 20%), so this needs no change.

The deploy first writes a buffer account of the same size and then moves
its lamports into the programdata account, so about 1.16 SOL plus fees is
needed once. A later upgrade needs a second buffer of the new size for the
duration of the upgrade; its lamports come back when it is consumed.

`solana program deploy` without `--max-len` allocates exactly the file
length (checked on the local validator). A larger `--max-len` leaves room
for bigger upgrades and costs rent for the extra bytes.

Checked on a local validator: with SIMD-0500 active, the v0 file is refused
and the v3 file deploys; with SIMD-0500 inactive (mainnet on 3 December) the
v3 file deploys too. In both cases the dump matched the recorded SHA-256.

Checked again on 4 December with the file to deploy (`551b51b7…`):
SIMD-0500 was inactive on mainnet (read from the public RPC, epoch 1105).
On a local validator in that state, and again with SIMD-0500 active, the
file deployed, `solana program show` gave `Data Length: 166488` and the
deploying wallet as authority, and `compare-deployed.ts` matched the dump.
"That state" means the four features about SBPF and loaders that are off on
mainnet are off on the validator too: SIMD-0500, Loader-v4
(`LoaderV4WasAbandoned1…`) and the two SBPFv0 test features
(`TestFeature1…`, `TestFeature2…`). 28 other features that are active on the
local validator and not on mainnet were left on; none of them is about
SBPF, ELF, loaders or deploys.

### SBPF version: check before deploying

Feature `B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g` (SIMD-0500, "Disable
deployment of SBPF v0, v1 and v2 programs") was inactive on mainnet on
3 December and can become active at any epoch boundary. Once active, every
deploy, upgrade and finalisation of a non-v3 program is refused. Check:

```
solana feature status B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g -u https://api.mainnet-beta.solana.com
```

The v0 build (`cargo build-sbf` without `--arch`) is the fallback only if
the v3 build fails a test and the feature is still inactive on the day of
the deploy. A later upgrade of a v0 program would have to be v3 anyway.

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
