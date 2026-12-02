// Pure helpers for the recorder. No I/O here so they can be unit tested.

export type Candidate = {
  authority: string;
  rank: number;
  markets: string[];
  /** Largest number of open markets held in a single (cross-margin) subaccount. */
  maxInOneSubaccount: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function subaccountsOf(traderState: unknown): unknown[] {
  if (!isRecord(traderState) || !isRecord(traderState.snapshot)) return [];
  const subaccounts = traderState.snapshot.subaccounts;
  return Array.isArray(subaccounts) ? subaccounts : [];
}

function openMarketsOfSubaccount(sub: unknown): string[] {
  const markets = new Set<string>();
  if (!isRecord(sub) || !Array.isArray(sub.positions)) return [];
  for (const pos of sub.positions) {
    if (!isRecord(pos) || typeof pos.symbol !== "string") continue;
    const lots = pos.basePositionLots;
    const nonZero =
      (typeof lots === "string" && /^-?\d+$/.test(lots) && BigInt(lots) !== 0n) ||
      (typeof lots === "number" && lots !== 0);
    if (nonZero) markets.add(pos.symbol);
  }
  return [...markets];
}

/**
 * Market symbols in which a trader state from `/v1/trader/state/{authority}`
 * holds a non-zero position, across all subaccounts. Sorted, unique.
 */
export function openMarkets(traderState: unknown): string[] {
  const markets = new Set<string>();
  for (const sub of subaccountsOf(traderState)) {
    for (const m of openMarketsOfSubaccount(sub)) markets.add(m);
  }
  return [...markets].sort();
}

/** Largest number of open markets in one subaccount: two or more means two legs share one margin pool. */
export function maxMarketsInOneSubaccount(traderState: unknown): number {
  let best = 0;
  for (const sub of subaccountsOf(traderState)) {
    best = Math.max(best, openMarketsOfSubaccount(sub).length);
  }
  return best;
}

function amount(value: unknown): number | null {
  if (!isRecord(value)) return null;
  const v = value.value;
  if (typeof v === "number") return v;
  if (typeof v === "string" && /^-?\d+$/.test(v)) return Number(v);
  return null;
}

/**
 * Effective collateral / maintenance margin of the weakest subaccount, from
 * Phoenix's own margin block. Null if no subaccount has maintenance margin.
 * Only used to order polling, so a float is fine here.
 */
export function bufferRatio(traderState: unknown): number | null {
  let worst: number | null = null;
  for (const sub of subaccountsOf(traderState)) {
    if (!isRecord(sub) || !isRecord(sub.margin)) continue;
    const ec = amount(sub.margin.effectiveCollateral);
    const mm = amount(sub.margin.maintenanceMargin);
    if (ec === null || mm === null || mm <= 0) continue;
    const ratio = ec / mm;
    if (worst === null || ratio < worst) worst = ratio;
  }
  return worst;
}

/**
 * Pick up to `count` accounts that hold two or more markets in one
 * subaccount, in leaderboard rank order.
 */
export function selectAccounts(candidates: Candidate[], count: number): Candidate[] {
  return candidates
    .filter((c) => c.maxInOneSubaccount >= 2)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, count);
}

/**
 * Markets to poll in one window. Up to half the budget (rounded up) goes to
 * `priority` in order (markets of the accounts closest to liquidation); the
 * rest of the budget goes round-robin over the remaining markets of `all`,
 * starting at `cursor`.
 */
export function planMarkets(
  priority: string[],
  all: string[],
  cursor: number,
  budget: number,
): { picked: string[]; nextCursor: number } {
  const known = new Set(all);
  const first = [...new Set(priority.filter((m) => known.has(m)))].slice(0, Math.ceil(budget / 2));
  const taken = new Set(first);
  const rest = all.filter((m) => !taken.has(m));
  const fill = rotate(rest, cursor).slice(0, Math.max(0, budget - first.length));
  const nextCursor = rest.length === 0 ? 0 : (cursor + fill.length) % rest.length;
  return { picked: [...first, ...fill], nextCursor };
}

/** The list reordered to start at `cursor` (mod length), for round-robin polling. */
export function rotate<T>(items: T[], cursor: number): T[] {
  if (items.length === 0) return [];
  const start = ((cursor % items.length) + items.length) % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

/** Parse a `Retry-After` header (seconds or HTTP date) into milliseconds. */
export function parseRetryAfterMs(header: string | null, nowMs: number): number | null {
  if (header === null) return null;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - nowMs);
}

/** Wait after the n-th consecutive 429 without a usable Retry-After: 5 s doubling, max 60 s. */
export function backoffMs(attempt: number): number {
  return Math.min(60_000, 5_000 * 2 ** attempt);
}
