// Breaker recorder: snapshots Phoenix trader state every 30 seconds, plus mark
// stats and order books of the crypto markets those accounts hold, as JSON
// lines under data/. Input for the "Breaker Shadow" fallback (SPEC.md section
// 12). Public API, no auth, no keys.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  backoffMs,
  bufferRatio,
  maxMarketsInOneSubaccount,
  openMarkets,
  parseRetryAfterMs,
  planMarkets,
  selectAccounts,
  type Candidate,
} from "./lib";

const BASE = process.env.PHOENIX_API_BASE ?? "https://perp-api.phoenix.trade";
const DATA_DIR = resolve(process.env.RECORDER_DATA_DIR ?? join(import.meta.dir, "../../data"));
const INTERVAL_MS = Number(process.env.RECORDER_INTERVAL_MS ?? 30_000);
// Measured 2 Dec 2026: at 300 ms spacing the API answered 429 (Retry-After: 2)
// about every tenth request, roughly 1 request per second sustained. Stay
// below that: at least 1.1 s between request starts.
const PACE_MS = Math.max(1_100, Number(process.env.RECORDER_PACE_MS ?? 1_100));
const ACCOUNT_COUNT = Number(process.env.RECORDER_ACCOUNTS ?? 14);
const SCAN_LIMIT = Number(process.env.RECORDER_SCAN_LIMIT ?? 80);
const MAX_429_RETRIES = 6;
const ACCOUNTS_FILE = join(DATA_DIR, "accounts.json");

type Fetched = { status: number; latencyMs: number; body: unknown };

let stopping = false;
let lastRequestAt = 0;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function log(message: string): void {
  console.log(`${new Date().toISOString()} ${message}`);
}

function appendLine(kind: string, record: Record<string, unknown>): void {
  const now = new Date();
  const dir = join(DATA_DIR, now.toISOString().slice(0, 10));
  mkdirSync(dir, { recursive: true });
  const line = JSON.stringify({
    recorded_at: now.toISOString(),
    recorded_at_ms: now.getTime(),
    kind,
    ...record,
  });
  appendFileSync(join(dir, `${kind}.jsonl`), line + "\n");
}

function event(type: string, detail: Record<string, unknown> = {}): void {
  appendLine("events", { type, ...detail });
}

/** GET with global pacing and 429 handling. Throws only after retries are exhausted. */
async function get(path: string): Promise<Fetched> {
  let rateLimited = 0;
  let networkErrors = 0;
  for (;;) {
    const wait = lastRequestAt + PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    const started = performance.now();
    let res: Response;
    try {
      res = await fetch(BASE + path, { headers: { accept: "application/json" } });
    } catch (err) {
      networkErrors += 1;
      if (networkErrors > 2) throw err;
      await sleep(2_000);
      continue;
    }
    if (res.status === 429) {
      const retryAfter = parseRetryAfterMs(res.headers.get("retry-after"), Date.now());
      const waitMs = retryAfter ?? backoffMs(rateLimited);
      rateLimited += 1;
      event("rate_limited", { path, attempt: rateLimited, wait_ms: waitMs, retry_after: res.headers.get("retry-after") });
      log(`429 on ${path}, waiting ${waitMs} ms (attempt ${rateLimited})`);
      await res.body?.cancel();
      if (rateLimited > MAX_429_RETRIES) throw new Error(`still 429 after ${MAX_429_RETRIES} retries: ${path}`);
      await sleep(waitMs);
      continue;
    }
    const text = await res.text();
    const latencyMs = Math.round(performance.now() - started);
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // keep raw text for non-JSON responses
    }
    return { status: res.status, latencyMs, body };
  }
}

/** Symbol to asset class ("crypto", "equities", ...) from the exchange market list. */
async function loadAssetClasses(): Promise<Map<string, string>> {
  const res = await get("/v1/view/exchange/markets");
  const classes = new Map<string, string>();
  if (res.status !== 200 || !Array.isArray(res.body)) {
    throw new Error(`market list request failed: HTTP ${res.status}`);
  }
  for (const m of res.body as { symbol?: unknown; metadata?: { assetClass?: unknown } }[]) {
    if (typeof m.symbol === "string" && typeof m.metadata?.assetClass === "string") {
      classes.set(m.symbol, m.metadata.assetClass);
    }
  }
  event("asset_classes", { markets: classes.size });
  return classes;
}

async function chooseAccounts(): Promise<Candidate[]> {
  if (existsSync(ACCOUNTS_FILE) && process.env.RECORDER_RESELECT !== "1") {
    const saved = JSON.parse(readFileSync(ACCOUNTS_FILE, "utf8")) as { accounts: Candidate[] };
    log(`using ${saved.accounts.length} accounts from ${ACCOUNTS_FILE}`);
    return saved.accounts;
  }
  const lb = await get("/v1/exchange/leaderboard?sortBy=pnl1d");
  const entries = (lb.body as { entries?: { rank: number; userPubkey: string }[] }).entries ?? [];
  if (lb.status !== 200 || entries.length === 0) {
    throw new Error(`leaderboard request failed: HTTP ${lb.status}`);
  }
  event("leaderboard", { status: lb.status, entries: entries.length });
  const candidates: Candidate[] = [];
  for (const entry of entries.slice(0, SCAN_LIMIT)) {
    if (stopping) break;
    const state = await get(`/v1/trader/state/${entry.userPubkey}`);
    const ok = state.status === 200;
    candidates.push({
      authority: entry.userPubkey,
      rank: entry.rank,
      markets: ok ? openMarkets(state.body) : [],
      maxInOneSubaccount: ok ? maxMarketsInOneSubaccount(state.body) : 0,
    });
    if (selectAccounts(candidates, ACCOUNT_COUNT).length >= ACCOUNT_COUNT) break;
  }
  const picked = selectAccounts(candidates, ACCOUNT_COUNT);
  writeFileSync(
    ACCOUNTS_FILE,
    JSON.stringify(
      {
        selected_at: new Date().toISOString(),
        source: "leaderboard?sortBy=pnl1d",
        rule: "two or more open markets in one subaccount",
        scanned: candidates.length,
        accounts: picked,
      },
      null,
      2,
    ) + "\n",
  );
  event("accounts_selected", { scanned: candidates.length, picked: picked.length });
  log(`selected ${picked.length} accounts from ${candidates.length} scanned`);
  return picked;
}

