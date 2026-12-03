// Breaker web app (SPEC.md section 8). Layout, colours, type and copy follow
// design/Breaker-Vorschau-v2.html; where they differ, SPEC.md wins.

import "./styles.css";
import markSvg from "./assets/breaker-mark.svg?raw";
import { isAddress } from "@solana/kit";
import { permissionState, type PermissionState } from "../../packages/core/src/permission-state";
import { defaultPriceLimitBps, highestAcceptedBps, slippageWithinCap } from "../../packages/core/src/cap";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_SCENARIOS, DEMO_STOPS } from "../../packages/core/src/demo";
import { accountScenarios, openingScenario, sliderMax as sliderMaxFor } from "../../packages/core/src/scenarios";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { crossing, evaluate, tripPoint, withRule, worstAccepted, type Scenario, type StressAccount } from "../../packages/core/src/stress";
import { lotsFromUnits, quoteLotsToUsd, unitsFromLots } from "../../packages/core/src/units";
import { legsFromTraderState, stopReached, traderIdentity, type Leg, type MarketInfo, type Stop } from "./account";
import { fetchMarkets, fetchTraderState } from "./api";
import {
  activity,
  bindArmings,
  deployment,
  hawkeyeMargin,
  marketRisks,
  permissionExists,
  permissionFor,
  ruleOnChain,
  type BoundEvent,
  type Deployment,
  type MarketRisk,
  type RuleOnChain,
} from "./chain";
import { appRpcUrl } from "./env";
import { confirmSignature, getLatestBlockhash } from "./rpc";
import { buildArmTransaction, buildRevokeTransaction } from "./actions";
import { currentReceipt, gateRuleStatus, lastExecution, logEntries, readActivity, revokeDecision, ruleView, type LogRow } from "./activity";
import { buildPermissionRevokeTransaction } from "./revoke";
import { deploymentRecord } from "./deployment-record";
import { armBlocker as gate, deploymentStatus, lotUnits, parseDraft, traderAccountCheck, type Draft, type Parsed, type TraderCheck } from "./rule-form";
import { connectWallet, initWallets, signAndSend, solanaWallets, type Connected } from "./wallet";

// ---------------------------------------------------------------------------
// State

type Page = "stress" | "rule" | "activity";

interface View {
  kind: "demo" | "account";
  account: StressAccount;
  legs: Leg[];
  scenarios: Scenario[];
  sliderMax: number;
  authority?: string;
  loadedAt?: number;
  apiSlot?: string;
  riskTier?: string;
  skipped?: string[];
  traderCheck?: TraderCheck;
}


interface Chain {
  deployment?: Deployment | "error";
  risks?: Map<string, MarketRisk> | "error";
  rule?: RuleOnChain | "error";
  events?: BoundEvent[] | "error";
  permission?: PermissionState;
  permissionExpiresAt?: bigint;
  /** No rule on chain, but this earlier arming's permission is still granted. */
  leftover?: bigint | null;
  loadingActivity?: boolean;
}

const SNAPSHOT_TTL_MS = 120_000;
const nowSec = () => BigInt(Math.floor(Date.now() / 1000));
const MAINNET_SOL_RISK: MarketRisk = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 }; // docs/MAINNET-FACTS.md

let page: Page = "stress";
let view: View = demoView();
let scenarioId = view.scenarios[0]!.id;
let shock = 0;
let ruleLine = false;
let draft: Draft = demoDraft();
let chain: Chain = {};
let wallet: Connected | null = null;
let busy = "";
let pageError = "";
let loadingAccount = false;

let rpcUrl = "";
try {
  rpcUrl = appRpcUrl(import.meta.env);
} catch (e) {
  pageError = (e as Error).message;
}

// ---------------------------------------------------------------------------
// Helpers

