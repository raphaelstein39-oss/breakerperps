// Turns the instruction specs from packages/core into a wire transaction the
// wallet signs and sends. The app never holds a key.

import {
  AccountRole,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Blockhash,
  type Instruction,
} from "@solana/kit";
import type { IxSpec } from "../../packages/core/src/instructions";

export function toKitInstruction(spec: IxSpec): Instruction {
  return {
    programAddress: spec.programId as Address,
    accounts: spec.accounts.map((a) => ({
      address: a.pubkey as Address,
      role: a.isSigner
        ? a.isWritable
          ? AccountRole.WRITABLE_SIGNER
          : AccountRole.READONLY_SIGNER
        : a.isWritable
          ? AccountRole.WRITABLE
          : AccountRole.READONLY,
    })),
    data: spec.data,
  };
}

/** Unsigned v0 transaction bytes, fee paid by the wallet. */
export function wireTransaction(
  feePayer: string,
  ixs: IxSpec[],
  lifetime: { blockhash: string; lastValidBlockHeight: bigint },
): Uint8Array {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(feePayer as Address, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: lifetime.blockhash as Blockhash, lastValidBlockHeight: lifetime.lastValidBlockHeight },
        m,
      ),
    (m) => appendTransactionMessageInstructions(ixs.map(toKitInstruction), m),
  );
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
}
