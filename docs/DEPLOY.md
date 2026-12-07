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
| Rent on mainnet, programdata account (file + 45 bytes), 5,080 lamports per byte, measured at the deploy on 4 December 2026 | 0.84663788 SOL | not deployed | not deployed |
| Rent on mainnet, program account (36 bytes), same rate | 0.00083312 SOL | not deployed | not deployed |
| Rent, programdata account, local validator (6,960 lamports per byte) | 1.15996056 SOL (`solana rent 166533`) | 1.1592924 SOL | 1.22466072 SOL |
| Rent, program account, local validator (6,960 lamports per byte) | 0.00114144 SOL | 0.00114144 SOL | 0.00114144 SOL |
| Paid by the deployer on a local validator, all in | 1.161947 SOL: the two rents and 169 fees of 5,000 lamports | 1.16127884 SOL | 1.22669216 SOL |
| Program suites, `BREAKER_SO` on this file | 79 and 95 passed, 0 skipped | 49 and 65 passed, 0 skipped (with the v3 and arm-cost tests) | 47 and 62 passed, 0 skipped (2 December, before the v3 and arm-cost tests) |
| Compute units, arm transaction (create permission, set permission, arm) | 43,168 | 43,170 | 43,178 |
| Compute units, trip with two / three positions | 172,567 / 187,835 | 176,836 / 193,065 | 176,865 / 193,094 |
| Compute units, trip that cancels an own resting bid | 191,666 | 203,527 | 203,556 |
| Compute units, trip on a local validator with mainnet's BTC book and a real trader account | not measured on this file | 302,394 (3 December) | not measured |

The compute units of the two v3 columns cannot be compared. The
3 December file (`9b208cd7…`) measured 43,168, 172,538 / 187,806 and 191,637
on 4 December (commit 0f940b5). The cause of the difference to its
3 December row is not determined:
- between the two commits the test files only gained tests;
- the Phoenix programs the tests load were fetched again from mainnet on
  4 December at 19:03 UTC;
- Phoenix Eternal and Flight were last deployed on mainnet on 2 December
  (20:42 and 22:59 UTC).

When the 3 December copy was fetched is not known. Under the same tests and
the same Phoenix programs, the file to deploy uses 29 compute units more per
trip and the same for arm.

With `--with-compute-unit-price 1` the same deploy cost 45,176 lamports more
(1.161992176 SOL), on a local validator.

**Rent on mainnet is lower than on the local validator.**
- At the deploy on 4 December 2026 the programdata account on mainnet held
  0.84663788 SOL and the program account 0.00083312 SOL. That is 5,080
  lamports per byte (SIMD-0437-2), and `solana rent 166533` and `solana rent 36`
  against mainnet gave the same values.
- A local validator (solana-cli 4.1.2) charged 6,960 lamports per byte, even
  with that feature active.
- The rate can fall further with later stages of SIMD-0437. On 4 December the
  stages for 2,575, 1,322 and 696 lamports per byte were inactive on mainnet.
- Read it against mainnet again before an upgrade, for example
  `solana rent <bytes> -u "$DEPLOY_RPC_URL"`.

The fixture numbers understate a real book: the keeper's trip against a cloned
mainnet account and order book used 302,394 compute units. The keeper sets
the limit from a simulation (plus 20%), so this needs no change.

