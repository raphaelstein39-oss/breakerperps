// Rule form validation and arming gate (SPEC.md sections 5, 8.2, 9, 11b).
// Pure functions: the screens only render what these return.

import { highestAcceptedBps, slippageWithinCap } from "../../packages/core/src/cap";
import type { DeploymentRecord } from "../../packages/core/src/deployment";
import { traderAccountAddress } from "../../packages/core/src/instructions";
import { lotsFromUnits, unitsFromLots } from "../../packages/core/src/units";
import type { Leg } from "./account";
import type { Deployment, MarketRisk } from "./chain";

export interface Draft {
  threshold: string;
  symbol: string;
  max: string;
  min: string;
  limit: string;
  days: number;
}

export interface Parsed {
  leg: Leg;
  risk: MarketRisk | null;
  thresholdBps: number;
  maxLots: bigint;
  minLots: bigint;
  maxUnits: number;
  minUnits: number;
  limitBps: number;
}

export const lotUnits = (l: Pick<Leg, "baseLotsDecimals">) => ({ tickSize: 0, baseLotsDecimals: l.baseLotsDecimals });

/** The form field an error belongs to, so the screen can show it there. */
export type Field = "threshold" | "symbol" | "max" | "min" | "limit" | "days";

export function parseDraft(draft: Draft, leg: Leg | undefined, risk: MarketRisk | null): { ok: Parsed | null; error: string; field?: Field } {
  if (!leg) return { ok: null, error: "Choose the position to reduce.", field: "symbol" };
  const t = draft.threshold.trim() === "" ? NaN : Number(draft.threshold);
  const thresholdBps = Math.round(t * 10_000);
  // The program requires threshold_bps > 10,000 (SPEC.md section 5).
  if (!Number.isFinite(t) || thresholdBps <= 10_000) return { ok: null, error: "The buffer threshold must be above 1.00×.", field: "threshold" };
  const units = lotUnits(leg);
  let maxLots: bigint, minLots: bigint;
  try {
    maxLots = lotsFromUnits(draft.max, units);
  } catch {
    return { ok: null, error: "Enter the maximum sale and minimum fill as positive numbers.", field: "max" };
  }
  try {
    minLots = lotsFromUnits(draft.min, units);
  } catch {
    return { ok: null, error: "Enter the maximum sale and minimum fill as positive numbers.", field: "min" };
  }
  const posLots = leg.lots < 0n ? -leg.lots : leg.lots;
  if (minLots <= 0n) return { ok: null, error: `The minimum fill must be at least one lot (${1 / 10 ** units.baseLotsDecimals} ${leg.symbol}).`, field: "min" };
  if (minLots > maxLots) return { ok: null, error: "Minimum fill must be at most the maximum sale.", field: "min" };
  if (maxLots > posLots) return { ok: null, error: `The maximum sale is larger than the ${leg.symbol} position.`, field: "max" };
  const limitText = draft.limit.trim();
  const limit = /^\d+(\.\d+)?$/.test(limitText) ? Number(limitText) : NaN;
  const limitBps = Math.round(limit * 100);
  if (!Number.isFinite(limit) || limitBps > 65_535) return { ok: null, error: "Enter the price limit in percent.", field: "limit" };
  if (risk && !slippageWithinCap(limitBps, risk.maxLeverage, risk.maintenanceFactorBps)) {
    const h = highestAcceptedBps(risk.maxLeverage, risk.maintenanceFactorBps);
    return { ok: null, error: `For ${leg.symbol} the price limit must be below the cap: at most ${h === null ? "none" : (h / 100).toFixed(2) + "%"}.`, field: "limit" };
  }
  return {
    ok: {
      leg,
      risk,
      thresholdBps,
      maxLots,
      minLots,
      maxUnits: unitsFromLots(maxLots, units),
      minUnits: unitsFromLots(minLots, units),
      limitBps,
    },
    error: "",
  };
}