const $ = (id: string) => document.getElementById(id);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const dollar = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => (n < 0 ? "−$" : "$") + Math.round(Math.abs(n)).toLocaleString("en-US");
const ratio = (n: number) => (!Number.isFinite(n) || n > 999 ? ">999×" : n.toFixed(2) + "×");
const pct = (n: number) => (n === 0 ? "0.0%" : "−" + n.toFixed(1) + "%");
const short = (a: string) => a.slice(0, 4) + "…" + a.slice(-4);
const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}`;
const utc = (unix: number) => new Date(unix * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";
const fmtUnits = (units: number, decimals: number) =>
  Math.abs(units).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: decimals });

const icons: Record<string, string> = {
  arrow: '<path d="M4 10h12m-5-5 5 5-5 5"/>',
  sliders: '<path d="M3 6h6m4 0h4M3 14h2m4 0h8"/><circle cx="11" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>',
  warn: '<path d="m10 3 8 14H2L10 3Z"/><path d="M10 8v4m0 1.7v.5"/>',
  pause: '<path d="M7 5v10m6-10v10"/>',
  check: '<path d="m3.5 10 4 4 9-9"/>',
  key: '<circle cx="7" cy="8" r="4"/><path d="m10 11 7 6m-2-2 2-2"/>',
  doc: '<path d="M5 2h7l4 4v12H5zM8 10h5m-5 3h5"/>',
};
const icon = (k: string) =>
  `<svg class="arrow" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[k]}</svg>`;
const pair = (k: string, v: string) => `<div class="pair"><span>${k}</span><b>${v}</b></div>`;

function demoView(): View {
  const legs: Leg[] = DEMO_ACCOUNT.positions.map((p) => ({
    symbol: p.symbol,
    assetId: p.symbol === "SOL" ? 0 : 39,
    side: "long",
    lots: BigInt(p.units),
    units: p.units,
    baseLotsDecimals: 0,
    mark: p.mark,
    maintenanceRate: p.maintenanceRate,
    notional: p.units * p.mark,
    stops: [{ triggerPrice: p.mark * (1 - DEMO_STOPS[p.symbol as keyof typeof DEMO_STOPS] / 100), status: "active", kind: "stop" }],
    reducible: p.symbol === "SOL",
  }));
  return { kind: "demo", account: DEMO_ACCOUNT, legs, scenarios: DEMO_SCENARIOS, sliderMax: 9 };
}

function demoDraft(): Draft {
  return {
    threshold: String(DEMO_RULE.threshold),
    symbol: DEMO_RULE.symbol,
    max: String(DEMO_RULE.maxUnits),
    min: String(DEMO_RULE.minUnits),
    limit: (DEMO_RULE.limitBps / 100).toFixed(2),
    days: DEMO_RULE.days,
  };
}

const scenario = () => view.scenarios.find((s) => s.id === scenarioId) ?? view.scenarios[0]!;
const leg = (symbol: string) => view.legs.find((l) => l.symbol === symbol);
const threshold = () => {
  const t = Number(draft.threshold);
  return Number.isFinite(t) && t > 1 ? t : DEMO_RULE.threshold;
};
const ruleSketch = () => {
  const l = leg(draft.symbol);
  const max = Number(draft.max);
  return l && Number.isFinite(max) && max > 0 ? { symbol: l.symbol, maxUnits: Math.min(max, Math.abs(l.units)), threshold: threshold() } : null;
};
const snapshotStale = () => view.kind === "account" && Date.now() - (view.loadedAt ?? 0) > SNAPSHOT_TTL_MS;

function riskFor(symbol: string): MarketRisk | null {
  if (view.kind === "demo") return symbol === "SOL" ? MAINNET_SOL_RISK : null;
  const risks = chain.risks;
  return risks && risks !== "error" ? (risks.get(symbol) ?? null) : null;
}

// ---------------------------------------------------------------------------
// Loading

async function loadAccount(authority: string): Promise<void> {
  loadingAccount = true;
  pageError = "";
  render();
  try {
    if (!isAddress(authority)) throw new Error("That is not a Solana address.");
    if (!rpcUrl) throw new Error("VITE_RPC_URL is not set for this build.");
    const [state, markets] = await Promise.all([fetchTraderState(authority), fetchMarkets()]);
    const { legs, skipped } = legsFromTraderState(state, markets);
    if (legs.length === 0) throw new Error("This account has no open positions in its cross-margin subaccount.");
    const [margin, traderCheck] = await Promise.all([hawkeyeMargin(rpcUrl, authority), traderAccountCheck(authority, traderIdentity(state))]);
    const account: StressAccount = {
      ec: margin.ec,
      mm: margin.mm,
      positions: legs.map((l) => ({ symbol: l.symbol, units: l.units, mark: l.mark, maintenanceRate: l.maintenanceRate })),
    };
    const scenarios = accountScenarios(account.positions);
    const opening = openingScenario(account, scenarios);
    view = {
      kind: "account",
      account,
      legs,
      scenarios,
      sliderMax: sliderMaxFor(account, opening),
      authority,
      loadedAt: Date.now(),
      apiSlot: String((state as { slot?: unknown }).slot ?? ""),
      riskTier: margin.riskTier,
      skipped,
      traderCheck,
    };
    scenarioId = opening.id;
    shock = 0;
    ruleLine = false;
    chain = {};
    draft = accountDraft();
    const url = new URL(location.href);
    url.searchParams.set("account", authority);
    history.replaceState(null, "", url);
    void loadChain();
  } catch (e) {
    pageError = (e as Error).message;
  } finally {
    loadingAccount = false;
    render();
  }
}

function accountDraft(): Draft {
  const pick = [...view.legs].filter((l) => l.reducible).sort((a, b) => b.notional - a.notional)[0];
  if (!pick) return { threshold: "2.2", symbol: "", max: "", min: "", limit: "1.50", days: 7 };
  const lots = pick.lots < 0n ? -pick.lots : pick.lots;
  const minLots = (lots * 8n + 9n) / 10n;
  return {
    threshold: "2.2",
    symbol: pick.symbol,
    max: String(unitsFromLots(lots, lotUnits(pick))),
    min: String(unitsFromLots(minLots, lotUnits(pick))),
    limit: "1.50",
    days: 7,
  };
}

async function loadChain(): Promise<void> {
  if (view.kind !== "account" || !view.authority) return;
  const authority = view.authority;
  const [dep, risks, rule] = await Promise.allSettled([deployment(rpcUrl), marketRisks(rpcUrl), ruleOnChain(rpcUrl, authority)]);
  if (view.authority !== authority) return;
  chain.deployment = dep.status === "fulfilled" ? dep.value : "error";
  chain.risks = risks.status === "fulfilled" ? risks.value : "error";
  chain.rule = rule.status === "fulfilled" ? rule.value : "error";
  if (chain.risks !== "error") {
    const r = riskFor(draft.symbol);
    const def = r ? defaultPriceLimitBps(r.maxLeverage, r.maintenanceFactorBps) : null;
    if (def !== null) draft.limit = (def / 100).toFixed(2);
  }
  render();
}

async function loadActivity(): Promise<void> {
  if (view.kind !== "account" || !view.authority || chain.loadingActivity) return;
  const authority = view.authority;
  const target = chain;
  target.loadingActivity = true;
  render();
  // SPEC 8.3: results are applied only if the account on screen is still this one.
  await readActivity(
    {
      ruleOnChain: (a) => ruleOnChain(rpcUrl, a),
      activity: (rule) => activity(rpcUrl, rule),
      bind: bindArmings,
      permissionFor: (a, t, n) => permissionFor(rpcUrl, a, t, n),
      now: nowSec,
    },
    authority,
    () => view.authority === authority && chain === target,
    (r) => {
      if (r.kind === "error") {
        chain.events = "error";
        pageError = r.message;
        return;
      }
      chain.rule = r.rule;
      chain.events = r.events;
      chain.permission = r.permission;
      chain.permissionExpiresAt = r.permissionExpiresAt;
      chain.leftover = r.leftover;
    },
  );
  target.loadingActivity = false;
  if (view.authority === authority && chain === target) render();
}

// ---------------------------------------------------------------------------
// Shared pieces

function accountLabel(): string {
  return view.kind === "demo" ? "Sample cross-margin account (simulated)" : `Account ${short(view.authority!)}`;
}

function heading(name: string, action = ""): string {
  return `<div class="heading"><div><div class="trail">Phoenix <span>/</span> <button class="accountlink" id="accountlink">${accountLabel()}</button></div><h1>${name}</h1></div>${action}</div>`;
}

function footer(): string {
  const text =
    view.kind === "demo"
      ? "Fixed sample, the reference scenario of SPEC.md section 10: 350 NVDA and 400 SOL long, 5,900 USDC collateral, stops at SOL −8.0% and NVDA −5.0%. The model holds positions fixed and moves effective collateral and maintenance margin linearly with price, even beyond liquidation. The rule line assumes one sale at the trip point, at mark plus the 0.035% taker fee. A stop reaching its level does not establish a fill. No network requests."
      : `Positions and stops from the Phoenix API (slot ${esc(view.apiSlot ?? "")}). Effective collateral and maintenance margin at 0% from a Hawkeye simulation over RPC at load time. Everything to the right of 0% is simulated: positions are held fixed, collateral and margin move linearly with price, the discount on positive unrealized PnL and funding are not modelled. The rule line assumes one sale at the trip point, at mark plus the 0.035% taker fee. A stop reaching its level does not establish a fill.`;
  return `<div class="foot"><details><summary>Model &amp; data</summary><p>${text}</p></details><span>${view.kind === "demo" ? "Sample data · simulated" : "Live snapshot · scenarios simulated"}</span></div>`;
}

function snapshotBar(): string {
  if (loadingAccount) return '<div class="snapshot"><div><strong>Loading account</strong><small class="note">Phoenix API and Hawkeye simulation</small></div></div>';
  const err = pageError ? `<div class="snapshot warn" role="alert"><div><strong>Could not load</strong><small class="note">${esc(pageError)}</small></div></div>` : "";
  if (view.kind !== "account") return err;
  const loaded = new Date(view.loadedAt!).toISOString().slice(11, 19);
  if (snapshotStale())
    return `${err}<div class="snapshot warn"><div><strong>Snapshot out of date</strong><small class="note">Loaded ${loaded} UTC. Rule arming is paused until refreshed.</small></div><button class="lightbtn" id="refresh">Refresh</button></div>`;
  const skipped = view.skipped?.length ? ` Not modelled (unknown market): ${esc(view.skipped.join(", "))}.` : "";
  return `${err}<div class="snapshot"><div><strong>Live snapshot</strong><small class="note">Loaded ${loaded} UTC · Phoenix API slot ${esc(view.apiSlot ?? "")} · margin from Hawkeye${view.riskTier ? " · risk tier " + esc(view.riskTier) : ""}.${skipped}</small></div><button class="lightbtn" id="refresh">Refresh</button></div>`;
}

// ---------------------------------------------------------------------------
// Stress test

function tourView(): string {
  return `<div><strong>Show the rule’s effect</strong><small class="note">The buffer with the rule from the Rule page, as a second line from its trip point.</small></div><div class="btnrow"><label class="toggle"><input type="checkbox" id="ruletoggle" ${ruleLine ? "checked" : ""}> Show the rule’s effect</label></div>`;
}

function assetIcon(symbol: string): string {
  if (symbol === "SOL")
    return '<span class="asseticon" aria-hidden="true"><svg viewBox="0 0 20 20" fill="#b9bbff"><path d="M5 3h13l-3 3H2zM2 8.5h13l3 3H5zM5 14h13l-3 3H2z"/></svg></span>';
  if (symbol === "NVDA")
    return '<span class="asseticon" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="#badd80" stroke-width="1.65"><path d="M1 10s4-6 10-5c4 0 7 5 7 5s-4 5-8 5-7-3-7-3"/><circle cx="10" cy="10" r="2.5"/></svg></span>';
  return `<span class="asseticon" aria-hidden="true"><svg viewBox="0 0 20 20"><text x="10" y="14" text-anchor="middle" font-size="10" font-weight="600" fill="#dfe3d8" font-family="BI, sans-serif">${esc(symbol.slice(0, 3))}</text></svg></span>`;
}

/** The stop that fires first in a fall: the highest trigger for a long, the lowest for a short. */
function nearestStop(l: Leg): Stop | null {
  if (l.stops.length === 0) return null;
  return l.stops.reduce((a, b) => (l.side === "long" ? (b.triggerPrice > a.triggerPrice ? b : a) : b.triggerPrice < a.triggerPrice ? b : a));
}

function stopSummary(prices: Record<string, number>): { text: string; count: string } {
  const withStops = view.legs.filter((l) => nearestStop(l));
  const reached = withStops.filter((l) => stopReached(nearestStop(l)!, l.side, prices[l.symbol]!)).length;
  const n = withStops.length;
  const count = `${reached} of ${n} stop level${n === 1 ? "" : "s"} reached`;
  if (n === 0) return { text: "No position has a stop in the account data.", count: "No stops in the account data" };
  if (reached === 0) return { text: n === 2 ? "Both position stops are waiting." : n === 1 ? "The position stop is waiting." : `All ${n} position stops are waiting.`, count };
  if (reached === n) return { text: n === 2 ? "Both stop levels are reached." : n === 1 ? "The stop level is reached." : "All stop levels are reached.", count };
  return { text: reached === 1 ? "One position stop has reached its level." : `${reached} position stops have reached their level.`, count };
}

function marketRows(prices: Record<string, number>): string {
  return [...view.legs]
    .sort((a, b) => b.notional - a.notional)
    .map((l) => {
      const fall = (scenario().factors[l.symbol] ?? 0) * shock;
      const stop = nearestStop(l);
      const hit = stop ? stopReached(stop, l.side, prices[l.symbol]!) : false;
      const status = stop
        ? `<span class="status ${hit ? "hit" : ""}">${icon(hit ? "check" : "pause")}${hit ? "Level reached" : "Waiting"}</span><span class="mprice">at ${dollar(stop.triggerPrice)}</span>`
        : '<span class="status none">No stop</span>';
      return `<div class="row cell" role="row"><div class="asset" role="cell">${assetIcon(l.symbol)}<span><strong>${esc(l.symbol)}</strong><small>${l.side === "long" ? "Long" : "Short"} · ${fmtUnits(l.units, l.baseLotsDecimals)}</small></span></div><div class="mark" role="cell">${dollar(l.mark)}</div><div role="cell"><b>${dollar(prices[l.symbol]!)}</b> <span class="note">${pct(fall)}</span></div><div class="stopprice" role="cell">${stop ? dollar(stop.triggerPrice) : "None"}</div><div role="cell">${status}</div></div>`;
    })
    .join("");
}

function chartTop(): number {
  const b0 = evaluate(view.account, scenario(), 0).buffer;
  const want = Math.max(3.45, threshold() * 1.15, Math.min(b0, 12) * 1.08);
  return Math.min(want, 13);
}

function yTicks(top: number): number[] {
  const step = top <= 4 ? 1 : top <= 8 ? 2 : 3;
  const out: number[] = [];
  for (let v = 0; v <= top - 0.3; v += step) out.push(v);
  return out.reverse();
}

function chart(): string {
  const small = innerWidth < 651;
  const W = small ? 400 : 690, H = small ? 172 : 220, L = small ? 35 : 41, R = W - (small ? 10 : 21), T = 24, B = H - 30;
  const max = view.sliderMax, top = chartTop(), sc = scenario(), acct = view.account;
  const x = (v: number) => L + ((R - L) * v) / max;
  const y = (v: number) => T + ((B - T) * (top - Math.max(0, Math.min(top, v)))) / top;
  const n = 120;
  const path = (end: number, f: (s: number) => number) => {
    let d = `M${x(0)} ${y(f(0))}`;
    for (let i = 1; i <= n && (i * max) / n < end; i++) d += ` L${x((i * max) / n)} ${y(f((i * max) / n))}`;
    return d + ` L${x(end)} ${y(f(end))}`;
  };
  const base = (s: number) => evaluate(acct, sc, s).buffer;
  const font = small ? 11 : 12;
  const label = (xx: number, yy: number, str: string, color: string, anchor = "start") =>
    `<text x="${xx}" y="${yy}" text-anchor="${anchor}" fill="${color}" font-size="${font}">${str}</text>`;
  let grid = "";
  for (const v of yTicks(top)) grid += `<path d="M${L} ${y(v)}H${R}" stroke="#424c42" stroke-width=".8"/>${label(L - 8, y(v) + 3, v + "×", "#c1cbbd", "end")}`;
  const sx = x(shock), b = base(shock), sy = y(b);
  const labelX = Math.max(L + 32, Math.min(R - 29, sx));
  const yR = y(threshold());
  let ruleSvg = "";
  const sketch = ruleLine ? ruleSketch() : null;
  if (sketch) {
    const tp = tripPoint(acct, sc, sketch);
    if (tp !== null && tp < max) {
      const ruled = (s: number) => withRule(acct, sc, s, sketch, tp)!.buffer;
      let d = `M${x(tp)} ${y(base(tp))} L${x(tp)} ${y(ruled(tp))}`;
      for (let i = Math.ceil((tp / max) * n + 0.001); i <= n; i++) d += ` L${x((i * max) / n)} ${y(ruled((i * max) / n))}`;
      ruleSvg = `<path d="${d}" stroke="#bbe3c1" stroke-width="2.5" fill="none" stroke-linejoin="round"/>${label(x(tp) + 8, y(ruled(tp)) - 8, "With rule", "#bbe3c1")}${shock >= tp ? `<circle cx="${sx}" cy="${y(ruled(shock))}" r="5" fill="#bbe3c1" stroke="#202722" stroke-width="2.5"/>` : ""}`;
    }
  }
  const ticks = [0, max / 3, (2 * max) / 3, max];
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Simulated account buffer as ${esc(sc.primary)} declines; selected buffer ${ratio(b)}"><defs><linearGradient id="wash" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#ff995e" stop-opacity=".23"/><stop offset="1" stop-color="#ff995e" stop-opacity=".015"/></linearGradient></defs>${grid}<path d="${path(shock, base)} L${sx} ${B}H${L}Z" fill="url(#wash)"/><path d="M${L} ${yR}H${R}" stroke="#bcc3ab" stroke-dasharray="4 5" stroke-width=".9"/>${label(R - 2, yR - 6, "Rule " + ratio(threshold()), "#d5d9c9", "end")}<path d="M${L} ${y(1)}H${R}" stroke="#bb8570" stroke-dasharray="2 5"/>${label(R - 2, y(1) - 6, "Liquidation", "#deb8a7", "end")}<path d="${path(max, base)}" stroke="#a9b5a7" stroke-width="2" stroke-dasharray="4 4" fill="none"/>${ruleSvg}<path d="${path(shock, base)}" stroke="#ff995e" stroke-width="3" fill="none"/><path d="M${sx} ${T - 3}V${B}" stroke="#c1b6a4" stroke-dasharray="2 4"/><circle cx="${sx}" cy="${sy}" r="7" fill="#ff995e" stroke="#202722" stroke-width="3"/><rect x="${labelX - 30}" y="0" width="60" height="20" rx="4" fill="#ff975f"/>${label(labelX, 14, pct(shock), "#24281f", "middle")}${ticks.map((v, i) => label(x(v), H - 8, v ? "−" + Math.round(v) + "%" : "Now", "#bac4b7", i === 3 ? "end" : i === 0 ? "start" : "middle")).join("")}</svg>`;
}

