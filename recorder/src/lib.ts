// Pure helpers for the recorder. No I/O here so they can be unit tested.

export type Candidate = {
  authority: string;
  rank: number;
  markets: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Market symbols in which a trader state from `/v1/trader/state/{authority}`
 * holds a non-zero position, across all subaccounts. Sorted, unique.
 */
export function openMarkets(traderState: unknown): string[] {
  const markets = new Set<string>();
  if (!isRecord(traderState) || !isRecord(traderState.snapshot)) return [];
  const subaccounts = traderState.snapshot.subaccounts;
  if (!Array.isArray(subaccounts)) return [];
  for (const sub of subaccounts) {
    if (!isRecord(sub) || !Array.isArray(sub.positions)) continue;
    for (const pos of sub.positions) {
      if (!isRecord(pos) || typeof pos.symbol !== "string") continue;
      const lots = pos.basePositionLots;
      const nonZero =
        (typeof lots === "string" && /^-?\d+$/.test(lots) && BigInt(lots) !== 0n) ||
        (typeof lots === "number" && lots !== 0);
      if (nonZero) markets.add(pos.symbol);
    }
  }
  return [...markets].sort();
}

/**
 * Pick up to `count` accounts. Accounts with two or more open markets come
 * first, then accounts with one, each group in leaderboard rank order.
 * Accounts without open positions are never picked.
 */
export function selectAccounts(candidates: Candidate[], count: number): Candidate[] {
  const byRank = [...candidates].sort((a, b) => a.rank - b.rank);
  const multi = byRank.filter((c) => c.markets.length >= 2);
  const single = byRank.filter((c) => c.markets.length === 1);
  return [...multi, ...single].slice(0, count);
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
