// Transactions the normal way (SPEC.md section 7): a compute budget
// instruction first, then the instructions, v0 message, real signature when
// sending. Simulation uses the same message, unsigned.

import {
  AccountRole,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Blockhash,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import type { IxSpec } from "../../core/src/instructions";

export const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";

/** ComputeBudgetInstruction::SetComputeUnitLimit: tag 2, u32 LE. */
export function computeUnitLimitIx(units: number): IxSpec {
  const data = new Uint8Array(5);
  data[0] = 2;
  new DataView(data.buffer).setUint32(1, units, true);
  return { programId: COMPUTE_BUDGET_PROGRAM, accounts: [], data };
}

/** ComputeBudgetInstruction::SetComputeUnitPrice: tag 3, u64 LE micro-lamports per compute unit. */
export function computeUnitPriceIx(microLamports: number): IxSpec {
  const data = new Uint8Array(9);
  data[0] = 3;
  new DataView(data.buffer).setBigUint64(1, BigInt(microLamports), true);
  return { programId: COMPUTE_BUDGET_PROGRAM, accounts: [], data };
}

function toKit(spec: IxSpec): Instruction {
  return {
    programAddress: spec.programId as Address,
    accounts: spec.accounts.map((a) => ({
      address: a.pubkey as Address,
      role: a.isSigner ? (a.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER) : a.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY,
    })),
    data: spec.data,
  };
}

export interface Lifetime {
  blockhash: string;
  lastValidBlockHeight: bigint;
}

const lifetimeOf = (l: Lifetime) => ({ blockhash: l.blockhash as Blockhash, lastValidBlockHeight: l.lastValidBlockHeight });

/** Unsigned, for simulateTransaction with sigVerify off and the blockhash replaced. */
export function unsignedBase64(feePayer: string, units: number, ixs: IxSpec[], lifetime: Lifetime): string {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(feePayer as Address, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetimeOf(lifetime), m),
    (m) => appendTransactionMessageInstructions([computeUnitLimitIx(units), ...ixs].map(toKit), m),
  );
  return getBase64EncodedWireTransaction(compileTransaction(message));
}

/** Signed by the keeper, which pays the fee; with a compute unit price after the limit. */
export async function signedBase64(signer: KeyPairSigner, units: number, microLamports: number, ixs: IxSpec[], lifetime: Lifetime): Promise<string> {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetimeOf(lifetime), m),
    (m) => appendTransactionMessageInstructions([computeUnitLimitIx(units), computeUnitPriceIx(microLamports), ...ixs].map(toKit), m),
  );
  return getBase64EncodedWireTransaction(await signTransactionMessageWithSigners(message));
}

/** A placeholder lifetime for simulation; the RPC replaces it (replaceRecentBlockhash). */
export const SIMULATION_LIFETIME: Lifetime = { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 0n };
