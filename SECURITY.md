# Security

## Reporting a vulnerability

Report it privately through GitHub: on this repository's "Security" tab, choose "Report a vulnerability". Please do not open a public issue for it.

A useful report says what is affected (program, keeper or web app), the commit or the deployed program, and the steps or the transaction that show the problem. The program tests run in LiteSVM against the mainnet builds of Phoenix and Hawkeye (README, "Quick start"); a failing test there is the clearest evidence. Please test only with accounts that are yours.

## Status

- The program is **unaudited**. The owner uses it with a dedicated demo wallet at small size (SPEC.md section 11b).
- The program's **upgrade authority is kept** by a single wallet: `88zqz3Bi4J7Xwcc4djFCQBB8VBR6Kx5mm5g6hQ8Ki5ar`. Whoever holds it can replace the program's code, and that code is what narrows the Phoenix permission a trader signs. The web app reads the authority from chain and shows it. To read it yourself:

  ```sh
  solana program show FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro -u https://api.mainnet-beta.solana.com
  ```

- The program on mainnet is the default build of commit `ba378ea` (`deployments/mainnet.json`; how to check it: `docs/VERIFY.md`).

## Scope

| Part | Where | Deployed as |
|---|---|---|
| The program | `programs/breaker` (default build only) | `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro` on Solana mainnet |
| The keeper | `packages/keeper`, `Dockerfile`, `fly.toml` | One keeper on Fly.io |
| The web app | `app` | https://breakerperps.com |
| Shared code | `packages/core` | Used by the web app and the keeper |

The program's checks, accounts and error codes are in `docs/PROGRAM.md`.

Not in scope: Phoenix, Hawkeye and rise-public themselves (report those to their maintainers), wallets, and the RPC and hosting providers. The test-only code (features `gate-probe` and `upstream-example`) is not deployed; a finding there matters only if it reaches the default build.

## Bounty

There is no bug bounty.

Independent project. Not affiliated with Phoenix.