The deploy first writes a buffer account of the same size and then moves
its lamports into the programdata account, so about 0.85 SOL plus fees is
needed once on mainnet (4 December 2026; 1.16 SOL on a local validator). A later upgrade needs a second buffer of the new size for the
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
(`TestFeature1…`, `TestFeature2…`). A third run switched off all 32
features that were active on the local validator and not on mainnet, among
them syscalls such as `remaining_compute_units`, `big_mod_exp` and
`blake3`. The validator's active set then equalled mainnet's (247 active, no
difference either way), and the file deployed and matched there too.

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
  "slot": <slot of the deploy transaction>,
  "program_id": "<program ID>",
  "upgrade_authority": "<upgrade authority after the deploy>"
}
```

The web app reads this file at build time (SPEC.md section 11b). While it is
missing, empty or incomplete, the app says "Not deployed on mainnet" and
blocks arming, whatever the chain shows. With it, the app shows the commit
as recorded in the repo; program address and upgrade authority come from
chain. `program_id` and `upgrade_authority` are in the file for people and
scripts; the app does not use them (SPEC.md section 11b).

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

## Mainnet deploy, step by step (owner)

Only the owner runs this section. Each step says whether it is **proven on
a local validator** (4 December, solana-cli 4.1.2, the file `551b51b7…`,
throwaway keypairs in place of the placeholders, a local URL in place of
the RPC variable) or **not provable locally**.

Placeholders:

- `<DEPLOY_WALLET_KEYPAIR>`: keypair file of the wallet used only for
  deploys (SPEC.md 11b). It pays and becomes the upgrade authority.
- `<DEPLOY_WALLET_ADDRESS>`: its address, `solana-keygen pubkey <DEPLOY_WALLET_KEYPAIR>`.
- `<PROGRAM_KEYPAIR>`: keypair file of the program address
  `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro`.
- `<BUFFER_KEYPAIR>`: a new keypair file for the deploy buffer (step d).
- `$DEPLOY_RPC_URL`: the mainnet RPC address. Set it yourself in the shell,
  for example `read -rs DEPLOY_RPC_URL && export DEPLOY_RPC_URL`. Never
  print it and never write it to a file. Do not add `-v` (`--verbose`) to
  these commands: it prints `RPC URL: …` (checked locally).

Every command names the URL, and every command that needs a keypair names
it, so nothing comes from the CLI config file.
- Checked locally with a config file whose URL was dead and whose keypair
  did not exist: every command of steps a, d, e and f ran.
- In that setup `solana program show` failed without `-k` ("No default
  signer found"), so it carries `-k` here too.

### a) Preparation (proven on a local validator)

```
solana --version
solana feature status B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g -u "$DEPLOY_RPC_URL"
solana balance -k <DEPLOY_WALLET_KEYPAIR> -u "$DEPLOY_RPC_URL"
solana-keygen pubkey <PROGRAM_KEYPAIR>
git status --short
git rev-parse HEAD
git diff fe84cd8..HEAD -- programs/breaker/src
```

- `solana --version`: every local check used `solana-cli 4.1.2 (…, client:Agave)`.
  Write down a different version.
- SIMD-0500: the v3 file deployed locally with the feature inactive (mainnet
  on 4 December) and active. Write down the status.
- Balance: the deploy cost 1.161947 SOL on a local validator without a
  priority fee; on mainnet the rent was 0.847471 SOL (4 December 2026).
  Keep at least 1.25 SOL for the priority fee and a resumed deploy.
- `solana-keygen pubkey <PROGRAM_KEYPAIR>` must print
  `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro`. Otherwise stop.
- `git status --short` and `git diff fe84cd8..HEAD -- programs/breaker/src`
  must print nothing. Write down the commit from `git rev-parse HEAD`:
  `<COMMIT>` below.

### b) Build (proven locally in a fresh clone)

```
git clone <REPO_URL> breaker-deploy
cd breaker-deploy
git checkout <COMMIT>
git submodule update --init
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3
sha256sum programs/breaker/target/deploy/breaker.so
for w in breaker-probe close-position withdraw-all; do echo "$w: $(strings programs/breaker/target/deploy/breaker.so | grep -c -- "$w")"; done
```

- `sha256sum` must print
  `551b51b778d7192f4967261c3f87fe6d5c941060b20ac0a386e5772069aa831b`.
  Otherwise stop.
- The loop must print 0 for all three words.
- Proven with a clone of the local repo, with `vendor/rise-public` at
  930d600 taken from the local copy. A clone from GitHub was not tried.
- `cargo build-sbf` writes a new random
  `programs/breaker/target/deploy/breaker-keypair.json` in a fresh clone.
  That file is not `<PROGRAM_KEYPAIR>`.
- Instead of a fresh clone: `cargo clean --manifest-path programs/breaker/Cargo.toml`
  in the working copy. That also removes `target/test-only` (step c builds
  it again) and the cached Phoenix programs (step c fetches them again).

### c) Tests on exactly this file (proven locally in the fresh clone: 79 and 95 passed)

```
export PHOENIX_MAINNET_BPF_PROGRAMS=1 RISE_SDK_LOCALNET_REQUIRE_PROGRAMS=1
export BREAKER_SO="$PWD/programs/breaker/target/deploy/breaker.so"
cargo build-sbf --manifest-path programs/breaker/Cargo.toml --arch v3 --features test-only --sbf-out-dir programs/breaker/target/test-only
sha256sum "$BREAKER_SO"
cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture
cargo nextest run --manifest-path programs/breaker/Cargo.toml --no-capture --features test-only
```

- The summaries must read `79 tests run: 79 passed, 0 skipped` and
  `95 tests run: 95 passed, 0 skipped`. Any failure: stop.
- The test-only build does not touch the deploy file: `sha256sum` still
  prints `551b51b7…` (checked).
- The gate tests load the test-only build from `target/test-only` and
  ignore `BREAKER_SO`. All other LiteSVM tests load `BREAKER_SO`; a path
  that does not exist fails them ("BREAKER_SO points to a missing file").
- In a fresh clone the first run reads the Phoenix programs from mainnet
  (public RPC, read only; `PHOENIX_MAINNET_RPC_URL` overrides the address)
  into `programs/breaker/target/deploy/.cache`. On 4 December they were
  byte for byte the ones the repo's tests used.

### d) Deploy exactly this file (command proven locally; priority fee and RPC behaviour not provable locally)

```
solana-keygen new --no-bip39-passphrase -o <BUFFER_KEYPAIR>
sha256sum programs/breaker/target/deploy/breaker.so
solana program deploy programs/breaker/target/deploy/breaker.so \
  --program-id <PROGRAM_KEYPAIR> \
  --upgrade-authority <DEPLOY_WALLET_KEYPAIR> \
  -k <DEPLOY_WALLET_KEYPAIR> \
  --buffer <BUFFER_KEYPAIR> \
  --with-compute-unit-price <MICRO_LAMPORTS_PER_CU> \
  --max-sign-attempts 20 \
  --use-rpc \
  -u "$DEPLOY_RPC_URL"
