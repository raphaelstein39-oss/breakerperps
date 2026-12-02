// Breaker recorder: snapshots Phoenix trader state, mark stats and order books
// every 30 seconds as JSON lines under data/. Input for the "Breaker Shadow"
// fallback (SPEC.md section 12). Public API, no auth, no keys.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { backoffMs, openMarkets, parseRetryAfterMs, rotate, selectAccounts, type Candidate } from "./lib";

const BASE = process.env.PHOENIX_API_BASE ?? "https://perp-api.phoenix.trade";
const DATA_DIR = resolve(process.env.RECORDER_DATA_DIR ?? join(import.meta.dir, "../../data"));
const INTERVAL_MS = Number(process.env.RECORDER_INTERVAL_MS ?? 30_000);
// Measured 2 Dec 2026: at 300 ms spacing the API answered 429 (Retry-After: 2)
// about every tenth request, roughly 1 request per second sustained.
const PACE_MS = Number(process.env.RECORDER_PACE_MS ?? 500);
const ACCOUNT_COUNT = Number(process.env.RECORDER_ACCOUNTS ?? 20);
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
    const markets = state.status === 200 ? openMarkets(state.body) : [];
    candidates.push({ authority: entry.userPubkey, rank: entry.rank, markets });
    if (selectAccounts(candidates, ACCOUNT_COUNT).filter((c) => c.markets.length >= 2).length >= ACCOUNT_COUNT) break;
  }
  const picked = selectAccounts(candidates, ACCOUNT_COUNT);
  const multi = picked.filter((c) => c.markets.length >= 2).length;
  writeFileSync(
    ACCOUNTS_FILE,
    JSON.stringify(
      { selected_at: new Date().toISOString(), source: "leaderboard?sortBy=pnl1d", scanned: candidates.length, accounts: picked },
      null,
      2,
    ) + "\n",
  );
  event("accounts_selected", { scanned: candidates.length, picked: picked.length, with_two_or_more: multi });
  log(`selected ${picked.length} accounts (${multi} with 2+ markets) from ${candidates.length} scanned`);
  return picked;
}

type LoopState = { lastMarkets: Map<string, string[]>; marketCursor: number };

/**
 * One 30 s window. All trader states first, then mark stats and order books
 * round-robin across the markets until the window is used up. The next window
 * continues with the market after the last one recorded, so every market is
 * refreshed, just less often than every 30 s when there are many markets.
 */
async function cycle(n: number, accounts: Candidate[], state: LoopState, deadline: number): Promise<void> {
  const { lastMarkets } = state;
  const markets = new Set<string>();
  let failures = 0;
  for (const account of accounts) {
    if (stopping) return;
    try {
      const res = await get(`/v1/trader/state/${account.authority}`);
      appendLine("trader_state", { cycle: n, authority: account.authority, http_status: res.status, latency_ms: res.latencyMs, body: res.body });
      if (res.status === 200) lastMarkets.set(account.authority, openMarkets(res.body));
      else failures += 1;
    } catch (err) {
      failures += 1;
      event("request_failed", { cycle: n, authority: account.authority, error: String(err) });
    }
    for (const m of lastMarkets.get(account.authority) ?? account.markets) markets.add(m);
  }
  const allMarkets = [...markets].sort();
  let done = 0;
  for (const symbol of rotate(allMarkets, state.marketCursor)) {
    // Two requests per market; stop when they would not fit into the window.
    if (Date.now() + 2 * PACE_MS > deadline) break;
    done += 1;
    for (const [kind, path] of [
      ["market_stats", `/v1/market/${symbol}/stats/latest`],
      ["orderbook", `/v1/view/orderbook/${symbol}?includeSplines=true`],
    ] as const) {
      if (stopping) return;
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
  state.marketCursor = allMarkets.length === 0 ? 0 : (state.marketCursor + done) % allMarkets.length;
  log(`cycle ${n}: ${accounts.length} accounts, ${done} of ${allMarkets.length} markets, ${failures} failures`);
}

async function main(): Promise<void> {
  process.on("SIGINT", () => (stopping = true));
  process.on("SIGTERM", () => (stopping = true));
  mkdirSync(DATA_DIR, { recursive: true });
  log(`recorder starting, base ${BASE}, data ${DATA_DIR}, every ${INTERVAL_MS} ms`);
  event("start", { base: BASE, interval_ms: INTERVAL_MS, pace_ms: PACE_MS });
  const accounts = await chooseAccounts();
  const state: LoopState = { lastMarkets: new Map(), marketCursor: 0 };
  for (let n = 1; !stopping; n += 1) {
    const started = Date.now();
    const next = started + INTERVAL_MS;
    await cycle(n, accounts, state, next);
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
