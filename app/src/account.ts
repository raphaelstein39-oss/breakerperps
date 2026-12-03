// Turns a Phoenix API trader state (GET /v1/trader/state/{authority}) into the
// legs the stress test and the rule form work with. Cross margin is
// subaccount 0 (Breaker refuses other subaccounts, SPEC.md section 4).

import { ALLOWED_ASSET_IDS } from "../../packages/core/src/allowlist";
import type { Scenario } from "../../packages/core/src/stress";
import { priceFromTicks, unitsFromLots } from "../../packages/core/src/units";

export interface MarketInfo {
  symbol: string;
  assetId: number;
  tickSize: number;
  baseLotsDecimals: number;
}

export interface Stop {
  triggerPrice: number;
  status: string;
  kind: "stop" | "conditional";
}

export interface Leg {
  symbol: string;
  assetId: number;
  side: "long" | "short";
  lots: bigint;
  /** Signed base units. */
  units: number;
  baseLotsDecimals: number;
  mark: number;
  maintenanceRate: number;
  notional: number;
  stops: Stop[];
  /** In the program's allowlist (SPEC.md section 2). */
  reducible: boolean;
}

interface UiAmount {
  value: number | string;
  decimals: number;
}
interface TriggerEntry {
  trigger: { triggerPriceTicks: string };
  status: string;
}
interface ApiPosition {
  symbol: string;
  basePositionLots: string;
  stopLossTriggers?: TriggerEntry[];
  conditionalStopLossTriggers?: TriggerEntry[];
}
interface ApiSubaccount {
  subaccountIndex: number;
  margin?: { positions?: Record<string, { positionValue: UiAmount; maintenanceMargin: UiAmount }> };
  positions?: ApiPosition[];
}

const amount = (a: UiAmount) => Number(a.value) / 10 ** a.decimals;

/**
 * Which Phoenix trader account the API's state describes: the wallet
 * (`authority`) and its trader PDA index (`traderPdaIndex`), both top-level
 * fields of /v1/trader/state (present on the live endpoint, 3 December). The
 * positions come from subaccount 0 of that trader account.
 */
export function traderIdentity(state: unknown): { authority: string; traderPdaIndex: number } | null {
  if (!state || typeof state !== "object") return null;
  const { authority, traderPdaIndex } = state as { authority?: unknown; traderPdaIndex?: unknown };
  if (typeof authority !== "string" || typeof traderPdaIndex !== "number") return null;
  if (!Number.isInteger(traderPdaIndex) || traderPdaIndex < 0 || traderPdaIndex > 255) return null;
  return { authority, traderPdaIndex };
}

export function legsFromTraderState(state: unknown, markets: MarketInfo[]): { legs: Leg[]; skipped: string[] } {
  const subaccounts = (state as { snapshot?: { subaccounts?: ApiSubaccount[] } }).snapshot?.subaccounts ?? [];
  const cross = subaccounts.find((s) => s.subaccountIndex === 0);
  if (!cross) throw new Error("no cross-margin account");
  const legs: Leg[] = [];
  const skipped: string[] = [];
  for (const p of cross.positions ?? []) {
    const lots = BigInt(p.basePositionLots);
    if (lots === 0n) continue;
    const market = markets.find((m) => m.symbol === p.symbol);
    const margin = cross.margin?.positions?.[p.symbol];
    if (!market || !margin) {
      skipped.push(p.symbol);
      continue;
    }
    const units = unitsFromLots(lots, market);
    const value = Math.abs(amount(margin.positionValue));
    const stops: Stop[] = [
      ...(p.stopLossTriggers ?? []).map((t) => ({ t, kind: "stop" as const })),
      ...(p.conditionalStopLossTriggers ?? []).map((t) => ({ t, kind: "conditional" as const })),
    ].map(({ t, kind }) => ({ triggerPrice: priceFromTicks(BigInt(t.trigger.triggerPriceTicks), market), status: t.status, kind }));
    legs.push({
      symbol: p.symbol,
      assetId: market.assetId,
      side: lots > 0n ? "long" : "short",
      lots,
      units,
      baseLotsDecimals: market.baseLotsDecimals,
      mark: value / Math.abs(units),
      maintenanceRate: amount(margin.maintenanceMargin) / value,
      notional: value,
      stops,
      reducible: ALLOWED_ASSET_IDS.includes(market.assetId),
    });
  }
  return { legs, skipped };
}

/** Three fixed scenarios: every market falls, then each of the two largest legs alone. */
export function scenariosFor(legs: Leg[]): Scenario[] {
  const bySize = [...legs].sort((a, b) => b.notional - a.notional);
  const all: Scenario = {
    id: "all",
    label: "All markets fall",
    primary: bySize[0]?.symbol ?? "",
    factors: Object.fromEntries(legs.map((l) => [l.symbol, 1])),
  };
  if (bySize.length < 2) return [all];
  return [all, ...bySize.slice(0, 2).map((l) => ({ id: l.symbol, label: `${l.symbol} only`, primary: l.symbol, factors: { [l.symbol]: 1 } }))];
}

/** A long's stop sells when the price falls to its trigger; a short's buys when it rises to it. */
export function stopReached(stop: Stop, side: "long" | "short", price: number): boolean {
  return side === "long" ? price <= stop.triggerPrice : price >= stop.triggerPrice;
}
