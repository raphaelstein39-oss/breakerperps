// Reads from Solana mainnet over VITE_RPC_URL: Hawkeye margin (through the
// Phoenix SDK, loaded on demand), market risk from the perp asset map,
// Breaker's deployment, the rule and permission accounts, and Breaker's
// confirmed transactions. All reads except viewMargin go through rpc.ts
// (429 retry). viewMargin runs inside the SDK, which takes no custom
// transport; it is retried when its error mentions 429.

import { getBase58Encoder } from "@solana/kit";
import { decodePermission, decodeRule, type PermissionAccount, type RuleAccount } from "../../packages/core/src/accounts";
import { delegateAddress, permissionAddress, ruleAddress, traderAccountAddress } from "../../packages/core/src/instructions";
import { BPF_UPGRADEABLE_LOADER, decodeProgramAccount, decodeProgramDataHeader } from "../../packages/core/src/loader";
import { PHOENIX_PERP_ASSET_MAP } from "../../packages/core/src/phoenix";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { discriminator } from "../../packages/core/src/discriminator";
import { parseBreakerLogs, programFrameLogs, type BreakerLog } from "../../packages/core/src/receipt";
import { withRetry } from "../../packages/core/src/retry";
import { defaultTransport, getAccount, getSignatures, getTransaction, RequestError, type TransactionInfo, type Transport } from "./rpc";
import { isSignature } from "./intro";

type Sdk = typeof import("@ellipsis-labs/rise");
let sdk: Promise<Sdk> | null = null;
const loadSdk = () => (sdk ??= import("@ellipsis-labs/rise"));

/** Effective collateral and maintenance margin in USD, simulated by Hawkeye (subaccount 0). */
export async function hawkeyeMargin(rpcUrl: string, authority: string): Promise<{ ec: number; mm: number; riskTier: string }> {
  const { createPhoenixClient } = await loadSdk();
  const c = createPhoenixClient({ rpcUrl, ws: false });
  const sim = await withRetry(() => c.rpc.hawkeye.viewMargin({ authority: authority as never }), {
    retryable: (e) => /\b429\b|too many requests/i.test(String((e as Error)?.message ?? e)),
  });
  const decoded = sim.returnData?.decoded;
  if (sim.err || !decoded) throw new RequestError("The Hawkeye margin simulation failed for this account.");
  return {
    ec: Number(decoded.effectiveCollateralQuoteLots) / 1e6,
    mm: Number(decoded.maintenanceMarginQuoteLots) / 1e6,
    riskTier: decoded.riskTier?.label ?? "",
  };
}

export interface MarketRisk {
  assetId: number;
  maxLeverage: bigint;
  maintenanceFactorBps: number;
}

interface PerpAssetEntries {
  metadata: {
    entries: {
      key: unknown;
      value: { staticMarketParams: { assetId: number }; riskParams: { leverageTiers: { maxLeverage: bigint }[]; riskFactors: number[] } };
    }[];
  };
}

/** Leverage tier 0 and risk factor 0 per symbol (SPEC.md section 9), from a decoded perp asset map. */
export function risksFromPerpAssetMap(map: PerpAssetEntries): Map<string, MarketRisk> {
  const out = new Map<string, MarketRisk>();
  for (const e of map.metadata.entries) {
    const tier0 = e.value.riskParams.leverageTiers[0];
    const factor = e.value.riskParams.riskFactors[0];
    if (!tier0 || factor === undefined) continue;
    out.set(String(e.key), { assetId: Number(e.value.staticMarketParams.assetId), maxLeverage: BigInt(tier0.maxLeverage), maintenanceFactorBps: factor });
  }
  return out;
}

/** Reads the perp asset map account and decodes it with the Phoenix SDK's decoder. */
export async function marketRisks(rpcUrl: string, t: Transport = defaultTransport): Promise<Map<string, MarketRisk>> {
  const acc = await getAccount(rpcUrl, PHOENIX_PERP_ASSET_MAP, t);
  if (!acc) throw new RequestError("Phoenix's perp asset map is missing on chain.");
  const { decodePerpAssetMap } = await loadSdk();
  return risksFromPerpAssetMap(decodePerpAssetMap(acc.data) as unknown as PerpAssetEntries);
}

export interface Deployment {
  deployed: boolean;
  upgradeAuthority: string | null;
}

export async function deployment(rpcUrl: string, t: Transport = defaultTransport): Promise<Deployment> {
  const program = await getAccount(rpcUrl, BREAKER_PROGRAM_ID, t);
  if (!program) return { deployed: false, upgradeAuthority: null };
  if (program.owner !== BPF_UPGRADEABLE_LOADER) return { deployed: program.executable, upgradeAuthority: null };
  const programData = await getAccount(rpcUrl, decodeProgramAccount(program.data), t);
  if (!programData) throw new RequestError("Breaker's programdata account is missing.");
  return { deployed: true, upgradeAuthority: decodeProgramDataHeader(programData.data).upgradeAuthority };
}

export interface RuleOnChain {
  traderAccount: string;
  ruleAddress: string;
  rule: RuleAccount | null;
}

export async function ruleOnChain(rpcUrl: string, authority: string, t: Transport = defaultTransport): Promise<RuleOnChain> {
  const traderAccount = await traderAccountAddress(authority);
  const address = await ruleAddress(traderAccount);
  const acc = await getAccount(rpcUrl, address, t);
  return { traderAccount, ruleAddress: address, rule: acc ? decodeRule(acc.data) : null };
}

export async function permissionFor(
  rpcUrl: string,
  authority: string,
  traderAccount: string,
  nonce: bigint,
  t: Transport = defaultTransport,
): Promise<PermissionAccount | null> {
  const delegate = await delegateAddress(traderAccount, nonce);
  const acc = await getAccount(rpcUrl, await permissionAddress(authority, delegate), t);
  return acc ? decodePermission(acc.data) : null;
}