function stress(): string {
  const sc = scenario();
  return (
    heading("Account stress test", `<button class="darkbtn" data-nav="rule">Configure rule ${icon("arrow")}</button>`) +
    snapshotBar() +
    `<div class="tour" id="tourbox">${tourView()}</div>` +
    `<section class="hero" aria-label="Projected account health"><div class="heroleft"><div class="caption">Simulated account buffer</div><div class="reading"><span id="buffer"></span><span class="x">×</span></div><div id="signal" class="signal"></div><div id="stopsignal" class="stopsignal"></div><div id="ruleout" class="ruleout" role="status"></div><div class="baseline">Starting buffer &nbsp;<b>${ratio(evaluate(view.account, sc, 0).buffer)}</b>${view.kind === "account" ? " <span class=\"simlabel\">Hawkeye</span>" : ""}</div></div><div class="plotblock" id="chart"></div></section>` +
    `<section class="control"><div class="controlleft"><span class="controlicon">${icon("sliders")}</span><div><select id="mode" aria-label="Stress scenario">${view.scenarios.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join("")}</select><p class="note" id="coupled"></p></div></div><div><div class="rangehead"><label for="shock" id="rangelabel"></label><output id="out" for="shock"></output></div><input id="shock" class="range" type="range" min="0" max="${view.sliderMax}" step=".1" value="${shock}"><div class="rangeends"><span>0%</span><span>−${view.sliderMax}%</span></div></div></section>` +
    `<section><div class="sectionhead"><h2>Position stops</h2><p class="stand" id="stopcount"></p></div><div class="tablewrap" role="table" aria-label="Position stop levels"><div class="row thead" role="row"><div role="columnheader">Position</div><div class="mark" role="columnheader">Starting mark</div><div role="columnheader">Scenario price</div><div class="stopprice" role="columnheader">Stop price</div><div role="columnheader">Stop status</div></div><div id="rows" role="rowgroup"></div></div><button class="darkbtn mobileaction" data-nav="rule">Configure rule ${icon("arrow")}</button></section><details class="metrics"><summary>Margin breakdown</summary><dl id="margins"></dl></details>` +
    footer()
  );
}

