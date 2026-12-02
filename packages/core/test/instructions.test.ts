import { describe, expect, test } from "bun:test";
import vectors from "./vectors.json";
import {
  buildArmInstructions,
  buildRevokeInstructions,
  delegateAddress,
  permissionAddress,
  ruleAddress,
  traderAccountAddress,
  type IxSpec,
} from "../src/instructions";
import { BREAKER_PROGRAM_ID } from "../src/program-id";

// vectors.json is written by programs/breaker/tests/ts_vectors.rs from the
// helpers the LiteSVM tests send to the mainnet Phoenix programs.
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const asVector = (ix: IxSpec) => ({
  programId: ix.programId,
  accounts: ix.accounts.map((a) => ({ pubkey: a.pubkey, isSigner: a.isSigner, isWritable: a.isWritable })),
  data: hex(ix.data),
});

test("program id matches the vectors", () => {
  expect(vectors.programId).toBe(BREAKER_PROGRAM_ID);
});

for (const c of vectors.cases) {
  const params = {
    nonce: BigInt(c.params.nonce),
    assetId: c.params.assetId,
    side: c.params.side as "long" | "short",
    thresholdBps: c.params.thresholdBps,
    maxBaseLots: BigInt(c.params.maxBaseLots),
    minBaseLots: BigInt(c.params.minBaseLots),
    maxSlippageBps: c.params.maxSlippageBps,
    expiresAt: BigInt(c.params.expiresAt),
  };
  describe(c.name, () => {
    test("addresses", async () => {
      const trader = await traderAccountAddress(c.wallet);
      expect(trader).toBe(c.traderAccount);
      expect(await ruleAddress(trader)).toBe(c.rule);
      expect(await delegateAddress(trader, params.nonce)).toBe(c.delegate);
      expect(await permissionAddress(c.wallet, c.delegate)).toBe(c.permission);
    });
    test("arm transaction, byte for byte", async () => {
      const ixs = await buildArmInstructions({
        wallet: c.wallet,
        params,
        perpAssetMap: vectors.perpAssetMap,
        createPermission: true,
      });
      expect(ixs.map(asVector)).toEqual(c.armInstructions);
    });
    test("arm without CreatePermission when the account exists", async () => {
      const ixs = await buildArmInstructions({
        wallet: c.wallet,
        params,
        perpAssetMap: vectors.perpAssetMap,
        createPermission: false,
      });
      expect(ixs.map(asVector)).toEqual(c.armInstructions.slice(1));
    });
    test("disarm and revoke, byte for byte", async () => {
      const ixs = await buildRevokeInstructions({ wallet: c.wallet, nonce: params.nonce });
      expect(ixs.map(asVector)).toEqual(c.revokeInstructions);
    });
  });
}

test("parameters outside the program's types are refused", async () => {
  const base = {
    nonce: 1n, assetId: 1, side: "long" as const, thresholdBps: 22_000,
    maxBaseLots: 10n, minBaseLots: 5n, maxSlippageBps: 100, expiresAt: 2_000_000_000n,
  };
  const wallet = vectors.cases[0]!.wallet;
  const build = (p: Partial<typeof base>) =>
    buildArmInstructions({ wallet, params: { ...base, ...p }, perpAssetMap: vectors.perpAssetMap, createPermission: true });
  await expect(build({ maxSlippageBps: 65_536 })).rejects.toThrow();
  await expect(build({ thresholdBps: 2 ** 32 })).rejects.toThrow();
  await expect(build({ maxBaseLots: 2n ** 64n })).rejects.toThrow();
  await expect(build({ nonce: -1n })).rejects.toThrow();
});