export async function permissionExists(rpcUrl: string, authority: string, traderAccount: string, nonce: bigint, t: Transport = defaultTransport): Promise<boolean> {
  return (await permissionFor(rpcUrl, authority, traderAccount, nonce, t)) !== null;
}

export type BreakerInstruction = "arm" | "trip" | "disarm";

export interface ActivityEvent {
  signature: string;
  blockTime: number | null;
  failed: boolean;
  /** Which Breaker instruction named this rule, from its discriminator. */
  instruction: BreakerInstruction;
  /** Read only from inside that instruction's Breaker invocation. */
  log: BreakerLog;
  /** arm: the nonce in its instruction data. */
  nonce: bigint | null;
  /** trip: the delegate account in its account list. */
  delegate: string | null;
}

/** Where each instruction takes the rule account (programs/breaker/src/{arm,trip,disarm}.rs). */
const RULE_POSITION: Record<BreakerInstruction, number> = { arm: 1, trip: 0, disarm: 1 };
/** trip's delegate account (packages/core/src/trip.ts). */
const TRIP_DELEGATE_POSITION = 5;

/** getTransaction with "json" encoding also carries the message. */
interface TransactionWithMessage extends TransactionInfo {
  transaction?: { message: { accountKeys: string[]; instructions: { programIdIndex: number; accounts: number[]; data: string }[] } };
  meta: (TransactionInfo["meta"] & { loadedAddresses?: { writable: string[]; readonly: string[] } }) | null;
}

let discriminators: Promise<[BreakerInstruction, Uint8Array][]> | null = null;
const breakerDiscriminators = () =>
  (discriminators ??= Promise.all((["arm", "trip", "disarm"] as const).map(async (k) => [k, await discriminator(`global:${k}`)] as [BreakerInstruction, Uint8Array])));

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length >= b.length && b.every((x, i) => a[i] === x);

/** The first top-level instruction that calls Breaker with `rule` in the rule position. */
async function breakerInstruction(tx: TransactionWithMessage, rule: string) {
  const message = tx.transaction?.message;
  if (!message) return null;
  const keys = [...message.accountKeys, ...(tx.meta?.loadedAddresses?.writable ?? []), ...(tx.meta?.loadedAddresses?.readonly ?? [])];
  const kinds = await breakerDiscriminators();
  for (const [index, ix] of message.instructions.entries()) {
    if (keys[ix.programIdIndex] !== BREAKER_PROGRAM_ID) continue;
    const data = new Uint8Array(getBase58Encoder().encode(ix.data));
    const kind = kinds.find(([, d]) => sameBytes(data, d))?.[0];
    if (!kind) continue;
    const account = (n: number) => (ix.accounts[n] === undefined ? undefined : keys[ix.accounts[n]!]);
    if (account(RULE_POSITION[kind]) !== rule) continue;
    const nonce = kind === "arm" && data.length >= 16 ? new DataView(data.buffer, data.byteOffset).getBigUint64(8, true) : null;
    const delegate = kind === "trip" ? (account(TRIP_DELEGATE_POSITION) ?? null) : null;
    return { index, kind, nonce, delegate };
  }
  return null;
}

function parsed(logs: string[]): BreakerLog {
  try {
    return parseBreakerLogs(logs);
  } catch {
    return { kind: "other" };
  }
}

/**
 * Transactions in which an instruction calls Breaker with this rule account
 * in the rule position, newest first, confirmed only (SPEC.md section 8.3).
 * Text logged by any other program, or by another instruction, is never read.
 */
export async function activity(rpcUrl: string, rule: string, limit = 12, t: Transport = defaultTransport): Promise<ActivityEvent[]> {
  // C1 (review REVIEW-GESAMT): an entry whose signature is not a Solana signature is dropped; the signature goes into
  // links on the activity page.
  const sigs = (await getSignatures(rpcUrl, rule, limit, t)).filter(
    (s) => (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized") && isSignature(s.signature),
  );
  const out: ActivityEvent[] = [];
  for (const s of sigs) {
    const tx = (await getTransaction(rpcUrl, s.signature, t)) as TransactionWithMessage | null;
    if (!tx?.meta) continue;
    const ix = await breakerInstruction(tx, rule);
    if (!ix) continue;
    const log = parsed(programFrameLogs(tx.meta.logMessages ?? [], BREAKER_PROGRAM_ID, ix.index));
    out.push({ signature: s.signature, blockTime: tx.blockTime, failed: tx.meta.err !== null, instruction: ix.kind, log, nonce: ix.nonce, delegate: ix.delegate });
  }
  return out;
}

export type BoundEvent = ActivityEvent & { arming: bigint | null };

/**
 * Binds each entry to one arming: an arm by its nonce, a trip by matching its
 * delegate to the delegates of the nonces armed among these entries (and of
 * `extraNonces`, e.g. the rule on chain). null when the arming is unknown.
 */
export async function bindArmings(events: ActivityEvent[], traderAccount: string, extraNonces: bigint[] = []): Promise<BoundEvent[]> {
  const nonces = new Set<bigint>(extraNonces);
  for (const e of events) if (e.instruction === "arm" && e.nonce !== null) nonces.add(e.nonce);
  const byDelegate = new Map<string, bigint>();
  for (const n of nonces) byDelegate.set(await delegateAddress(traderAccount, n), n);
  return events.map((e) => ({
    ...e,
    arming: e.instruction === "arm" ? e.nonce : e.instruction === "trip" && e.delegate ? (byDelegate.get(e.delegate) ?? null) : null,
  }));
}
