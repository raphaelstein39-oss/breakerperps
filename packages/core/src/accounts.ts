// Decoders for the two accounts the app reads: Breaker's rule
// (programs/breaker/src/rule.rs) and Phoenix's permission account
// (vendor/rise-public/rust/accounts/src/permission.rs).

import { getAddressDecoder } from "@solana/kit";

export const RULE_LEN = 152;
/** First 8 bytes of sha256("account:BreakerRule"); checked in test/accounts.test.ts. */
export const RULE_DISCRIMINATOR = new Uint8Array([0x62, 0xec, 0xd5, 0x6b, 0x7d, 0x27, 0x0e, 0xd3]);
export const RULE_STATUS = { armed: 1, tripped: 2 } as const;

export const PERMISSION_LEN = 168;
export const PERMISSION_DISCRIMINATOR = new Uint8Array([0xb4, 0xac, 0x6d, 0xd7, 0x81, 0xa5, 0x61, 0x26]);

export interface RuleAccount {
  traderAccount: string;
  authority: string;
  rentRecipient: string;
  nonce: bigint;
  assetId: number;
  side: "long" | "short";
  status: "armed" | "tripped";
  thresholdBps: number;
  maxSlippageBps: number;
  maxBaseLots: bigint;
  minBaseLots: bigint;
  expiresAt: bigint;
}

export interface PermissionAccount {
  authority: string;
  user: string;
  permission: bigint;
  expiresAt: bigint;
  actionsRemaining: bigint;
}

const address = (data: Uint8Array, at: number) => getAddressDecoder().decode(data.slice(at, at + 32));
const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);
const startsWith = (data: Uint8Array, prefix: Uint8Array) => prefix.every((b, i) => data[i] === b);

export function decodeRule(data: Uint8Array): RuleAccount {
  if (data.length !== RULE_LEN || !startsWith(data, RULE_DISCRIMINATOR)) throw new Error("not a Breaker rule account");
  const v = view(data);
  const side = data[116];
  const status = data[117];
  if (side !== 0 && side !== 1) throw new Error("rule side");
  if (status !== RULE_STATUS.armed && status !== RULE_STATUS.tripped) throw new Error("rule status");
  return {
    traderAccount: address(data, 8),
    authority: address(data, 40),
    rentRecipient: address(data, 72),
    nonce: v.getBigUint64(104, true),
    assetId: v.getUint32(112, true),
    side: side === 0 ? "long" : "short",
    status: status === RULE_STATUS.armed ? "armed" : "tripped",
    thresholdBps: v.getUint32(120, true),
    maxSlippageBps: v.getUint16(124, true),
    maxBaseLots: v.getBigUint64(128, true),
    minBaseLots: v.getBigUint64(136, true),
    expiresAt: v.getBigInt64(144, true),
  };
}

export function decodePermission(data: Uint8Array): PermissionAccount {
  if (data.length < PERMISSION_LEN || !startsWith(data, PERMISSION_DISCRIMINATOR)) throw new Error("not a Phoenix permission account");
  const v = view(data);
  return {
    authority: address(data, 8),
    user: address(data, 40),
    permission: v.getBigUint64(80, true),
    expiresAt: v.getBigInt64(88, true),
    actionsRemaining: v.getBigInt64(96, true),
  };
}
