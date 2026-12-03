import { expect, test } from "bun:test";
import {
  decompileTransactionMessage,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  isSignerRole,
  isWritableRole,
} from "@solana/kit";
import vectors from "../../packages/core/test/vectors.json";
import { PHOENIX_PERP_ASSET_MAP } from "../../packages/core/src/phoenix";
import { buildArmTransaction, buildRevokeTransaction } from "../src/actions";
import { buildPermissionRevokeTransaction } from "../src/revoke";

// vectors.json is written by programs/breaker/tests/ts_vectors.rs from the
// helpers the LiteSVM program tests send. These tests decode the unsigned
// transaction the wallet receives and compare it with those instructions.

type VIx = { programId: string; accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string };
const blockhash = { blockhash: "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM", lastValidBlockHeight: 1000n };
const hex = (b: ArrayLike<number>) => Buffer.from(Array.from(b)).toString("hex");

function check(bytes: Uint8Array, wallet: string, expected: VIx[]) {
  const tx = getTransactionDecoder().decode(bytes);
  // One signature slot (the wallet), still empty: the wallet signs.
  expect(Object.keys(tx.signatures)).toEqual([wallet]);
  expect(tx.signatures[wallet as keyof typeof tx.signatures]).toBeNull();
  const compiled = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  expect(compiled.staticAccounts[0]).toBe(wallet as never);
  expect(compiled.lifetimeToken).toBe(blockhash.blockhash);
  const message = decompileTransactionMessage(compiled);
  expect(message.instructions.length).toBe(expected.length);
  // A transaction stores one role per account. It must be the union of the
  // flags the program tests give that account in any instruction (and the
  // fee payer is a writable signer).
  const union = new Map<string, { signer: boolean; writable: boolean }>([[wallet, { signer: true, writable: true }]]);
  for (const ix of expected)
    for (const a of ix.accounts) {
      const u = union.get(a.pubkey) ?? { signer: false, writable: false };
      union.set(a.pubkey, { signer: u.signer || a.isSigner, writable: u.writable || a.isWritable });
    }
  message.instructions.forEach((ix, i) => {
    const want = expected[i]!;
    expect(String(ix.programAddress)).toBe(want.programId);
    expect(hex(ix.data!)).toBe(want.data);
    expect(ix.accounts!.map((a) => String(a.address))).toEqual(want.accounts.map((a) => a.pubkey));
    for (const a of ix.accounts!) {
      const u = union.get(String(a.address))!;
      expect([String(a.address), isSignerRole(a.role), isWritableRole(a.role)]).toEqual([String(a.address), u.signer, u.writable]);
    }
  });
}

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

  // The program tests run against the fixture, whose perp asset map has
  // another address than mainnet's; the encoder takes it as a parameter.
  const fixture = { perpAssetMap: vectors.perpAssetMap };

  test(`${c.name}: arm transaction = create permission, set permission, arm, as in the program tests`, async () => {
    const bytes = await buildArmTransaction({ authority: c.wallet, params, createPermission: true, blockhash, ...fixture });
    check(bytes, c.wallet, c.armInstructions as VIx[]);
  });

  test(`${c.name}: an existing permission is not created again`, async () => {
    const bytes = await buildArmTransaction({ authority: c.wallet, params, createPermission: false, blockhash, ...fixture });
    check(bytes, c.wallet, (c.armInstructions as VIx[]).slice(1));
  });

  test(`${c.name}: by default arm reads mainnet's perp asset map, everything else unchanged`, async () => {
    const mainnet = (c.armInstructions as VIx[]).map((ix) => ({
      ...ix,
      accounts: ix.accounts.map((a) => (a.pubkey === vectors.perpAssetMap ? { ...a, pubkey: PHOENIX_PERP_ASSET_MAP } : a)),
    }));
    expect(JSON.stringify(mainnet)).not.toBe(JSON.stringify(c.armInstructions));
    check(await buildArmTransaction({ authority: c.wallet, params, createPermission: true, blockhash }), c.wallet, mainnet);
  });

  test(`${c.name}: revoke transaction = disarm, then permission set to nothing`, async () => {
    const bytes = await buildRevokeTransaction({ authority: c.wallet, nonce: params.nonce, blockhash });
    check(bytes, c.wallet, c.revokeInstructions as VIx[]);
  });

  test(`${c.name}: revoke on its own (no rule left) = only the permission set to nothing, as in the program tests`, async () => {
    const bytes = await buildPermissionRevokeTransaction({ authority: c.wallet, nonce: params.nonce, blockhash });
    const setPermission = (c.revokeInstructions as VIx[])[1]!;
    expect(setPermission.programId).toBe(vectors.phoenixProgramId);
    check(bytes, c.wallet, [setPermission]);
  });
}