function refreshRisk(): void {
  if (!$("buffer")) return;
  const sc = scenario();
  const s = evaluate(view.account, sc, shock);
  const b = s.buffer;
  const t = threshold();
  $("buffer")!.textContent = !Number.isFinite(b) || b > 999 ? ">999" : b.toFixed(2);
  const sig = $("signal")!;
  sig.dataset.level = b >= t ? "normal" : "warn";
  sig.innerHTML = icon(b >= t ? "check" : "warn") + (b <= 1 ? "Liquidation level reached" : b < t ? "Below rule threshold" : "Above rule threshold");
  const stops = stopSummary(s.prices);
  $("stopsignal")!.textContent = stops.text;
  const sketch = ruleLine ? ruleSketch() : null;
  const q = sketch ? withRule(view.account, sc, shock, sketch) : null;
  $("ruleout")!.textContent = q
    ? `With rule: ${ratio(q.buffer)} · sold ${fmtUnits(q.soldUnits, leg(sketch!.symbol)?.baseLotsDecimals ?? 4)} ${sketch!.symbol} at ${sc.primary} ${pct(q.tripAt)}`
    : ruleLine
      ? sketch
        ? "With rule: not triggered at this point."
        : "With rule: no position the rule can reduce."
      : "";
  $("out")!.textContent = pct(shock);
  $("rangelabel")!.textContent = `${sc.primary} price move`;
  const range = $("shock") as HTMLInputElement;
  range.setAttribute("aria-valuetext", `${sc.primary} down ${shock.toFixed(1)} percent`);
  range.style.setProperty("--progress", (shock / view.sliderMax) * 100 + "%");
  ($("mode") as HTMLSelectElement).value = sc.id;
  $("coupled")!.textContent = view.legs
    .slice(0, 4)
    .map((l) => `${l.symbol} ${pct((sc.factors[l.symbol] ?? 0) * shock)}`)
    .join("   /   ");
  $("chart")!.innerHTML = chart();
  $("rows")!.innerHTML = marketRows(s.prices);
  const sim = shock > 0 || view.kind === "demo" ? ' <span class="simlabel">simulated</span>' : ' <span class="simlabel">Hawkeye</span>';
  $("margins")!.innerHTML = [
    ["Effective collateral", money(s.ec)],
    ["Maintenance margin", money(s.mm)],
    ["Dollar buffer", money(s.ec - s.mm)],
  ]
    .map(([k, v]) => `<div class="pair"><dt>${k}${sim}</dt><dd>${v}</dd></div>`)
    .join("");
  $("stopcount")!.textContent = stops.count;
}

// ---------------------------------------------------------------------------
// Rule

function parseForm(): { ok: Parsed | null; error: string } {
  const l = leg(draft.symbol);
  return parseDraft(draft, l, l ? riskFor(l.symbol) : null);
}

const expiryUnix = (days: number) => Math.floor(Date.now() / 1000) + days * 86_400;

function statement(p: Parsed | null): string {
  if (!p) return "Complete the form to see the rule.";
  const u = fmtUnits(p.maxUnits, p.leg.baseLotsDecimals);
  return p.leg.side === "long"
    ? `If the buffer falls below <b>${ratio(p.thresholdBps / 10_000)}</b>, sell up to <b>${u} ${esc(p.leg.symbol)}</b> from the long position. Once.`
    : `If the buffer falls below <b>${ratio(p.thresholdBps / 10_000)}</b>, buy back up to <b>${u} ${esc(p.leg.symbol)}</b> of the short position. Once.`;
}

function terms(p: Parsed | null): string {
  if (!p) return "";
  const limit = (p.limitBps / 100).toFixed(2);
  const account = view.kind === "demo" ? "Sample account (simulated)" : `<span class="addr">${esc(view.authority!)}</span>`;
  return (
    pair("Account", account) +
    pair("Market and direction", `${esc(p.leg.symbol)} ${p.leg.side}`) +
    pair("At most", `${fmtUnits(p.maxUnits, p.leg.baseLotsDecimals)} ${esc(p.leg.symbol)}`) +
    pair("Minimum fill", `${fmtUnits(p.minUnits, p.leg.baseLotsDecimals)} ${esc(p.leg.symbol)}`) +
    pair(p.leg.side === "long" ? "Sell price floor" : "Buy price ceiling", `${p.leg.side === "long" ? (100 - p.limitBps / 100).toFixed(2) : (100 + p.limitBps / 100).toFixed(2)}% of mark at execution (${limit}%)`) +
    pair("Until", utc(expiryUnix(draft.days)))
  );
}

function worstText(p: Parsed | null): string {
  if (!p) return "";
  const sc = view.scenarios[0]!;
  const sketch = { symbol: p.leg.symbol, maxUnits: p.maxUnits, threshold: p.thresholdBps / 10_000 };
  const t = tripPoint(view.account, sc, sketch);
  const s = t ?? 0;
  const w = worstAccepted(view.account, sc, s, { symbol: p.leg.symbol, minUnits: p.minUnits, limitBps: p.limitBps });
  const where =
    t === null
      ? ` At the current snapshot the buffer would go from ${ratio(w.before)} to ${ratio(w.buffer)}.`
      : ` In the scenario “${esc(sc.label)}” the buffer reaches ${ratio(sketch.threshold)} at ${esc(sc.primary)} ${pct(t)}; such a fill takes it from ${ratio(w.before)} to ${ratio(w.buffer)} (simulated).`;
  return `${fmtUnits(p.minUnits, p.leg.baseLotsDecimals)} ${esc(p.leg.symbol)} ${p.leg.side === "long" ? "sold" : "bought back"} at exactly the price limit, ${dollar(w.fillPrice)}.${where} A smaller or worse fill is refused and the rule stays armed. The account can still be liquidated afterwards.`;
}

