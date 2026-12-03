// Revoking a permission that an earlier arming left behind when no rule
// exists any more (SPEC.md section 5, disarm): SetPermission with bits 0 for
// that arming's delegate, and nothing else. There is no rule to disarm, so
// the disarm instruction of the normal revoke is left out. The instruction
// itself is the second one of buildRevokeInstructions, which is checked byte
// for byte against the program tests (app/test/actions.test.ts).

import { buildRevokeInstructions } from "../../packages/core/src/instructions";
import type { Lifetime } from "./actions";
import { wireTransaction } from "./tx";

export async function buildPermissionRevokeTransaction(input: { authority: string; nonce: bigint; blockhash: Lifetime }): Promise<Uint8Array> {
  const [, setPermission] = await buildRevokeInstructions({ wallet: input.authority, nonce: input.nonce });
  if (!setPermission) throw new Error("The revoke instructions are missing the permission instruction.");
  return wireTransaction(input.authority, [setPermission], input.blockhash);
}
