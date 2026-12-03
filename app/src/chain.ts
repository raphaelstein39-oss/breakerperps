// Reads from Solana mainnet over VITE_RPC_URL: Hawkeye margin (through the
// Phoenix SDK, loaded on demand), market risk from the perp asset map,
// Breaker's deployment, the rule and permission accounts, and Breaker's
// confirmed transactions. All reads except viewMargin go through rpc.ts
// (429 retry). viewMargin runs inside the SDK, which takes no custom
// transport; it is retried when its error mentions 429.

import { decodePermission, decodeRule, type PermissionAccount, type RuleAccount } from "../../packages/core/src/accounts";
import { delegateAddress, permissionAddress, ruleAddress, traderAccountAddress } from "../../packages/core/src/instructions";
import { BPF_UPGRADEABLE_LOADER, decodeProgramAccount, decodeProgramDataHeader } from "../../packages/core/src/loader";
import { PHOENIX_PERP_ASSET_MAP } from "../../packages/core/src/phoenix";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { parseBreakerLogs, type BreakerLog } from "../../packages/core/src/receipt";
import { withRetry } from "../../packages/core/src/retry";
import { defaultTransport, getAccount, getSignatures, getTransaction, RequestError, type Transport } from "./rpc";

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

export interface ActivityEvent {
  signature: string;
  blockTime: number | null;
  failed: boolean;
  log: BreakerLog;
}

/** Breaker transactions that touched the rule account, newest first, confirmed only. */
export async function activity(rpcUrl: string, rule: string, limit = 12, t: Transport = defaultTransport): Promise<ActivityEvent[]> {
  const sigs = (await getSignatures(rpcUrl, rule, limit, t)).filter(
    (s) => s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized",
  );
  const out: ActivityEvent[] = [];
  for (const s of sigs) {
    const tx = await getTransaction(rpcUrl, s.signature, t);
    if (!tx?.meta) continue;
    const log = parseBreakerLogs(tx.meta.logMessages ?? []);
    if (log.kind === "other") continue;
    out.push({ signature: s.signature, blockTime: tx.blockTime, failed: tx.meta.err !== null, log });
  }
  return out;
}
