// The `trip` instruction (SPEC.md sections 5 and 7), as the keeper sends it.
// Account order and flags follow `trip_ix` in programs/breaker/tests/support,
// which every LiteSVM trip test sends; test/trip.test.ts compares the bytes.
//
// Note: programs/breaker/src/trip.rs lists global_config without "writable"
// in its header comment, but the tested helper passes it writable. This
// follows the helper (REPORT-A).

import { getProgramDerivedAddress, type Address } from "@solana/kit";
import { discriminator } from "./discriminator";
import type { AccountSpec, IxSpec } from "./instructions";
import { HAWKEYE_PROGRAM_ID, PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_LOG_AUTHORITY, PHOENIX_PROGRAM_ID } from "./phoenix";
import { BREAKER_PROGRAM_ID } from "./program-id";

export interface TripAccounts {
  rule: string;
  delegate: string;
  permission: string;
  traderAccount: string;
  perpAssetMap: string;
  orderbook: string;
  spline: string;
  /** Global trader index: header first, then arenas 1..num_arenas-1. */
  gti: string[];
  /** Active trader buffer: header first, then arenas 1..num_arenas-1. */
  atb: string[];
}

const ro = (pubkey: string): AccountSpec => ({ pubkey, isSigner: false, isWritable: false });
const rw = (pubkey: string): AccountSpec => ({ pubkey, isSigner: false, isWritable: true });

export async function buildTripInstruction(a: TripAccounts): Promise<IxSpec> {
  return {
    programId: BREAKER_PROGRAM_ID,
    accounts: [
      rw(a.rule),
      ro(PHOENIX_PROGRAM_ID),
      ro(HAWKEYE_PROGRAM_ID),
      ro(PHOENIX_LOG_AUTHORITY),
      rw(PHOENIX_GLOBAL_CONFIGURATION),
      ro(a.delegate),
      rw(a.permission),
      rw(a.traderAccount),
      rw(a.perpAssetMap),
      rw(a.orderbook),
      rw(a.spline),
      ...a.gti.map(rw),
      ...a.atb.map(rw),
    ],
    data: await discriminator("global:trip"),
  };
}

export type ArenaSeed = "global_trader_index" | "active_trader_buffer";

/**
 * Phoenix's arena PDA `[seed, index as u16 LE]` (rise-public
 * rust/accounts/src/pda.rs lines 7 to 14; trip.rs `arena_seeds`). The
 * TypeScript SDK 0.11.1 derives these with a one-byte index instead, which
 * gives different addresses for every index >= 1; do not use it here.
 */
export async function arenaAddress(seed: ArenaSeed, index: number): Promise<string> {
  if (!Number.isInteger(index) || index < 1 || index > 0xffff) throw new Error("arena index");
  const [pda] = await getProgramDerivedAddress({
    programAddress: PHOENIX_PROGRAM_ID as Address,
    seeds: [seed, new Uint8Array([index & 0xff, index >> 8])],
  });
  return pda;
}

/** `num_arenas` from a multi-arena header account: u16 LE after the 48-byte header and the superblock's `size` (rise-public rust/accounts/src/multi_arena.rs). */
export function numArenas(headerData: Uint8Array): number {
  if (headerData.length < 56) throw new Error("arena header too short");
  const n = new DataView(headerData.buffer, headerData.byteOffset, headerData.byteLength).getUint16(52, true);
  if (n < 1) throw new Error("arena header has no arenas");
  return n;
}

/** The account group `trip` expects: the header, then arenas 1..num_arenas-1. */
export async function arenaGroup(seed: ArenaSeed, header: string, headerData: Uint8Array): Promise<string[]> {
  const n = numArenas(headerData);
  const out = [header];
  for (let i = 1; i < n; i++) out.push(await arenaAddress(seed, i));
  return out;
}

export const MIN_TRIP_CU = 300_000;
export const MAX_TRIP_CU = 1_400_000;

/** SPEC.md section 7: simulated use plus 20%, at least 300,000, at most 1,400,000. */
export function computeUnitLimit(simulatedUnits: number): number {
  if (!Number.isSafeInteger(simulatedUnits) || simulatedUnits < 0) throw new Error("simulated compute units");
  const withMargin = Math.floor((simulatedUnits * 12 + 9) / 10);
  return Math.min(MAX_TRIP_CU, Math.max(MIN_TRIP_CU, withMargin));
}
