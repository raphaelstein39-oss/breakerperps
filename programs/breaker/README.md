# programs/breaker

Breaker's on-chain program: `arm`, `disarm` and `trip` (SPEC.md sections 4 to 6 and 9). Program address `FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro` (SPEC.md 11d); the keypair is held by the owner outside the repo. Web app and keeper take the address from `packages/core/src/program-id.ts`, which a test keeps equal to `declare_id!`.

The crate started as a renamed copy of `programs/close-position-and-withdraw` from [rise-public](https://github.com/Ellipsis-Labs/rise-public) at commit `930d600` (MIT, see `LICENSE-rise-public`). What is left of the example (`close_position.rs`, `common.rs`, `state_views.rs`, `withdraw_all.rs` and its test) compiles only with the `upstream-example` feature; the gate probe (`trip_probe.rs`) only with `gate-probe`; `cpi.rs` only with one of them. `test-only` enables both. The default build, the only one that may be deployed, contains none of this (`tests/probe_absent.rs`).

| File | Content |
|---|---|
| `src/rule.rs` | Rule account layout, seeds, allowlist |
| `src/checks.rs` | Trader ownership, Phoenix global accounts, slippage cap |
| `src/arm.rs`, `src/disarm.rs`, `src/trip.rs` | The instructions |
| `src/errors.rs` | Error codes 7000 and up |
| `tests/program.rs` | arm, disarm, trip against the mainnet Phoenix programs in LiteSVM |
| `tests/slippage_cap.rs`, `tests/arena_pda.rs`, `tests/program_id.rs` | Pure tests |
| `examples/mainnet_facts.rs` | Read-only mainnet reader for `docs/MAINNET-FACTS.md` |

Build and test: see `docs/SETUP.md`.