function capNote(): string {
  const l = leg(draft.symbol);
  if (!l) return "";
  const r = riskFor(l.symbol);
  const reopen = `The rule applies to whatever ${esc(l.symbol)} ${l.side} position is open when it trips, until it expires, including one you close and open again.`;
  if (!r) return `v1 reduces SOL, BTC and ETH positions only; other positions still count toward the buffer. ${view.kind === "account" && chain.risks === undefined ? "Reading the price cap from chain…" : "The price cap could not be read from chain; arming is disabled."} ${reopen}`;
  const h = highestAcceptedBps(r.maxLeverage, r.maintenanceFactorBps);
  const src = view.kind === "demo" ? "mainnet values, docs/MAINNET-FACTS.md" : "read from the perp asset map on chain";
  return `v1 reduces SOL, BTC and ETH positions only; other positions still count toward the buffer. For ${esc(l.symbol)} the price limit can be at most ${h === null ? "—" : (h / 100).toFixed(2) + "%"} (${r.maxLeverage}× leverage, maintenance factor ${(r.maintenanceFactorBps / 100).toFixed(0)}%, ${src}), so every accepted fill raises the dollar buffer. ${reopen}`;
}

function deploymentRows(): string {
  const d = chain.deployment;
  const st = view.kind === "demo" && deploymentRecord ? { deployed: false, label: "Load an account to read from chain" } : deploymentStatus(deploymentRecord, d);
  const authority = st.deployed && d && d !== "error" ? (d.upgradeAuthority ? `<span class="addr">${d.upgradeAuthority}</span>` : "None (frozen)") : st.label;
  const commit = deploymentRecord
    ? `<span class="addr">${esc(deploymentRecord.commit)}</span> (recorded in the repo, deployments/mainnet.json)`
    : "None recorded";
  return (
    pair("Program ID", `<span class="addr">${BREAKER_PROGRAM_ID}</span>`) +
    pair("On chain", st.label) +
    pair("Upgrade authority", authority) +
    pair("Build commit", commit)
  );
}

function permissions(): string {
  return `<section class="panel permission"><div class="phead">${icon("key")}<h2>Trading permission</h2></div><h3>Granted on Phoenix</h3><p>General trading authority (position authority) for a one-time delegate address, across all of this wallet’s subaccounts. One order, expires with the rule. It cannot withdraw.</p><h3>Enforced by Breaker</h3><p>Only the Breaker program’s code limits the account, market, direction, size, price and number of successful executions. The upgrade authority can change that code.</p><h3>Side effect</h3><p>If one of your own orders in this market stands in the way of the sale, Phoenix cancels it.</p><h3>Deployment</h3>${deploymentRows()}</section>`;
}

const STATEMENTS = (symbol: string) => [
  "The permission cannot withdraw.",
  "The permission covers all subaccounts of this wallet.",
  "It is general trading authority. Market, direction, quantity and reduce-only are enforced only by the Breaker program’s code.",
  `The program’s upgrade authority can change that code. Its address is shown under Deployment.`,
  `If one of your own orders in ${esc(symbol)} stands in the way of the sale, it is cancelled.`,
];

function armBlocker(p: Parsed | null): string {
  const r = chain.rule;
  return gate({
    kind: view.kind,
    stale: snapshotStale(),
    parsed: p,
    record: deploymentRecord,
    chain: chain.deployment,
    ruleStatus: r === undefined || r === "error" ? undefined : gateRuleStatus(r.rule, nowSec()),
    walletAddress: wallet?.account.address ?? null,
    authority: view.authority,
    traderCheck: view.traderCheck ?? null,
  });
}

function rule(): string {
  const reducible = view.legs.filter((l) => l.reducible);
  if (view.kind === "account" && reducible.length === 0)
    return `${heading("Configure rule")}${snapshotBar()}<section class="panel"><h2>No position to reduce</h2><p class="subtext">v1 reduces SOL, BTC and ETH positions in the cross-margin account. This account has none; its other positions still count toward the buffer on the stress test.</p></section>${footer()}`;
  const { ok, error } = parseForm();
  const blocker = error ? "" : armBlocker(ok);
  const field = (label: string, key: keyof Draft, unit: string, step: string, min: string) =>
    `<label>${label}${unit ? " · " + unit : ""}<input id="${key}" name="${key}" type="number" inputmode="decimal" step="${step}" min="${min}" required value="${esc(String(draft[key]))}"></label>`;
  const l = leg(draft.symbol);
  const symbolUnit = l ? esc(l.symbol) : "";
  const limitLabel = l?.side === "short" ? "Price ceiling above mark" : "Price floor below mark";
  const walletBtn =
    view.kind === "account" && !wallet ? `<button class="lightbtn" id="connect">Connect wallet</button>` : "";
  const action =
    view.kind === "demo"
      ? `<button class="darkbtn" id="openaccount">Load your account ${icon("arrow")}</button>`
      : `${walletBtn}<button class="darkbtn" id="arm" ${blocker || error || busy ? "disabled" : ""}>Review and sign ${icon("arrow")}</button>`;
  return (
    heading("Configure rule") +
    snapshotBar() +
    `<div class="split"><div><section class="panel"><div class="phead">${icon("sliders")}<h2>Execution limits</h2></div><form id="ruleform" novalidate><div class="fields">` +
    field("Buffer below", "threshold", "× maintenance", ".01", "1.01") +
    `<label>Position to reduce<select name="symbol" id="symbol">${view.legs
      .map((x) => `<option value="${esc(x.symbol)}" ${x.symbol === draft.symbol ? "selected" : ""} ${x.reducible ? "" : "disabled"}>${esc(x.symbol)} ${x.side}${x.reducible ? "" : " · not reducible in v1"}</option>`)
      .join("")}</select></label>` +
    field("Maximum sale", "max", symbolUnit, "any", "0") +
    field("Minimum fill", "min", symbolUnit, "any", "0") +
    field(limitLabel, "limit", "%", ".01", "0") +
    `<label>Expires after<select name="days" id="days">${[1, 3, 7].map((n) => `<option value="${n}" ${n === draft.days ? "selected" : ""}>${n}${n === 1 ? " day" : " days"}</option>`).join("")}</select></label>` +
    `<p class="fieldnote">${capNote()}</p></div></form></section>${permissions()}</div>` +
    `<aside><section class="summary"><div class="caption">Rule preview</div><p class="phrase" id="phrase">${statement(ok)}</p><div id="terms">${terms(ok)}</div></section>` +
    `<div class="warning"><b>Worst accepted outcome</b><p id="worst">${worstText(ok)}</p></div>` +
    `<section class="panel" style="margin-top:14px"><h3>Before you sign</h3><ul class="statements">${STATEMENTS(l?.symbol ?? "this market").map((s) => `<li>${s}</li>`).join("")}</ul></section>` +
    `<div class="signrow"><small class="reason">${esc(error || blocker || busy) || (view.kind === "account" ? "Your wallet shows the transaction before it is sent." : "")}</small><div class="btnrow">${action}</div></div><div id="error" class="error" role="status"></div></aside></div>` +
    footer()
  );
}