/** SPEC.md section 11b: without deployments/mainnet.json the app says not deployed, whatever the chain shows. */
export function deploymentStatus(record: DeploymentRecord | null, chain: Deployment | "error" | undefined): { deployed: boolean; label: string } {
  if (!record) return { deployed: false, label: "Not deployed on mainnet" };
  if (chain === undefined) return { deployed: false, label: "Reading from chain…" };
  if (chain === "error") return { deployed: false, label: "Could not read from chain" };
  return chain.deployed ? { deployed: true, label: "Deployed on mainnet" } : { deployed: false, label: "Not deployed on mainnet" };
}

export interface TraderCheck {
  ok: boolean;
  /** The trader account the screen shows: API authority, API traderPdaIndex, subaccount 0. */
  displayed: string | null;
  /** The trader account arm uses: the wallet's PDA index 0, subaccount 0. */
  armed: string;
  reason: string;
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/**
 * Review finding F1: arm derives the trader account as PDA index 0,
 * subaccount 0. If the account the API returned is another one, a rule
 * would protect an account that is not on the screen.
 */
export async function traderAccountCheck(requested: string, identity: { authority: string; traderPdaIndex: number } | null): Promise<TraderCheck> {
  const armed = await traderAccountAddress(requested);
  if (!identity)
    return { ok: false, displayed: null, armed, reason: "The Phoenix API did not say which trader account it returned, so Breaker cannot confirm a rule would protect this account. Arming is disabled." };
  if (identity.authority !== requested)
    return { ok: false, displayed: null, armed, reason: `The Phoenix API returned the account of another wallet (${short(identity.authority)}). Arming is disabled.` };
  const displayed = await traderAccountAddress(identity.authority, identity.traderPdaIndex, 0);
  if (displayed !== armed)
    return {
      ok: false,
      displayed,
      armed,
      reason: `This is Phoenix trader account ${identity.traderPdaIndex} of the wallet (${short(displayed)}). Breaker arms rules only for trader account 0 (${short(armed)}), so a rule would protect a different account. Arming is disabled.`,
    };
  return { ok: true, displayed, armed, reason: "" };
}

export interface GateInput {
  kind: "demo" | "account";
  stale: boolean;
  parsed: Parsed | null;
  record: DeploymentRecord | null;
  chain: Deployment | "error" | undefined;
  ruleStatus: "armed" | "tripped" | null | undefined;
  walletAddress: string | null;
  authority?: string;
  /** null: not checked (the sample account never is). */
  traderCheck: TraderCheck | null;
}

/**
 * Everything that must hold before the rule can be reviewed for signing.
 * The wallet is not part of it: the handoff asks for the wallet only at the
 * explicit confirm step (walletBlocker).
 */
export function reviewBlocker(g: GateInput): string {
  if (g.kind === "demo") return "This is the sample account. Load your own account to arm a rule.";
  if (g.stale) return "The snapshot is out of date. Refresh it first.";
  if (!g.traderCheck) return "The trader account has not been checked against the Phoenix API. Arming is disabled.";
  if (!g.traderCheck.ok) return g.traderCheck.reason;
  const p = g.parsed;
  if (!p) return "";
  if (!p.leg.reducible) return `${p.leg.symbol} cannot be reduced in v1.`;
  if (!p.risk) return "The price cap could not be read from chain.";
  const d = deploymentStatus(g.record, g.chain);
  if (g.record && g.chain === "error") return "Breaker’s deployment could not be read from chain.";
  if (!d.deployed) return g.record && g.chain === undefined ? "Reading Breaker’s deployment from chain…" : "Breaker is not deployed on mainnet yet. Arming is disabled.";
  if (p.risk.assetId !== p.leg.assetId) return "The market ID on chain does not match the Phoenix API.";
  if (g.ruleStatus === "armed") return "A rule is already armed for this account. Disarm it first.";
  return "";
}

/** The connected wallet must own the account on screen. */
export function walletBlocker(walletAddress: string | null, authority: string | undefined): string {
  if (!walletAddress) return "Connect the wallet that owns this account.";
  if (walletAddress !== authority) return `The connected wallet (${walletAddress.slice(0, 4)}…${walletAddress.slice(-4)}) does not own this account.`;
  return "";
}

/** The reason arming is not possible, or "" when it is. */
export function armBlocker(g: GateInput): string {
  const r = reviewBlocker(g);
  if (r || !g.parsed) return r;
  return walletBlocker(g.walletAddress, g.authority);
}
