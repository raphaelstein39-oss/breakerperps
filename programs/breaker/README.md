# programs/breaker

Breaker's on-chain program. At this stage it is a renamed, otherwise unchanged copy of `programs/close-position-and-withdraw` from [rise-public](https://github.com/Ellipsis-Labs/rise-public) at commit `930d600` (MIT, see `LICENSE-rise-public`).

Changes against the upstream example, nothing else:

- Package name `breaker` (so the artifact is `target/deploy/breaker.so`).
- Path dependencies point to `../../vendor/rise-public/rust/...`.
- The test imports `breaker::` and looks for `breaker.so`; the override variable is `BREAKER_SO`.
- `Cargo.lock`: only the renamed package entry, versions unchanged.
- The upstream `cli/` is not copied.

The declared program ID is still the example's (`6oy4nTsJWjAyMX86fxbWVK7UfpWPzzG6AdLouhLNkoen`). Breaker gets its own ID before any deploy; the owner holds that key.

Check the upstream diff with:

```sh
diff -r vendor/rise-public/programs/close-position-and-withdraw programs/breaker -x target -x cli -x README.md -x LICENSE-rise-public
```

Build and test: see `docs/SETUP.md`.
