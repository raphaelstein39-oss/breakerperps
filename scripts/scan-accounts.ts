// REPORT-H9: a dated count, without addresses, of how often the liquidation level comes before
// every stop among the 100 largest Phoenix accounts. Read only: public Phoenix API, no key, no
// transaction. The method is fixed in docs/ACCOUNT-SCAN.md and in this file; it is not changed
// after a run.
//
//   bun run scripts/scan-accounts.ts <raw-dir>           the run: docs/ACCOUNT-SCAN.{json,md} and <raw-dir>/raw-<time>.json
//   bun run scripts/scan-accounts.ts --smoke [n]          n accounts (default 5) ranked just below the first 100,
//                                                          classes only, no file written, no address printed
//
// Method
// 1. Selection: GET /v1/exchange/leaderboard returns every account at once. The API sorts only by
//    pnl1d, pnl7d, pnl30d or pnl_lifetime, none of them a size; by the owner's choice the accounts
//    are sorted here by currentAccountValue, largest first (ties by address), and the first 100
//    are taken.
// 2. Per account GET /v1/trader/state/{authority}: only trader PDA index 0 and its subaccount 0
//    (the cross account); isolated subaccounts do not count. Positions and stop-loss triggers as
//    the app reads them (legsFromTraderState: stop-loss and conditional stop-loss triggers, not
//    take-profit); effective collateral and maintenance margin from that subaccount's margin.
// 3. Class: packages/core/src/account-class.ts classifyAccount, the stress test's own finding in
//    the scenario a real account opens on (every market alike, in the direction that lowers the
//    buffer more, up to the page's slider end, at most 50%). The script stops if a class does not
//    agree with the finding's sentence.
// 4. At most one request per second (1.1 s between requests). A 429 waits for Retry-After (2 s
//    if none) and tries again; any failed attempt counts, and after three failed attempts the
//    account is failed.
// Edge rules: trader PDA index other than 0, or no subaccount 0: read, no open position.
// A position in a market missing from /v1/view/exchange/markets: open, not modelled, outside N.
// Maintenance margin of zero or less with an open position: open, outside N.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { legsFromTraderState, traderIdentity, type MarketInfo } from "../app/src/account";
import { classifyAccount, sentenceAgrees, type AccountClass, type Classified } from "../packages/core/src/account-class";

const API = "https://perp-api.phoenix.trade";
const PACE_MS = 1100;
const ATTEMPTS = 3;
const TOP = 100;

