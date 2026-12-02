// Market IDs Breaker may reduce: SOL 0, BTC 1, ETH 2 on mainnet (SPEC.md
// section 2). Must equal ALLOWED_ASSET_IDS in programs/breaker/src/rule.rs
// (tested in packages/core/test/loader.test.ts).
export const ALLOWED_ASSET_IDS: readonly number[] = [0, 1, 2];
