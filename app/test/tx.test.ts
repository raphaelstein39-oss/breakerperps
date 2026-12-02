import { expect, test } from "bun:test";
import { AccountRole } from "@solana/kit";
import { buildRevokeInstructions } from "../../packages/core/src/instructions";
import { toKitInstruction } from "../src/tx";

test("account flags map to kit roles, data and program unchanged", async () => {
  const wallet = "US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx";
  const [disarm, revoke] = await buildRevokeInstructions({ wallet, nonce: 7n });
  const ix = toKitInstruction(disarm!);
  expect(String(ix.programAddress)).toBe(disarm!.programId);
  expect(ix.data).toEqual(disarm!.data);
  // disarm: authority (signer, read-only), rule (writable), trader (read-only), rent recipient (writable)
  expect(ix.accounts!.map((a) => a.role)).toEqual([
    AccountRole.READONLY_SIGNER,
    AccountRole.WRITABLE,
    AccountRole.READONLY,
    AccountRole.WRITABLE,
  ]);
  // set_permission: permission writable, authority signer
  expect(toKitInstruction(revoke!).accounts!.map((a) => a.role)).toEqual([
    AccountRole.READONLY,
    AccountRole.READONLY,
    AccountRole.WRITABLE,
    AccountRole.READONLY_SIGNER,
    AccountRole.READONLY,
  ]);
});

test("a writable signer stays a writable signer", () => {
  const ix = toKitInstruction({
    programId: "11111111111111111111111111111111",
    accounts: [{ pubkey: "US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx", isSigner: true, isWritable: true }],
    data: new Uint8Array([1]),
  });
  expect(ix.accounts![0]!.role).toBe(AccountRole.WRITABLE_SIGNER);
});