let lastRequest = 0;
let rateLimited = 0;
let requests = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One GET, paced; null after three failed attempts. */
async function get(path: string): Promise<{ body: unknown } | { error: string }> {
  let last = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const wait = lastRequest + PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    requests++;
    try {
      const res = await fetch(API + path);
      if (res.status === 429) {
        rateLimited++;
        const after = Number(res.headers.get("retry-after"));
        last = "HTTP 429";
        if (attempt < ATTEMPTS) await sleep((Number.isFinite(after) && after > 0 ? after : 2) * 1000);
        continue;
      }
      if (!res.ok) {
        last = `HTTP ${res.status}`;
        continue;
      }
      return { body: await res.json() };
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  return { error: last };
}

interface UiAmount {
  value: number | string;
  decimals: number;
}
const amount = (a: UiAmount | undefined) => (a ? Number(a.value) / 10 ** a.decimals : NaN);

type Outcome =
  | { kind: "failed"; reason: string }
  | { kind: "notPda0"; pdaIndex: number | null }
  | { kind: "noCross" }
  | { kind: "unmodelled"; skipped: string[] }
  | { kind: "noMargin" }
  | { kind: "classed"; r: Classified; ec: number; mm: number; legs: ReturnType<typeof legsFromTraderState>["legs"] };

async function scanOne(authority: string, markets: MarketInfo[]): Promise<Outcome> {
  const got = await get(`/v1/trader/state/${encodeURIComponent(authority)}`);
  if ("error" in got) return { kind: "failed", reason: got.error };
  const state = got.body;
  const id = traderIdentity(state);
  if (!id || id.traderPdaIndex !== 0) return { kind: "notPda0", pdaIndex: id?.traderPdaIndex ?? null };
  let parsed: ReturnType<typeof legsFromTraderState>;
  try {
    parsed = legsFromTraderState(state, markets);
  } catch {
    return { kind: "noCross" };
  }
  if (parsed.skipped.length > 0) return { kind: "unmodelled", skipped: parsed.skipped };
  const subs = (state as { snapshot?: { subaccounts?: { subaccountIndex: number; margin?: { effectiveCollateral?: UiAmount; maintenanceMargin?: UiAmount } }[] } }).snapshot?.subaccounts ?? [];
  const cross = subs.find((s) => s.subaccountIndex === 0)!;
  const ec = amount(cross.margin?.effectiveCollateral);
  const mm = amount(cross.margin?.maintenanceMargin);
  if (parsed.legs.length > 0 && !(mm > 0)) return { kind: "noMargin" };
  const r = classifyAccount(parsed.legs, { ec, mm: Number.isFinite(mm) ? mm : 0 });
  if (r.finding && !sentenceAgrees(r.cls, r.finding.sentence)) throw new Error(`class ${r.cls} does not agree with the finding "${r.finding.sentence}"`);
  return { kind: "classed", r, ec, mm, legs: parsed.legs };
}

const pct = (v: number | null) => (v === null ? null : Math.round(v * 1e4) / 1e4);

async function main() {
  const args = process.argv.slice(2);
  const smoke = args[0] === "--smoke";
  const rawDir = smoke ? null : args[0];
  if (!smoke && !rawDir) {
    console.error("usage: bun run scripts/scan-accounts.ts <raw-dir> | --smoke [n]");
    process.exit(2);
  }
  const started = new Date();
  const commit = Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim();
  const dirty = Bun.spawnSync(["git", "status", "--porcelain", "--", "packages/core/src", "app/src", "scripts"]).stdout.toString().trim() !== "";

  const lb = await get("/v1/exchange/leaderboard?sortBy=pnl_lifetime");
  if ("error" in lb) throw new Error(`leaderboard: ${lb.error}`);
  const lbBody = lb.body as { anchorTime?: number; entries: { userPubkey: string; currentAccountValue: { value: number | string; decimals: number } }[] };
  const entries = [...lbBody.entries].sort((a, b) => {
    const d = BigInt(b.currentAccountValue.value) * 10n ** BigInt(a.currentAccountValue.decimals) - BigInt(a.currentAccountValue.value) * 10n ** BigInt(b.currentAccountValue.decimals);
    return d > 0n ? 1 : d < 0n ? -1 : a.userPubkey < b.userPubkey ? -1 : 1;
  });
  const n = smoke ? Number(args[1] ?? 5) : TOP;
  const picked = smoke ? entries.slice(TOP, TOP + n) : entries.slice(0, TOP);

  const mk = await get("/v1/view/exchange/markets");
  if ("error" in mk) throw new Error(`markets: ${mk.error}`);
  const markets: MarketInfo[] = (mk.body as MarketInfo[]).map((m) => ({ symbol: m.symbol, assetId: m.assetId, tickSize: m.tickSize, baseLotsDecimals: m.baseLotsDecimals }));

  const rows: { rank: number; authority: string; accountValue: string; o: Outcome }[] = [];
  for (const [i, e] of picked.entries()) {
    const o = await scanOne(e.userPubkey, markets);
    rows.push({ rank: (smoke ? TOP : 0) + i + 1, authority: e.userPubkey, accountValue: amount(e.currentAccountValue).toFixed(2), o });
    if (smoke) console.log(`rank ${(smoke ? TOP : 0) + i + 1}: ${o.kind}${o.kind === "classed" ? ` ${o.r.cls}, ${o.r.markets} markets, ${o.r.scenario}, liq ${pct(o.r.liq)}, first stop ${pct(o.r.firstStop)}, "${o.r.finding?.sentence ?? ""}"` : ""}`);
  }
  const finished = new Date();

  // Counts.
  const failed = rows.filter((r) => r.o.kind === "failed").length;
  const read = rows.length - failed;
  const classed = rows.flatMap((r) => (r.o.kind === "classed" ? [r.o] : []));
  const cls = (c: AccountClass) => classed.filter((o) => o.r.cls === c).length;
  const unmodelled = rows.filter((r) => r.o.kind === "unmodelled").length;
  const noMargin = rows.filter((r) => r.o.kind === "noMargin").length;
  const noCross = rows.filter((r) => r.o.kind === "noCross").length;
  const notPda0 = rows.filter((r) => r.o.kind === "notPda0").length;
  const single = cls("singleMarket");
  const N = cls("noStop") + cls("stopsBeyond") + cls("stopFirst") + cls("notReached");
  const open = single + N + unmodelled + noMargin;
  const K0 = cls("noStop");
  const K1 = cls("stopsBeyond");
  const K = K0 + K1;
  const S = cls("stopFirst");
  const C = cls("notReached");
  const multi = classed.filter((o) => o.r.markets >= 2).length;
  const sums = [
    ["read + failed = selected", read + failed === rows.length],
    ["read = open + no position + no cross account + not PDA 0", read === open + cls("noPosition") + noCross + notPda0],
    ["N = accounts classed with two or more markets", N === multi],
    ["N = K + S + C", N === K + S + C],
    ["K = K0 + K1", K === K0 + K1],
  ] as const;
  for (const [what, ok] of sums) if (!ok) throw new Error(`sums do not hold: ${what}`);

  const statuses: Record<string, number> = {};
  for (const o of classed) for (const l of o.legs) for (const s of l.stops) statuses[s.status] = (statuses[s.status] ?? 0) + 1;
  const scenarios: Record<string, number> = {};
  for (const o of classed) if (o.r.cls !== "singleMarket" && o.r.scenario) scenarios[o.r.scenario] = (scenarios[o.r.scenario] ?? 0) + 1;

  const counts = { selected: rows.length, read, failed, open, multi: N, liquidationFirst: K, noStop: K0, stopsBeyond: K1, stopFirst: S, notReached: C, singleMarket: single, noPosition: cls("noPosition"), noCrossAccount: noCross, traderPdaNot0: notPda0, unmodelledMarket: unmodelled, maintenanceZero: noMargin };
  if (smoke) {
    console.log(JSON.stringify({ counts, requests, rateLimited, seconds: (finished.getTime() - started.getTime()) / 1000, stopStatuses: statuses }));
    return;
  }

  const stamp = started.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const summary = {
    readStartedUtc: started.toISOString(),
    readFinishedUtc: finished.toISOString(),
    seconds: Math.round((finished.getTime() - started.getTime()) / 1000),
    leaderboardAnchorTime: lbBody.anchorTime ?? null,
    leaderboardEntries: lbBody.entries.length,
    selection: "first 100 of /v1/exchange/leaderboard (all entries, one response) sorted here by currentAccountValue, largest first; the API sorts only by pnl1d, pnl7d, pnl30d, pnl_lifetime",
    sortOptionsOffered: ["pnl1d", "pnl7d", "pnl30d", "pnl_lifetime"],
    scenario: "the stress test's opening scenario for a real account: every market alike, in the direction that lowers the buffer more, up to the slider's end (at most 50%)",
    methodCommit: commit,
    methodFilesChangedAtRun: dirty,
    counts,
    openingScenarios: scenarios,
    stopStatuses: statuses,
    requests,
    rateLimited429: rateLimited,
    marginSource: "effectiveCollateral and maintenanceMargin of subaccount 0 in /v1/trader/state (the page reads them from Hawkeye; equivalence not verified)",
  };
  writeFileSync("docs/ACCOUNT-SCAN.json", JSON.stringify(summary, null, 2) + "\n");
  writeFileSync("docs/ACCOUNT-SCAN.md", markdown(summary));
  mkdirSync(rawDir!, { recursive: true });
  const raw = rows.map(({ rank, authority, accountValue, o }) => ({
    rankByAccountValue: rank,
    authority,
    accountValue,
    outcome: o.kind,
    ...(o.kind === "failed" ? { reason: o.reason } : {}),
    ...(o.kind === "notPda0" ? { traderPdaIndex: o.pdaIndex } : {}),
    ...(o.kind === "unmodelled" ? { skipped: o.skipped } : {}),
    ...(o.kind === "classed"
      ? {
          class: o.r.cls,
          markets: o.legs.map((l) => l.symbol),
          ec: o.ec,
          mm: o.mm,
          buffer: o.r.buffer,
          scenario: o.r.scenario,
          sliderMax: o.r.max,
          liquidationAt: o.r.liq,
          firstStopAt: o.r.firstStop,
          positionsWithStop: o.r.stops,
          finding: o.r.finding?.sentence ?? null,
          positions: o.legs.map((l) => ({ symbol: l.symbol, side: l.side, units: l.units, mark: l.mark, maintenanceRate: l.maintenanceRate, notional: l.notional, stops: l.stops })),
        }
      : {}),
  }));
  const rawPath = join(rawDir!, `raw-${stamp}.json`);
  writeFileSync(rawPath, JSON.stringify({ readStartedUtc: summary.readStartedUtc, methodCommit: commit, rows: raw }, null, 2) + "\n");
  console.log(JSON.stringify({ counts, seconds: summary.seconds, requests, rateLimited, rawPath }, null, 2));
}

function markdown(s: { readStartedUtc: string; readFinishedUtc: string; seconds: number; leaderboardAnchorTime: number | null; leaderboardEntries: number; methodCommit: string; methodFilesChangedAtRun: boolean; counts: Record<string, number>; openingScenarios: Record<string, number>; stopStatuses: Record<string, number>; requests: number; rateLimited429: number }): string {
  const c = s.counts;
  return `# Count of the largest Phoenix accounts

Read ${s.readStartedUtc} to ${s.readFinishedUtc} (UTC), ${s.seconds} s, ${s.requests} requests, ${s.rateLimited429} answered 429. Method at commit \`${s.methodCommit}\`${s.methodFilesChangedAtRun ? " (with uncommitted changes in the method's files)" : ""}. No address and no single account's value is in this file.

## Selection

\`/v1/exchange/leaderboard\` returns all ${s.leaderboardEntries} accounts in one response (anchor time ${s.leaderboardAnchorTime}). The API sorts only by \`pnl1d\`, \`pnl7d\`, \`pnl30d\` and \`pnl_lifetime\`, none of them a size. By the owner's choice the accounts are sorted here by \`currentAccountValue\`, largest first, and the first 100 are taken.

## Method

- Per account \`/v1/trader/state/{authority}\`: only trader PDA index 0 and its subaccount 0 (the cross account); isolated subaccounts do not count. Positions and stop-loss triggers (also conditional ones) as the app reads them; take-profit is not a stop.
- Effective collateral and maintenance margin come from that subaccount's margin in the API. The stress page reads them from Hawkeye over RPC; that both agree is not verified.
- Class: \`classifyAccount\` (\`packages/core/src/account-class.ts\`) reads the stress test's own finding (\`stressFinding\`) in the scenario a real account opens on: every market moves alike, in the direction that lowers the buffer more, up to the page's slider end, at most 50%. The run stops if a class disagrees with the finding's sentence.
- liquidationFirst (K): the liquidation level is reached first. noStop (K0): the account has no stop. stopsBeyond (K1): it has stops, none reached before liquidation (further away, or on the far side of the move). stopFirst (S): a stop level is reached at or before liquidation. notReached (C): liquidation is not reached within 50%, or the buffer rises.
- Outside N: one market only; no position; no cross account or trader PDA index other than 0; a market missing from \`/v1/view/exchange/markets\`; maintenance margin of zero.
- At most one request per second; a 429 waits for Retry-After and tries again; after three failed attempts the account counts as failed.

## Numbers

| | Count |
|---|---|
| Selected | ${c.selected} |
| read | ${c.read} |
| failed | ${c.failed} |
| open (position in the cross account) | ${c.open} |
| multi, N (two or more markets) | ${c.multi} |
| liquidationFirst, K | ${c.liquidationFirst} |
| of which noStop, K0 | ${c.noStop} |
| of which stopsBeyond, K1 | ${c.stopsBeyond} |
| stopFirst, S | ${c.stopFirst} |
| notReached, C | ${c.notReached} |

N = K + S + C and K = K0 + K1 hold (the script stops otherwise).

Outside N: one market ${c.singleMarket}, no position ${c.noPosition}, no cross account ${c.noCrossAccount}, trader PDA index not 0 ${c.traderPdaNot0}, market not modelled ${c.unmodelledMarket}, maintenance margin zero ${c.maintenanceZero}.

Opening scenario of the N accounts: ${Object.entries(s.openingScenarios).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}. Stop statuses seen: ${Object.entries(s.stopStatuses).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}.

These numbers are not on the page and not in the SPEC; they follow only once they have been checked.
`;
}

await main();
