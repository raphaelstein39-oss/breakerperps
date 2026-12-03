// Priority fee (SPEC.md section 7): the 75th percentile of the recent
// non-zero prioritization fees for the trip's writable accounts, clamped to
// configurable bounds, in micro-lamports per compute unit.

import type { Rpc } from "./rpc";

export interface FeeBounds {
  min: number;
  max: number;
}

export const DEFAULT_FEE_BOUNDS: FeeBounds = { min: 10_000, max: 2_000_000 };

/** Nearest-rank 75th percentile of the values above zero, clamped; the minimum when there are none. */
export function priorityFeeFrom(values: readonly number[], b: FeeBounds): number {
  const nonZero = values.filter((v) => v > 0).sort((x, y) => x - y);
  const p75 = nonZero.length === 0 ? b.min : nonZero[Math.ceil(0.75 * nonZero.length) - 1]!;
  return Math.min(b.max, Math.max(b.min, p75));
}

export async function priorityFee(rpc: Rpc, writable: string[], b: FeeBounds): Promise<number> {
  const recent = await rpc.call<{ slot: number; prioritizationFee: number }[]>("getRecentPrioritizationFees", [writable]);
  return priorityFeeFrom(recent.map((r) => r.prioritizationFee), b);
}