type LoopState = {
  lastMarkets: Map<string, string[]>;
  lastRatio: Map<string, number>;
  marketCursor: number;
};

/**
 * One 30 s window. All trader states first. Then mark stats and order books
 * of the crypto markets: those of the accounts with the lowest
 * effective collateral / maintenance margin first, the rest round-robin,
 * as many as fit into the window at the paced request rate.
 */
async function cycle(
  n: number,
  accounts: Candidate[],
  classes: Map<string, string>,
  state: LoopState,
  deadline: number,
): Promise<void> {
  let failures = 0;
  for (const account of accounts) {
    if (stopping) return;
    try {
      const res = await get(`/v1/trader/state/${account.authority}`);
      appendLine("trader_state", { cycle: n, authority: account.authority, http_status: res.status, latency_ms: res.latencyMs, body: res.body });
      if (res.status === 200) {
        state.lastMarkets.set(account.authority, openMarkets(res.body));
        const ratio = bufferRatio(res.body);
        if (ratio === null) state.lastRatio.delete(account.authority);
        else state.lastRatio.set(account.authority, ratio);
      } else failures += 1;
    } catch (err) {
      failures += 1;
      event("request_failed", { cycle: n, authority: account.authority, error: String(err) });
    }
  }

  const isCrypto = (m: string) => classes.get(m) === "crypto";
  const marketsOf = (a: Candidate) => (state.lastMarkets.get(a.authority) ?? a.markets).filter(isCrypto);
  const all = [...new Set(accounts.flatMap(marketsOf))].sort();
  const byRisk = accounts
    .filter((a) => state.lastRatio.has(a.authority))
    .sort((a, b) => (state.lastRatio.get(a.authority) ?? Infinity) - (state.lastRatio.get(b.authority) ?? Infinity));
  const priority = byRisk.flatMap(marketsOf);
  const budget = Math.max(0, Math.floor((deadline - Date.now()) / (2 * PACE_MS)));
  const plan = planMarkets(priority, all, state.marketCursor, budget);
  state.marketCursor = plan.nextCursor;

  let done = 0;
  for (const symbol of plan.picked) {
    if (stopping || Date.now() + 2 * PACE_MS > deadline) break;
    done += 1;
    for (const [kind, path] of [
      ["market_stats", `/v1/market/${symbol}/stats/latest`],
      ["orderbook", `/v1/view/orderbook/${symbol}?includeSplines=true`],
    ] as const) {
      try {
        const res = await get(path);
        appendLine(kind, { cycle: n, symbol, http_status: res.status, latency_ms: res.latencyMs, body: res.body });
        if (res.status !== 200) failures += 1;
      } catch (err) {
        failures += 1;
        event("request_failed", { cycle: n, symbol, kind, error: String(err) });
      }
    }
  }
  const weakest = byRisk[0];
  const weakestText = weakest ? `${(state.lastRatio.get(weakest.authority) ?? 0).toFixed(2)}x` : "n/a";
  log(`cycle ${n}: ${accounts.length} accounts, ${done} of ${all.length} crypto markets, weakest buffer ${weakestText}, ${failures} failures`);
}

async function main(): Promise<void> {
  process.on("SIGINT", () => (stopping = true));
  process.on("SIGTERM", () => (stopping = true));
  mkdirSync(DATA_DIR, { recursive: true });
  log(`recorder starting, base ${BASE}, data ${DATA_DIR}, every ${INTERVAL_MS} ms, ${PACE_MS} ms between requests`);
  event("start", { base: BASE, interval_ms: INTERVAL_MS, pace_ms: PACE_MS });
  const classes = await loadAssetClasses();
  const accounts = await chooseAccounts();
  const state: LoopState = { lastMarkets: new Map(), lastRatio: new Map(), marketCursor: 0 };
  for (let n = 1; !stopping; n += 1) {
    const started = Date.now();
    const next = started + INTERVAL_MS;
    await cycle(n, accounts, classes, state, next);
    if (Date.now() > next) {
      event("cycle_overrun", { cycle: n, duration_ms: Date.now() - started });
      log(`cycle ${n} took ${Date.now() - started} ms, longer than the interval`);
      continue;
    }
    while (!stopping && Date.now() < next) await sleep(Math.min(1_000, next - Date.now()));
  }
  event("stop");
  log("recorder stopped");
}

main().catch((err) => {
  console.error(err);
  try {
    event("crash", { error: String(err) });
  } catch {
    // ignore
  }
  process.exit(1);
});
