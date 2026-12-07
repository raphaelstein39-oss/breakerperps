# Breaker

Breaker is an account-level emergency brake for cross-margin perp accounts on Phoenix, the perpetuals exchange on Solana. A price stop watches one position, but Phoenix liquidates a cross-margin account as a whole: on a day when several positions fall moderately, no stop fires and the account can still become liquidatable. With Breaker the trader signs one rule for the whole account: when collateral falls below a chosen multiple of maintenance margin, reduce one chosen position once, by at most a signed quantity, at a bounded price.

By design, the rule is enforced by an on-chain program. Anyone will be able to call the trigger, but it acts only when the condition holds on chain, it can only reduce (never open, increase or withdraw), and the whole transaction fails unless the position actually shrank and the account's margin buffer improved. See `SPEC.md` for the full v1 specification. Status (2 December 2026): gate test passed (`docs/gate/GATE-RESULT.md`), and `programs/breaker` now has Breaker's three instructions `arm`, `disarm` and `trip`, tested against the mainnet Phoenix programs in LiteSVM (`programs/breaker/tests/program.rs`). The default build contains only these; the gate probe and the instructions inherited from the rise-public example compile only with the `test-only` feature (`docs/SETUP.md`). Program address `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro`; nothing is deployed. First security review: `docs/notes/REVIEW-programm.md`; mainnet facts read from chain: `docs/MAINNET-FACTS.md`.

## Built on rise-public

The program is a fork of the `close-position-and-withdraw` example from [Ellipsis-Labs/rise-public](https://github.com/Ellipsis-Labs/rise-public) (MIT), pinned at commit `930d600` and included unchanged as a git submodule under `vendor/rise-public`. Clone with:

```sh
git clone --recurse-submodules https://github.com/raphaelstein39-oss/Breaker.git
```

Build and test instructions: `docs/SETUP.md`. Breaker is MIT licensed (`LICENSE`); the rise-public notice stays with the derived code.
