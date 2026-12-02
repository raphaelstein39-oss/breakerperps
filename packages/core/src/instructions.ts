// Instruction builders for arm, and for disarm plus revoke. Byte-for-byte equal
// to the helpers the LiteSVM tests send (test/vectors.json, written by
// programs/breaker/tests/ts_vectors.rs). The wallet signs; nothing here does.

import { getAddressEncoder, getProgramDerivedAddress, type Address } from "@solana/kit";
import { BREAKER_PROGRAM_ID } from "./program-id";
import { discriminator } from "./discriminator";
import {
  PHOENIX_GLOBAL_CONFIGURATION,
  PHOENIX_LOG_AUTHORITY,
  PHOENIX_PERP_ASSET_MAP,
  PHOENIX_PROGRAM_ID,
  POSITION_AUTHORITY_PERMISSION,
  SYSTEM_PROGRAM_ID,
} from "./phoenix";

export interface AccountSpec {
  pubkey: string;
  isSigner: boolean;
  isWritable: boolean;
}

export interface IxSpec {
  programId: string;
  accounts: AccountSpec[];
  data: Uint8Array;
}

export interface ArmParams {
  nonce: bigint;
  assetId: number;
  side: "long" | "short";
  thresholdBps: number;
  maxBaseLots: bigint;
  minBaseLots: bigint;
  maxSlippageBps: number;
  expiresAt: bigint;
}

const addressBytes = (a: string) => getAddressEncoder().encode(a as Address);

// String seeds are UTF-8 encoded by @solana/kit.
type Seeds = Parameters<typeof getProgramDerivedAddress>[0]["seeds"];

async function pda(programId: string, seeds: Seeds): Promise<string> {
  const [address] = await getProgramDerivedAddress({ programAddress: programId as Address, seeds });
  return address;
}

export function traderAccountAddress(authority: string, pdaIndex = 0, subaccountIndex = 0): Promise<string> {
  return pda(PHOENIX_PROGRAM_ID, ["trader", addressBytes(authority), new Uint8Array([pdaIndex, subaccountIndex])]);
}

export function ruleAddress(traderAccount: string): Promise<string> {
  return pda(BREAKER_PROGRAM_ID, ["rule", addressBytes(traderAccount)]);
}

export function delegateAddress(traderAccount: string, nonce: bigint): Promise<string> {
  return pda(BREAKER_PROGRAM_ID, ["delegate", addressBytes(traderAccount), u64(nonce)]);
}

export function permissionAddress(authority: string, user: string): Promise<string> {
  return pda(PHOENIX_PROGRAM_ID, ["permission", addressBytes(authority), addressBytes(user)]);
}

// Little-endian writers that refuse values outside the program's types.
function int(value: bigint, bytes: number, signed: boolean): Uint8Array {
  const bits = BigInt(bytes * 8);
  const min = signed ? -(1n << (bits - 1n)) : 0n;
  const max = signed ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n;
  if (value < min || value > max) throw new RangeError(`${value} does not fit in ${signed ? "i" : "u"}${bits}`);
  const out = new Uint8Array(bytes);
  let v = BigInt.asUintN(Number(bits), value);
  for (let i = 0; i < bytes; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}
function checkedInt(v: number): bigint {
  if (!Number.isSafeInteger(v)) throw new RangeError(`${v} is not an integer`);
  return BigInt(v);
}
const u8 = (v: number) => int(checkedInt(v), 1, false);
const u16 = (v: number) => int(checkedInt(v), 2, false);
const u32 = (v: number) => int(checkedInt(v), 4, false);
const u64 = (v: bigint) => int(v, 8, false);
const i64 = (v: bigint) => int(v, 8, true);
const optionI64 = (v: bigint | null) => (v === null ? new Uint8Array([0]) : concat([new Uint8Array([1]), i64(v)]));

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const ro = (pubkey: string, isSigner = false): AccountSpec => ({ pubkey, isSigner, isWritable: false });
const rw = (pubkey: string, isSigner = false): AccountSpec => ({ pubkey, isSigner, isWritable: true });

async function createPermissionIx(payer: string, authority: string, user: string): Promise<IxSpec> {
  return {
    programId: PHOENIX_PROGRAM_ID,
    accounts: [
      ro(PHOENIX_PROGRAM_ID),
      ro(PHOENIX_LOG_AUTHORITY),
      rw(payer, true),
      rw(await permissionAddress(authority, user)),
      ro(authority),
      ro(user),
      ro(SYSTEM_PROGRAM_ID),
    ],
    data: await discriminator("global:create_permission"),
  };
}

async function setPermissionIx(
  authority: string,
  user: string,
  permission: bigint,
  expiresAt: bigint | null,
  allowedSignerActions: bigint | null,
): Promise<IxSpec> {
  return {
    programId: PHOENIX_PROGRAM_ID,
    accounts: [
      ro(PHOENIX_PROGRAM_ID),
      ro(PHOENIX_LOG_AUTHORITY),
      rw(await permissionAddress(authority, user)),
      ro(authority, true),
      ro(user),
    ],
    data: concat([
      await discriminator("global:set_permission"),
      u64(permission),
      optionI64(expiresAt),
      optionI64(allowedSignerActions),
    ]),
  };
}

/**
 * CreatePermission (only when the permission account does not exist yet),
 * SetPermission for one order until the rule expires, then arm. SPEC.md
 * sections 5 and 6.
 */
export async function buildArmInstructions(input: {
  wallet: string;
  params: ArmParams;
  createPermission: boolean;
  perpAssetMap?: string;
}): Promise<IxSpec[]> {
  const { wallet, params } = input;
  const armData = concat([
    await discriminator("global:arm"),
    u64(params.nonce),
    u32(params.assetId),
    u8(params.side === "long" ? 0 : 1),
    u32(params.thresholdBps),
    u64(params.maxBaseLots),
    u64(params.minBaseLots),
    u16(params.maxSlippageBps),
    i64(params.expiresAt),
  ]);
  const trader = await traderAccountAddress(wallet);
  const delegate = await delegateAddress(trader, params.nonce);
  const permission = await permissionAddress(wallet, delegate);
  const arm: IxSpec = {
    programId: BREAKER_PROGRAM_ID,
    accounts: [
      rw(wallet, true),
      rw(await ruleAddress(trader)),
      ro(trader),
      ro(permission),
      ro(PHOENIX_GLOBAL_CONFIGURATION),
      ro(input.perpAssetMap ?? PHOENIX_PERP_ASSET_MAP),
      ro(SYSTEM_PROGRAM_ID),
    ],
    data: armData,
  };
  const ixs: IxSpec[] = [];
  if (input.createPermission) ixs.push(await createPermissionIx(wallet, wallet, delegate));
  ixs.push(await setPermissionIx(wallet, delegate, POSITION_AUTHORITY_PERMISSION, params.expiresAt, 1n));
  ixs.push(arm);
  return ixs;
}

/** Disarm (rent back to the wallet) and clear the delegate's permission, in one transaction. */
export async function buildRevokeInstructions(input: { wallet: string; nonce: bigint }): Promise<IxSpec[]> {
  const { wallet } = input;
  const trader = await traderAccountAddress(wallet);
  const delegate = await delegateAddress(trader, input.nonce);
  return [
    {
      programId: BREAKER_PROGRAM_ID,
      accounts: [ro(wallet, true), rw(await ruleAddress(trader)), ro(trader), rw(wallet)],
      data: await discriminator("global:disarm"),
    },
    await setPermissionIx(wallet, delegate, 0n, null, null),
  ];
}