function readForm(): void {
  const f = $("ruleform") as HTMLFormElement | null;
  if (!f) return;
  const get = (k: string) => (f.elements.namedItem(k) as HTMLInputElement | HTMLSelectElement).value;
  draft = { threshold: get("threshold"), symbol: get("symbol"), max: get("max"), min: get("min"), limit: get("limit"), days: Number(get("days")) };
  const { ok, error } = parseForm();
  $("phrase")!.innerHTML = statement(ok);
  $("terms")!.innerHTML = terms(ok);
  $("worst")!.innerHTML = worstText(ok);
  const blocker = error ? "" : armBlocker(ok);
  const reason = document.querySelector(".signrow .reason");
  if (reason) reason.textContent = error || blocker || busy || (view.kind === "account" ? "Your wallet shows the transaction before it is sent." : "");
  const arm = $("arm") as HTMLButtonElement | null;
  if (arm) arm.disabled = !!(error || blocker || busy);
}

function changeSymbol(): void {
  const symbol = ($("symbol") as HTMLSelectElement).value;
  const l = leg(symbol);
  if (!l) return;
  const lots = l.lots < 0n ? -l.lots : l.lots;
  const units = lotUnits(l);
  const r = riskFor(symbol);
  const def = r ? defaultPriceLimitBps(r.maxLeverage, r.maintenanceFactorBps) : null;
  draft = {
    ...draft,
    symbol,
    max: String(unitsFromLots(lots, units)),
    min: String(unitsFromLots((lots * 8n + 9n) / 10n, units)),
    limit: ((def ?? 150) / 100).toFixed(2),
  };
  render();
  $("symbol")?.focus();
}

function reviewSignature(): void {
  const { ok } = parseForm();
  if (!ok || armBlocker(ok)) return;
  const p = ok;
  // The expiry shown here is the one signed: computed once.
  const expiresAt = BigInt(expiryUnix(draft.days));
  showDialog(
    `<h2 id="dialogtitle">Confirm rule</h2><p class="bodycopy">Your wallet will ask you to sign one transaction: create the Phoenix permission for a new delegate address, set it for one order until the rule expires, and arm the rule.</p>` +
      pair("Account", `<span class="addr">${esc(view.authority!)}</span>`) +
      pair("Position", `${esc(p.leg.symbol)} ${p.leg.side}`) +
      pair("Fill range", `${fmtUnits(p.minUnits, p.leg.baseLotsDecimals)}–${fmtUnits(p.maxUnits, p.leg.baseLotsDecimals)} ${esc(p.leg.symbol)}`) +
      pair("Trigger", `Below ${ratio(p.thresholdBps / 10_000)}`) +
      pair("Price limit", `${(p.limitBps / 100).toFixed(2)}% ${p.leg.side === "long" ? "below" : "above"} mark`) +
      pair("Expires", utc(Number(expiresAt))) +
      `<ul class="statements">${STATEMENTS(p.leg.symbol).map((s) => `<li>${s}</li>`).join("")}</ul><div class="dialogrow"><button id="cancelDialog" class="lightbtn">Back</button><button id="confirmSign" class="darkbtn">Sign in ${esc(wallet!.name)}</button></div>`,
    "cancelDialog",
  );
  bind("confirmSign", "click", () => {
    ($("dialog") as HTMLDialogElement).close();
    void armRule(p, expiresAt);
  });
}

async function armRule(p: Parsed, expiresAt: bigint): Promise<void> {
  const authority = view.authority!;
  try {
    busy = "Preparing the transaction…";
    render();
    const nonce = BigInt(Date.now());
    const rule = await ruleOnChain(rpcUrl, authority);
    const createPermission = !(await permissionExists(rpcUrl, authority, rule.traderAccount, nonce));
    const lifetime = await getLatestBlockhash(rpcUrl);
    const tx = await buildArmTransaction({
      authority,
      createPermission,
      blockhash: lifetime,
      params: {
        nonce,
        assetId: p.risk!.assetId,
        side: p.leg.side,
        thresholdBps: p.thresholdBps,
        maxBaseLots: p.maxLots,
        minBaseLots: p.minLots,
        maxSlippageBps: p.limitBps,
        expiresAt,
      },
    });
    busy = "Waiting for the wallet…";
    render();
    const signature = await signAndSend(wallet!, tx);
    busy = "Waiting for confirmation…";
    render();
    await confirmSignature(rpcUrl, signature, lifetime.lastValidBlockHeight);
    busy = "";
    if (view.authority !== authority) return;
    chain.events = undefined;
    navigate("activity");
  } catch (e) {
    busy = "";
    render();
    const el = $("error");
    if (el) el.textContent = (e as Error).message;
  }
}

// ---------------------------------------------------------------------------
// Activity

const permLabel = (s: PermissionState | undefined) =>
  s === "granted" ? "Granted · 1 order" : s === "used-up" ? "Used up · 0 of 1 orders left" : s === "revoked" ? "Revoked" : s === "expired" ? "Expired" : s === "none" ? "None" : "Reading…";

function receiptView(e: BoundEvent, symbolDecimals: { symbol: string; decimals: number }, signed: { min: bigint; max: bigint } | null): string {
  if (e.log.kind !== "trip") return "";
  const t = e.log;
  const usd = (q: bigint) => quoteLotsToUsd(q);
  const before = { ec: usd(t.before.ecQuoteLots), mm: usd(t.before.mmQuoteLots) };
  const after = { ec: usd(t.after.ecQuoteLots), mm: usd(t.after.mmQuoteLots) };
  const lots = (n: bigint) => `${n.toString()} lots${symbolDecimals.decimals ? ` (${fmtUnits(unitsFromLots(n, { tickSize: 1, baseLotsDecimals: symbolDecimals.decimals }), symbolDecimals.decimals)} ${esc(symbolDecimals.symbol)})` : ""}`;
  const fill = (t.before.baseLots < 0n ? -t.before.baseLots : t.before.baseLots) - (t.after.baseLots < 0n ? -t.after.baseLots : t.after.baseLots);
  return `<section class="panel receipt"><div class="caption muted">Execution receipt · Rule used</div><h2 style="margin-top:8px">Reduced ${esc(symbolDecimals.symbol)} by ${lots(fill)}</h2><div class="receiptvals"><div><small>Before</small><b>${ratio(before.ec / before.mm)}</b></div><div><small>After</small><b>${ratio(after.ec / after.mm)}</b></div></div>${pair("Actual fill / signed range", `${fill} / ${signed ? `${signed.min}–${signed.max}` : "—"} lots`)}${pair("Position", `${t.before.baseLots} → ${t.after.baseLots} lots`)}${pair("Effective collateral", `${money(before.ec)} → ${money(after.ec)}`)}${pair("Maintenance margin", `${money(before.mm)} → ${money(after.mm)}`)}${pair("Dollar buffer", `${money(before.ec - before.mm)} → ${money(after.ec - after.mm)}`)}${pair("Transaction", `<a class="txlink" href="${explorer(e.signature)}" target="_blank" rel="noopener">${short(e.signature)}</a>${e.blockTime ? " · " + utc(e.blockTime) : ""}`)}</section>`;
}

function eventRow(row: LogRow): string {
  const e = row.event;
  const l = e.log;
  const name = e.failed
    ? row.label
    : l.kind === "arm"
      ? "Rule armed"
      : l.kind === "trip"
        ? "Position reduced"
        : l.kind === "disarm"
          ? "Rule disarmed, permission revoked"
          : e.instruction === "arm"
            ? "Rule armed"
            : e.instruction === "trip"
              ? "Position reduced"
              : "Rule disarmed";
  const detail =
    l.kind === "arm"
      ? `Asset ${l.assetId} ${l.side}, below ${ratio(l.thresholdBps / 10_000)}, ${l.minBaseLots}–${l.maxBaseLots} lots, price limit ${(l.maxSlippageBps / 100).toFixed(2)}%, expires ${utc(Number(l.expiresAt))}.`
      : l.kind === "trip"
        ? `${l.before.baseLots} → ${l.after.baseLots} lots. Buffer ${ratio(Number(l.before.ecQuoteLots) / Number(l.before.mmQuoteLots))} → ${ratio(Number(l.after.ecQuoteLots) / Number(l.after.mmQuoteLots))}, recorded at execution.`
        : l.kind === "refused"
          ? `${esc(l.reason)} (error ${l.code}).`
          : l.kind === "disarm"
            ? "Rule account closed."
            : "";
  const earlier = row.earlier ? `<small class="tag">Earlier arming${e.arming !== null ? ` · nonce ${e.arming}` : ""}</small>` : "";
  return `<div class="event${e.failed ? " failed" : ""}"><i></i><div><b>${name}</b>${earlier}<small>${detail}</small><small class="mono"><a class="txlink" href="${explorer(e.signature)}" target="_blank" rel="noopener">${short(e.signature)}</a>${e.blockTime ? " · " + utc(e.blockTime) : ""}</small></div></div>`;
}

