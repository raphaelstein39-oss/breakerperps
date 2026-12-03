// The two transactions the app asks a wallet to sign and send. Each is built
// from packages/core's instruction encoders (checked byte for byte against
// the program tests in packages/core/test/vectors.json) and compiled unsigned
// by tx.ts. Reviewed before the owner signs anything (review/ copy).

import { buildArmInstructions, buildRevokeInstructions, type ArmParams } from "../../packages/core/src/instructions";
import { wireTransaction } from "./tx";

export interface Lifetime {
  blockhash: string;
  lastValidBlockHeight: bigint;
}

/**
 * Create permission (if missing), set it to one order until expiry, arm.
 * `perpAssetMap` defaults to mainnet's; tests pass the fixture's.
 */
export async function buildArmTransaction(input: {
  authority: string;
  params: ArmParams;
  createPermission: boolean;
  blockhash: Lifetime;
  perpAssetMap?: string;
}): Promise<Uint8Array> {
  const ixs = await buildArmInstructions({
    wallet: input.authority,
    params: input.params,
    createPermission: input.createPermission,
    perpAssetMap: input.perpAssetMap,
  });
  return wireTransaction(input.authority, ixs, input.blockhash);
}

/** Disarm (closes the rule), then set the permission to nothing. */
export async function buildRevokeTransaction(input: { authority: string; nonce: bigint; blockhash: Lifetime }): Promise<Uint8Array> {
  const ixs = await buildRevokeInstructions({ wallet: input.authority, nonce: input.nonce });
  return wireTransaction(input.authority, ixs, input.blockhash);
}