```

Check the hash again directly before the deploy command; it must still be
`551b51b7…`. Every flag is in `solana program deploy --help` of solana-cli
4.1.2 (the output of 4 December is kept with REPORT-H13b).

| Flag | Why | Proof |
| --- | --- | --- |
| `--program-id <PROGRAM_KEYPAIR>` | Deploys to `FSsN…`. The help says the program id "must be a signer for initial deploys". | Local |
| `--upgrade-authority <DEPLOY_WALLET_KEYPAIR>` | SPEC.md 11b: the authority is kept and held by the deploy wallet. Named, so that no keypair from a config file becomes the authority. | Local: `Authority:` was the deploying wallet |
| `-k <DEPLOY_WALLET_KEYPAIR>` | Pays rent and fees. | Local |
| `--buffer <BUFFER_KEYPAIR>` | A known buffer. After an interruption the same command continues and writes only the missing parts (step f). | Local |
| `--with-compute-unit-price <MICRO_LAMPORTS_PER_CU>` | Priority fee, so that the about 170 transactions land when mainnet is busy. | The flag ran locally (value 1: 45,176 lamports more). The right value is **not provable locally**: take it from the RPC provider's fee estimate on the day. |
| `--max-sign-attempts 20` | The default is 5, about 5 minutes ("Each blockhash is valid for about 60 seconds"). 20 gives unconfirmed writes more rounds of re-signing and resending. | The flag ran locally. The effect needs a busy network: **not provable locally**. |
| `--use-rpc` | Sends the write transactions to `$DEPLOY_RPC_URL` instead of the validators' TPU ports (help text). | The flag ran locally. Whether the mainnet RPC accepts the writes without a rate limit is **not provable locally**. If it refuses, run the same command again; with `--buffer` it continues. |

Not used:
- `--max-len`: without it the account gets exactly the file's length
  (checked on 3 December); the help offers `--no-auto-extend`, so the CLI
  extends the account on an upgrade.
- `--final`: it would remove the upgrade authority, against SPEC.md 11b.
- `--skip-preflight` and `--skip-feature-verify`.

### e) After the deploy (proven locally, except that the address is `FSsN…` and the RPC is mainnet)

```
solana program show FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro -k <DEPLOY_WALLET_KEYPAIR> -u "$DEPLOY_RPC_URL"
solana program dump FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro /tmp/breaker-mainnet.so -u "$DEPLOY_RPC_URL"
```

`solana program show` must give:
- `Program Id: FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro`;
- `Owner: BPFLoaderUpgradeab1e11111111111111111111111`;
- `Authority:` `<DEPLOY_WALLET_ADDRESS>`;
- `Data Length: 166488 (0x28a58) bytes`.

Write down `Last Deployed In Slot`.

In the working copy at `<COMMIT>`, write `deployments/mainnet.json` as
described in "Record the deployment":
- `commit`: `<COMMIT>`;
- `sha256`: `551b51b7…`, in full;
- `date`: the date in UTC;
- `slot`: the slot written down above.

Then:

```
bun run scripts/compare-deployed.ts /tmp/breaker-mainnet.so deployments/mainnet.json
VITE_RPC_URL=https://example.invalid bun run --cwd app build && grep -rl "<COMMIT>" app/dist
```

- `compare-deployed.ts` must print `MATCH: the first 166488 bytes hash to
  551b51b7…` and exit 0.
- `grep` must name one file in `app/dist/assets/`. Locally: one file with
  the record, none without it.
- Proven locally:
  - `show`, `dump` and the comparison, against a local validator, with a
    record in a scratch folder;
  - the app build with a record, in a scratch clone. The repo had no
    `deployments/mainnet.json` then (before the deploy on 4 December); the
    owner wrote it after the deploy.

### f) If something goes wrong (proven on a local validator, 4 December)

1. **Is the program there already?** Run `solana program show
   FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro -k <DEPLOY_WALLET_KEYPAIR> -u "$DEPLOY_RPC_URL"`. If
   it shows `Data Length: 166488` and your authority, the deploy landed: go
   to step e.
2. **Find open buffers:**

   ```
   solana program show --buffers --buffer-authority <DEPLOY_WALLET_ADDRESS> -k <DEPLOY_WALLET_KEYPAIR> -u "$DEPLOY_RPC_URL"
   ```

   Locally, after Ctrl-C at about half of the writes:

   ```
   Buffer Address                               | Authority                                    | Balance
   F4a3BUFg2Er2G8PNcFXGgbHjDWvpwHxcBZbmGQbSonNw | GQkYp4FTL6UxH2NiqreWRNCbKwWMZKpn62WCKRzWbjjU | 1.15996056 SOL
   ```

3. **Continue.** Run the same deploy command from step d, with the same
   `--buffer <BUFFER_KEYPAIR>`. It writes only what is missing:
   - locally, 94 fees of 5,000 lamports (plus the program account's rent)
     against 169 for a whole deploy, after 83 of 163 one-kilobyte blocks
     were written;
   - the deployed program then matched the hash.

   The buffer address alone in place of the keypair (`--buffer <BUFFER_ADDRESS>`)
   also worked locally. The help names a signer, so the keypair is the way
   to rely on.
4. **Give up and get the lamports back:**

   ```
   solana program close <BUFFER_ADDRESS> -k <DEPLOY_WALLET_KEYPAIR> -u "$DEPLOY_RPC_URL"
   solana program close --buffers -k <DEPLOY_WALLET_KEYPAIR> -u "$DEPLOY_RPC_URL"
   ```

   - The first closes one buffer, the second every buffer of that
     authority.
   - The buffer's lamports go back to the wallet. Locally a buffer held
     1.15996056 SOL and the wallet rose by 1.15991056 SOL. The difference
     of 50,000 lamports is fees. I did not separate the close's own fee
     from writes still landing after Ctrl-C.
   - Each new deploy without `--buffer` opens another buffer that holds
     the rent for the whole file (0.85 SOL on mainnet on 4 December 2026)
     until it is used or closed.
5. **What the CLI prints.**
   - After Ctrl-C it prints nothing (locally: no output, exit 130). The
     buffer is then found only with step 2.
   - After an error it prints a 12-word phrase for the buffer keypair and
     the `solana program close <BUFFER_ADDRESS>` command. This was seen on
     the local validator on 3 December, when SIMD-0500 refused the v0 file.
   - `solana-keygen recover -o <BUFFER_KEYPAIR>` turns that phrase back
     into a keypair file. That command was not run locally.