const RULE_LABEL = { armed: "Armed", tripped: "Tripped", expired: "Expired", none: "None" } as const;

function activityPage(): string {
  if (view.kind === "demo")
    return `${heading("Rule activity")}<section class="panel"><div class="phead">${icon("doc")}<h2>No rule armed</h2></div><p class="bodycopy">This is the sample account. Load your own account to see its rule, its Phoenix permission and confirmed receipts from chain.</p><div class="actionlist"><button class="darkbtn" id="openaccount">Open account ${icon("arrow")}</button></div></section>${footer()}`;
  if (chain.events === undefined && !chain.loadingActivity) queueMicrotask(() => void loadActivity());
  const r = chain.rule && chain.rule !== "error" ? chain.rule : null;
  const rr = r?.rule ?? null;
  const events = Array.isArray(chain.events) ? chain.events : [];
  const state = ruleView(rr, nowSec());
  const receipt = currentReceipt(events, rr);
  const market = view.legs.find((l) => l.assetId === rr?.assetId);
  const symbol = market?.symbol ?? (rr?.assetId === 0 ? "SOL" : rr?.assetId === 1 ? "BTC" : rr?.assetId === 2 ? "ETH" : "");
  const signed = rr ? { min: rr.minBaseLots, max: rr.maxBaseLots } : null;
  const ruleState = chain.loadingActivity && !r ? "Reading…" : RULE_LABEL[state];
  const now = evaluate(view.account, view.scenarios[0]!, 0).buffer;
  let main = "";
  if (receipt && state !== "armed") main = receiptView(receipt, { symbol, decimals: market?.baseLotsDecimals ?? 0 }, signed);
  else if (rr) {
    const head = state === "armed" ? "Rule armed" : state === "expired" ? "Rule expired" : "Rule tripped";
    const expiredNote = state === "expired" ? `<p class="bodycopy">This rule is past its expiry: it can no longer trip, and arming a new rule replaces it.</p><div class="actionlist"><button class="darkbtn" data-nav="rule">Arm a new rule ${icon("arrow")}</button></div>` : "";
    main = `<section class="summary"><div class="state">${head}</div><p class="phrase">If the buffer falls below <b>${ratio(rr.thresholdBps / 10_000)}</b>, ${rr.side === "long" ? "sell" : "buy back"} up to <b>${rr.maxBaseLots} lots ${esc(symbol)}</b>. Once.</p>${pair("Account buffer now", ratio(now))}${pair("Minimum fill", `${rr.minBaseLots} lots`)}${pair("Price limit", `${(rr.maxSlippageBps / 100).toFixed(2)}%`)}${pair("Expires", utc(Number(rr.expiresAt)))}${expiredNote}</section>`;
  } else
    main = `<section class="panel"><div class="phead">${icon("doc")}<h2>No rule armed</h2></div><p class="bodycopy">There is no Breaker rule for this account on chain.</p><div class="actionlist"><button class="darkbtn" data-nav="rule">Configure rule ${icon("arrow")}</button></div></section>`;
  const owner = !wallet ? "none" : wallet.account.address !== view.authority ? "other" : "owner";
  const walletGate = owner === "none" ? `<button class="lightbtn" id="connect">Connect wallet</button>` : owner === "other" ? `<span class="reason">The connected wallet does not own this account.</span>` : "";
  const revokeBlock = rr
    ? owner === "owner"
      ? `<button class="lightbtn" id="revoke" ${busy ? "disabled" : ""}>Disarm and revoke</button>`
      : walletGate
    : chain.leftover != null
      ? `<p class="bodycopy">Rule disarmed, permission still granted (arming nonce ${chain.leftover}).</p>${owner === "owner" ? `<button class="lightbtn" id="revokeleft" ${busy ? "disabled" : ""}>Revoke permission</button>` : walletGate}`
      : "";
  const permText = !rr && chain.leftover != null ? "Granted · rule disarmed" : permLabel(chain.permission);
  const last = lastExecution(events, rr);
  const lastExec = last
    ? `<a class="txlink" href="${explorer(last.event.signature)}" target="_blank" rel="noopener">${last.event.blockTime ? utc(last.event.blockTime) : short(last.event.signature)}</a>${last.earlier ? " · earlier arming" : ""}`
    : chain.loadingActivity
      ? "Reading…"
      : "None";
  const keeper = `<div class="sectionhead"><h2>Keeper</h2></div>${pair("Last observed", "Not available: the keeper is not running yet")}${pair("Last confirmed execution", lastExec)}`;
  const authority = `<div class="sectionhead"><h2>Permission</h2><span class="stand">${permText}</span></div><div class="btnrow">${revokeBlock}</div><p class="reason" style="margin-top:6px">${esc(busy)}</p><div id="error" class="error" role="status">${esc(revokeNotice)}</div>`;
  const log =
    chain.events === "error"
      ? '<p class="bodycopy">Could not read the activity from chain.</p>'
      : chain.loadingActivity && events.length === 0
        ? '<p class="loading">Reading confirmed transactions…</p>'
        : events.length === 0
          ? '<p class="bodycopy">No confirmed Breaker transactions for this account.</p>'
          : logEntries(events, rr).map(eventRow).join("");
  const showAfter = receipt && state !== "armed" && receipt.log.kind === "trip";
  const bufferValue = showAfter && receipt.log.kind === "trip" ? ratio(Number(receipt.log.after.ecQuoteLots) / Number(receipt.log.after.mmQuoteLots)) : ratio(now);
  return `${heading("Rule activity")}${snapshotBar()}<div class="state-line"><div><small>Rule</small><b>${ruleState}</b></div><div><small>${showAfter ? "Buffer after execution" : "Account buffer now"}</small><b>${bufferValue}</b></div><div><small>Phoenix permission</small><b>${permText}</b></div></div><div class="split"><div>${main}${authority}${keeper}</div><section class="panel"><div class="phead">${icon("doc")}<h2>Activity log</h2></div>${log}<p class="note" style="margin-top:10px">Confirmed transactions that call Breaker with this account's rule. Failed ones: the five most recent.</p></section></div>${footer()}`;
}

let revokeNotice = "";

/** SPEC 5 (disarm): read the rule again and build for the nonce found on chain. */
async function revokeRule(): Promise<void> {
  const authority = view.authority;
  const shown = chain.rule && chain.rule !== "error" ? (chain.rule.rule?.nonce ?? null) : null;
  if (!authority || !wallet || wallet.account.address !== authority) return;
  const target = chain;
  const current = () => view.authority === authority && chain === target;
  try {
    busy = "Reading the rule from chain…";
    revokeNotice = "";
    render();
    const fresh = await ruleOnChain(rpcUrl, authority);
    if (!current()) return;
    const d = revokeDecision(shown, fresh.rule);
    if (d.kind !== "revoke") {
      busy = "";
      revokeNotice = d.message;
      chain.rule = fresh;
      chain.events = undefined;
      render();
      return;
    }
    busy = "Waiting for the wallet…";
    render();
    const lifetime = await getLatestBlockhash(rpcUrl);
    const tx = await buildRevokeTransaction({ authority, nonce: d.nonce, blockhash: lifetime });
    const signature = await signAndSend(wallet, tx);
    busy = "Waiting for confirmation…";
    render();
    await confirmSignature(rpcUrl, signature, lifetime.lastValidBlockHeight);
    busy = "";
    if (!current()) return;
    chain.events = undefined;
    render();
  } catch (e) {
    busy = "";
    if (!current()) return;
    revokeNotice = (e as Error).message;
    render();
  }
}

/** SPEC 5 (disarm): no rule left, but an earlier arming's permission is still granted. */
async function revokeLeftover(): Promise<void> {
  const authority = view.authority;
  const nonce = chain.leftover;
  if (!authority || nonce == null || !wallet || wallet.account.address !== authority) return;
  const target = chain;
  const current = () => view.authority === authority && chain === target;
  try {
    busy = "Waiting for the wallet…";
    revokeNotice = "";
    render();
    const lifetime = await getLatestBlockhash(rpcUrl);
    const tx = await buildPermissionRevokeTransaction({ authority, nonce, blockhash: lifetime });
    const signature = await signAndSend(wallet, tx);
    busy = "Waiting for confirmation…";
    render();
    await confirmSignature(rpcUrl, signature, lifetime.lastValidBlockHeight);
    busy = "";
    if (!current()) return;
    chain.events = undefined;
    render();
  } catch (e) {
    busy = "";
    if (!current()) return;
    revokeNotice = (e as Error).message;
    render();
  }
}

// ---------------------------------------------------------------------------
// Dialogs, wallet, rendering

function showDialog(content: string, focusId?: string): void {
  const d = $("dialog") as HTMLDialogElement;
  d.innerHTML = content;
  if (!d.open) d.showModal();
  if (focusId) $(focusId)?.focus();
  bind("cancelDialog", "click", () => d.close());
}

function openAccount(): void {
  showDialog(
    `<h2 id="dialogtitle">Open account</h2><p class="bodycopy">Paste the wallet address that owns a Phoenix cross-margin account. Breaker reads it from the Phoenix API and simulates its margin with Hawkeye; nothing is signed.</p><form id="lookupform"><label for="addr">Phoenix account address</label><input id="addr" class="lookup" autocomplete="off" spellcheck="false" placeholder="Paste a wallet address" value="${view.authority ? esc(view.authority) : ""}"><p id="lookupMsg" class="note" role="status">Read-only</p><div class="dialogrow"><button type="button" id="cancelDialog" class="ghost">Close</button><div class="btnrow"><button type="button" id="example" class="lightbtn">Use sample account</button><button type="submit" class="darkbtn">Load account</button></div></div></form>`,
    "addr",
  );
  bind("lookupform", "submit", (e) => {
    e.preventDefault();
    const value = ($("addr") as HTMLInputElement).value.trim();
    if (!isAddress(value)) {
      $("lookupMsg")!.textContent = "That is not a Solana address.";
      return;
    }
    ($("dialog") as HTMLDialogElement).close();
    page = "stress";
    void loadAccount(value);
  });
  bind("example", "click", () => {
    ($("dialog") as HTMLDialogElement).close();
    useSample();
  });
}

function useSample(): void {
  view = demoView();
  scenarioId = view.scenarios[0]!.id;
  shock = 0;
  ruleLine = false;
  draft = demoDraft();
  chain = {};
  pageError = "";
  const url = new URL(location.href);
  url.searchParams.delete("account");
  history.replaceState(null, "", url);
  navigate("stress");
}

async function connect(): Promise<void> {
  const list = solanaWallets();
  if (list.length === 0) {
    const el = $("error");
    if (el) el.textContent = "No Solana wallet that supports the Wallet Standard was found in this browser.";
    return;
  }
  const pick = async (i: number) => {
    try {
      wallet = await connectWallet(list[i]!, view.authority);
      render();
    } catch (e) {
      const el = $("error");
      if (el) el.textContent = (e as Error).message;
    }
  };
  if (list.length === 1) return pick(0);
  showDialog(
    `<h2 id="dialogtitle">Connect wallet</h2><div class="actionlist">${list.map((w, i) => `<button class="lightbtn" data-wallet="${i}">${esc(w.name)}</button>`).join("")}</div><div class="dialogrow"><button id="cancelDialog" class="ghost">Close</button></div>`,
    "cancelDialog",
  );
  document.querySelectorAll<HTMLButtonElement>("[data-wallet]").forEach((b) =>
    b.addEventListener("click", () => {
      ($("dialog") as HTMLDialogElement).close();
      void pick(Number(b.dataset.wallet));
    }),
  );
}

function bind(id: string, name: string, fn: (e: Event) => void): void {
  $(id)?.addEventListener(name, fn);
}

function navigate(p: Page): void {
  page = p;
  const url = new URL(location.href);
  url.hash = p === "stress" ? "" : p;
  history.replaceState(null, "", url);
  render();
  window.scrollTo(0, 0);
}

function envLabel(): string {
  if (wallet) return `Wallet ${short(wallet.account.address)}`;
  return view.kind === "demo" ? "Sample account · simulated" : "Mainnet · read-only";
}

function render(): void {
  document.querySelectorAll<HTMLElement>("nav .tab").forEach((t) => {
    if (t.dataset.nav === page) t.setAttribute("aria-current", "page");
    else t.removeAttribute("aria-current");
  });
  $("envlabel")!.textContent = envLabel();
  $("main")!.innerHTML = page === "stress" ? stress() : page === "rule" ? rule() : activityPage();
  document.title = "Breaker — " + (page === "stress" ? "Stress test" : page === "rule" ? "Rule" : "Activity");
  bind("accountlink", "click", openAccount);
  bind("openaccount", "click", openAccount);
  bind("refresh", "click", () => view.authority && void loadAccount(view.authority));
  bind("connect", "click", () => void connect());
  if (page === "stress") {
    refreshRisk();
    bind("shock", "input", (e) => {
      shock = Number((e.target as HTMLInputElement).value);
      refreshRisk();
    });
    bind("mode", "change", (e) => {
      scenarioId = (e.target as HTMLSelectElement).value;
      refreshRisk();
    });
  }
  if (page === "rule" && $("ruleform")) {
    bind("symbol", "change", changeSymbol);
    bind("ruleform", "input", (e) => {
      if ((e.target as HTMLElement).id !== "symbol") readForm();
    });
    bind("days", "change", readForm);
    bind("ruleform", "submit", (e) => {
      e.preventDefault();
      reviewSignature();
    });
    bind("arm", "click", reviewSignature);
  }
  if (page === "activity") {
    bind("revoke", "click", () => void revokeRule());
    bind("revokeleft", "click", () => void revokeLeftover());
  }
}

function boot(): void {
  $("brandmark")!.innerHTML = markSvg;
  initWallets();
  document.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const t = target.closest<HTMLElement>("[data-nav]");
    if (t) navigate(t.dataset.nav as Page);
  });
  document.addEventListener("change", (e) => {
    if ((e.target as HTMLElement).id === "ruletoggle") {
      ruleLine = (e.target as HTMLInputElement).checked;
      refreshRisk();
    }
  });
  window.addEventListener("resize", () => {
    if (page === "stress" && $("chart")) $("chart")!.innerHTML = chart();
  });
  setInterval(() => {
    if (view.kind === "account" && page !== "stress" && snapshotStale() && !document.querySelector(".snapshot.warn")) render();
  }, 15_000);
  const hash = location.hash.slice(1);
  page = hash === "rule" || hash === "activity" ? hash : "stress";
  const account = new URL(location.href).searchParams.get("account");
  render();
  if (account) void loadAccount(account);
}

boot();
