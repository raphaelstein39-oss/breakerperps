// Breaker web app (SPEC.md section 8). Layout, colours, type and copy follow
// design/Breaker-Vorschau-v2.html; where they differ, SPEC.md wins.

import "./styles.css";
import markSvg from "./assets/breaker-mark.svg?raw";
import { isAddress } from "@solana/kit";
import { permissionState, type PermissionState } from "../../packages/core/src/permission-state";
import { defaultPriceLimitBps, highestAcceptedBps, slippageWithinCap } from "../../packages/core/src/cap";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { accountScenarios, axisTop, openingScenario, scenarioEffect, sliderMax as sliderMaxFor } from "../../packages/core/src/scenarios";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { evaluate, tripPoint, withRule, worstAccepted, type Scenario, type StressAccount } from "../../packages/core/src/stress";
import { lotsFromUnits, quoteLotsToUsd, unitsFromLots } from "../../packages/core/src/units";
import { legsFromTraderState, traderIdentity, type Leg, type MarketInfo } from "./account";
import { badge, clampShock, DEMO_OPENING_SHOCK, DEMO_SLIDER_MAX, demoLegs, moveLabel, movesLine, scenarioSlider, stopRows, stopSentence, triggerChip, type StopRow } from "./stress-view";
import { compareSeries, compareSteps, nvdaAtStop } from "./compare-view";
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

type Page = "stress" | "compare" | "rule" | "activity";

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
let shock = DEMO_OPENING_SHOCK;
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
  return { kind: "demo", account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, sliderMax: DEMO_SLIDER_MAX };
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

function heading(name: string, action = "", lede = ""): string {
  return `<div class="heading"><div><div class="trail">Phoenix <span>/</span> <button class="accountlink" id="accountlink">${accountLabel()}</button></div><h1>${name}</h1>${lede ? `<p class="lede">${esc(lede)}</p>` : ""}</div>${action}</div>`;
}

function footer(): string {
  const text =
    view.kind === "demo"
      ? "Fixed sample, the reference scenario of SPEC.md section 10: 350 NVDA and 400 SOL long, 5,900 USDC collateral, stops at SOL −8.0% and NVDA −5.0%. The model holds positions fixed and moves effective collateral and maintenance margin linearly with price, even beyond liquidation. The rule line checks the trigger in SOL steps of 0.1 percentage points and assumes one sale at 99.8% of the mark plus the 0.035% taker fee. A stop reaching its level does not establish a fill. No network requests."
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
// Chart: one SVG renderer for the stress test and the comparison. The SVG is
// drawn at its container's width, so 12 units are 12 px on every screen.

interface Pt {
  s: number;
  b: number;
}
interface ChartSpec {
  max: number;
  top: number;
  cut: string;
  lines: { pts: Pt[]; cls: string }[];
  area?: Pt[];
  hlines: { v: number; cls: string; label: string; lcls: string; left?: boolean }[];
  vline?: { s: number; label: string };
  dots: { s: number; b: number; cls: string }[];
  pill?: { s: number; text: string };
  xTick: (v: number) => string;
  xLabel: string;
  aria: string;
}

function drawChart(el: HTMLElement | null, c: ChartSpec): void {
  if (!el) return;
  const W = Math.max(260, Math.round(el.clientWidth || 600));
  const H = W < 520 ? 220 : 250;
  const L = 34, R = W - 6, T = 30, B = H - 44;
  const x = (v: number) => L + ((R - L) * v) / c.max;
  const y = (v: number) => T + ((B - T) * (c.top - Math.max(0, Math.min(c.top, v)))) / c.top;
  const d = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.s).toFixed(1)} ${y(p.b).toFixed(1)}`).join(" ");
  const text = (xx: number, yy: number, str: string, cls: string, anchor = "start") => `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" text-anchor="${anchor}" class="${cls}">${str}</text>`;
  const step = c.top <= 4 ? 1 : c.top <= 8 ? 2 : 3;
  let svg = "";
  for (let v = 0; v <= c.top - 0.3; v += step) svg += `<path d="M${L} ${y(v)}H${R}" class="grid"/>${text(L - 6, y(v) + 4, v + "×", "ax", "end")}`;
  if (c.area && c.area.length > 1) svg += `<path d="${d(c.area)} L${x(c.area.at(-1)!.s)} ${B} L${x(0)} ${B}Z" class="wash"/>`;
  for (const h of c.hlines) svg += `<path d="M${L} ${y(h.v)}H${R}" class="${h.cls}"/>${h.left ? text(L + 4, y(h.v) + 16, h.label, h.lcls) : text(R - 2, y(h.v) - 6, h.label, h.lcls, "end")}`;
  if (c.vline) svg += `<path d="M${x(c.vline.s)} ${T - 6}V${B}" class="l-mark"/>${text(x(c.vline.s), T - 12, c.vline.label, "t-on", x(c.vline.s) > W * 0.6 ? "end" : "middle")}`;
  for (const l of c.lines) if (l.pts.length > 1) svg += `<path d="${d(l.pts)}" class="${l.cls}"/>`;
  for (const p of c.dots) svg += `<circle cx="${x(p.s).toFixed(1)}" cy="${y(p.b).toFixed(1)}" r="5.5" class="dot ${p.cls}"/>`;
  if (c.pill) {
    const px = Math.max(L + 28, Math.min(R - 28, x(c.pill.s)));
    svg += `<rect x="${px - 28}" y="2" width="56" height="20" rx="4" class="t-bg"/>${text(px, 16, c.pill.text, "t-on", "middle")}`;
  }
  if (c.cut) svg += text(L + 4, T + 14, c.cut, "t-on");
  const ticks = [0, c.max / 3, (2 * c.max) / 3, c.max];
  svg += ticks.map((v, i) => text(x(v), B + 18, c.xTick(v), "ax", i === 0 ? "start" : i === 3 ? "end" : "middle")).join("");
  svg += text(R, H - 4, c.xLabel, "ax", "end");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(c.aria)}">${svg}</svg>`;
}

const sample = (max: number, f: (s: number) => number, from = 0, to = max, n = 120): Pt[] => {
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n;
    pts.push({ s, b: f(s) });
  }
  return pts;
};

// ---------------------------------------------------------------------------
// Stress test

const sliderEnd = () => scenarioSlider(view.account, scenario(), view.kind === "demo");
const primaryFactor = () => scenario().factors[scenario().primary] ?? 1;
const ruleOpts = () => (view.kind === "demo" ? DEMO_RULE_OPTIONS : {});

/** The rule the chart and chip refer to: the armed rule on chain if there is one, else the draft. */
function triggerPhase(): { phase: "proposed" | "armed"; threshold: number } {
  const r = chain.rule && chain.rule !== "error" ? chain.rule.rule : null;
  if (r && ruleView(r, nowSec()) === "armed") return { phase: "armed", threshold: r.thresholdBps / 10_000 };
  return { phase: "proposed", threshold: threshold() };
}

function stress(): string {
  const max = sliderEnd();
  const demo = view.kind === "demo";
  const start = evaluate(view.account, scenario(), 0).buffer;
  return (
    heading("Account stress test", "", "Your positions share one pool of collateral. Together, their losses can put your account at risk before either stop is reached.") +
    snapshotBar() +
    `<section class="hero" aria-label="Account buffer"><div class="heroleft"><div class="caption">Account buffer${demo ? " · simulated" : ""}</div><div class="readings"><div class="reading"><b>${ratio(start)}</b><small>Starting${demo ? "" : " · Hawkeye"}</small></div><span class="to" aria-hidden="true">→</span><div class="reading"><b id="b1"></b><small>In this scenario</small></div></div><p class="verdict" id="verdict"></p><p class="chip" id="chip"></p><p class="effect" id="effect"></p><p class="effect" id="ruleout" role="status"></p></div><div class="plotblock"><div class="caption" style="margin-bottom:6px">Buffer vs. market move</div><div id="chart"></div></div></section>` +
    `<section class="control"><div class="controlleft"><span class="controlicon">${icon("sliders")}</span><div><label class="sr" for="mode">Scenario</label><select id="mode">${view.scenarios.map((s) => `<option value="${esc(s.id)}" ${s.id === scenarioId ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select><p class="moves" id="moves"></p></div></div><div><div class="rangehead"><label for="shock" id="rangelabel"></label><output id="out" for="shock"></output></div><input id="shock" class="range" type="range" min="0" max="${max}" step=".1" value="${shock}"><div class="rangeends"><span>0%</span><span>${moveLabel(primaryFactor() * max)}</span></div></div></section>` +
    `<div class="actions"><div class="btnrow">${demo ? `<button class="darkbtn" data-nav="compare">Compare with and without Breaker ${icon("arrow")}</button>` : ""}<button class="lightbtn" id="ruletoggle" aria-pressed="${ruleLine}">${ruleLine ? "Hide the rule’s effect" : "Show the rule’s effect"}</button></div><button class="${demo ? "lightbtn" : "darkbtn"}" data-nav="rule">${demo ? "Preview a one-time reduction" : "Preview a rule"}</button></div>` +
    `<section><div class="sectionhead"><h2>Position stops</h2><p class="stand" id="stopcount"></p></div><div class="tablewrap" role="table" aria-label="Position stops"><div class="row thead" role="row"><div role="columnheader">Position</div><div class="mark" role="columnheader">Starting mark</div><div role="columnheader">Scenario price</div><div role="columnheader">Stop level</div><div role="columnheader">Stop status</div></div><div id="rows" role="rowgroup"></div></div></section>` +
    `<details class="metrics"><summary>Margin breakdown</summary><dl id="margins"></dl></details>` +
    footer()
  );
}

function stopRowHtml(r: StopRow): string {
  return `<div class="row" role="row"><div class="asset" role="cell">${badge(r.symbol)}<span><strong>${esc(r.symbol)}</strong><small>${r.side === "long" ? "Long" : "Short"} · ${fmtUnits(r.units, r.decimals)}</small></span></div><div class="mark" role="cell">${dollar(r.mark)}</div><div class="cell-move" role="cell"><b>${dollar(r.price)}</b> <span class="note">${r.move}</span></div><div class="cell-stop" role="cell">${r.stopPrice === null ? "None" : `${dollar(r.stopPrice)} · ${r.stopMove}`}</div><div role="cell"><span class="status ${r.reached ? "hit" : ""}">${icon(r.reached ? "warn" : "pause")}${r.status}</span></div></div>`;
}

function refreshStress(): void {
  if (!$("b1")) return;
  const sc = scenario(), acct = view.account, max = sliderEnd();
  const now = evaluate(acct, sc, shock);
  const start = evaluate(acct, sc, 0).buffer;
  const { phase, threshold: t } = triggerPhase();
  $("b1")!.textContent = ratio(now.buffer);
  const rows = stopRows(view.legs, sc, shock);
  $("verdict")!.textContent = stopSentence(rows);
  const chip = triggerChip(now.buffer, t, phase);
  $("chip")!.className = `chip ${chip.tone}`;
  $("chip")!.innerHTML = icon(chip.tone === "with" ? "check" : "warn") + esc(chip.text);
  $("effect")!.textContent = scenarioEffect(acct, sc);
  const sketch = ruleLine ? ruleSketch() : null;
  const tp = sketch ? tripPoint(acct, sc, sketch, ruleOpts().step) : null;
  const q = sketch && tp !== null ? withRule(acct, sc, shock, sketch, tp, ruleOpts()) : null;
  $("ruleout")!.textContent = !ruleLine
    ? ""
    : !sketch
      ? "With the rule: no position the rule can reduce."
      : q
        ? `With the rule: ${ratio(q.buffer)}, after selling ${fmtUnits(q.soldUnits, leg(sketch.symbol)?.baseLotsDecimals ?? 4)} ${sketch.symbol} at ${sc.primary} ${moveLabel(primaryFactor() * q.tripAt)} (simulated).`
        : tp === null
          ? "With the rule: the buffer does not fall below the trigger in this scenario."
          : `With the rule: trips at ${sc.primary} ${moveLabel(primaryFactor() * tp)}; not reached at this point.`;
  $("moves")!.textContent = movesLine(view.legs, sc, shock);
  $("rangelabel")!.textContent = `${sc.primary} price move`;
  $("out")!.textContent = moveLabel(primaryFactor() * shock);
  ($("shock") as HTMLInputElement).setAttribute("aria-valuetext", `${sc.primary} ${moveLabel(primaryFactor() * shock)}, buffer ${ratio(now.buffer)}`);
  const axis = axisTop(start, t);
  const base = (s: number) => evaluate(acct, sc, s).buffer;
  const lines = [{ pts: sample(max, base), cls: "l-future" }, { pts: sample(max, base, 0, shock, 60), cls: "l-base" }];
  if (sketch && tp !== null && tp < max) {
    const after = (s: number) => withRule(acct, sc, s, sketch, tp, ruleOpts())!.buffer;
    lines.push({ pts: [{ s: tp, b: base(tp) }, ...sample(max, after, tp, max, 60)], cls: "l-with" });
  }
  drawChart($("chart"), {
    max,
    top: axis.top,
    cut: axis.cut ? `Starting buffer ${ratio(start)} · cut off above 12×` : "",
    lines,
    area: sample(max, base, 0, shock, 60),
    hlines: [
      { v: t, cls: "l-trigger", label: `${phase === "armed" ? "Armed" : "Proposed"} trigger ${ratio(t)}`, lcls: "t-trigger" },
      { v: 1, cls: "l-liq", label: "Liquidation 1.00×", lcls: "t-liq" },
    ],
    dots: [{ s: shock, b: now.buffer, cls: "" }, ...(q ? [{ s: shock, b: q.buffer, cls: "with" }] : [])],
    pill: { s: shock, text: moveLabel(primaryFactor() * shock) },
    xTick: (v) => moveLabel(primaryFactor() * v),
    xLabel: view.kind === "demo" && sc.id === "paired" ? "SOL price move · NVDA moves 5/7 as far" : `${sc.primary} price move`,
    aria: `Simulated account buffer as ${sc.label.toLowerCase()}; at ${moveLabel(primaryFactor() * shock)} the buffer is ${ratio(now.buffer)}`,
  });
  $("rows")!.innerHTML = rows.map(stopRowHtml).join("");
  const withStops = rows.filter((r) => r.stopPrice !== null);
  $("stopcount")!.textContent = withStops.length ? `${withStops.filter((r) => r.reached).length} of ${withStops.length} stop levels reached` : "No stops in the account data";
  const sim = shock > 0 || view.kind === "demo" ? " (simulated)" : " (Hawkeye)";
  $("margins")!.innerHTML = [
    ["Effective collateral", money(now.ec)],
    ["Maintenance margin", money(now.mm)],
    ["Dollar buffer", money(now.ec - now.mm)],
  ]
    .map(([k, v]) => `<div class="pair"><dt>${k}${sim}</dt><dd>${v}</dd></div>`)
    .join("");
}

// ---------------------------------------------------------------------------
// Guided comparison (sample account only)

type Step = "start" | "sale" | "outcome";
let compareStep: Step = "outcome";
let nvdaTest = false;

function stopCards(rows: StopRow[]): string {
  return rows
    .map((r) => `<div class="stopcard"><b>${esc(r.symbol)}</b> <span>Move <b>${r.move}</b> · Stop <b>${r.stopMove}</b></span> <span class="status ${r.reached ? "hit" : ""}">${r.status}</span></div>`)
    .join("");
}

function compare(): string {
  const steps = compareSteps();
  const st = steps.find((s) => s.id === compareStep)!;
  const test = nvdaTest ? nvdaAtStop() : null;
  const reading = (label: string, side: { value: string; text: string }, cls: string) =>
    `<div class="reading ${cls}"><small>${label}</small><b>${side.value}</b><small>${side.text}</small></div>`;
  return (
    heading("With and without Breaker", "", "The same price path, with and without a one-time sale of 200 SOL.") +
    `<div class="steps" role="group" aria-label="Comparison step">${steps.map((s) => `<button data-step="${s.id}" aria-pressed="${s.id === compareStep}">${s.label}</button>`).join("")}</div>` +
    `<div class="cmp">` +
    `<div class="cmp-ctx"><p class="context">${esc(st.context)} · simulated</p><h2>${esc(st.heading)}</h2></div>` +
    `<section class="hero compare" aria-label="Account buffer with and without Breaker"><div class="heroleft"><div class="caption">Account buffer</div><div class="readings">${reading("Without Breaker", st.without, "")}${reading("With Breaker", st.with, "with")}</div><p class="effect">Higher is safer. Liquidation threshold 1.00×.</p></div><div class="plotblock"><div class="legend"><span><i></i>With Breaker</span><span><i class="without"></i>Without Breaker</span></div><div id="cchart"></div></div></section>` +
    `<div class="cmp-stops"><h3 class="sr">Which stop is reached?</h3><div class="stopcards">${stopCards(test ? test.stops : st.stops)}</div></div>` +
    `<details class="chartbox"><summary>See how the buffer changes</summary><div class="hero chartpanel"><div class="legend"><span><i></i>With Breaker</span><span><i class="without"></i>Without Breaker</span></div><div id="cchart2"></div></div></details>` +
    `<div class="cmp-text outcome"><p>${esc(test ? test.sentence : st.sentence)}</p>${st.calc && !test ? `<p class="calc">${esc(st.calc)}</p>` : ""}</div>` +
    `<div class="cmp-more"><div class="actions"><button class="lightbtn" id="nvdatest" aria-pressed="${nvdaTest}">${nvdaTest ? "Back to the comparison path" : "Test NVDA at its stop"}</button><div class="btnrow"><button class="lightbtn" data-nav="stress">Back to stress test</button><button class="darkbtn" data-nav="rule">Preview a rule ${icon("arrow")}</button></div></div>` +
    `<details class="foot-details"><summary>Simulation assumptions</summary><p class="note">Fixed sample (SPEC.md section 10): 350 NVDA at $150.84 and 400 SOL at $72.07 long, 5,900 USDC collateral, maintenance rates 2.5% and 2%. Both markets fall, NVDA by 5/7 of SOL's move. The trigger is checked in SOL steps of 0.1 percentage points; the one sale fills at 99.8% of the mark plus the 0.035% taker fee. Positions are otherwise held fixed. Stop levels are shown as reached or not; the model does not simulate stop fills. No network requests.</p></details></div>` +
    `</div>`
  );
}

function refreshCompare(): void {
  const st = compareSteps().find((s) => s.id === compareStep)!;
  const series = compareSeries(st.sol);
  const end = compareSteps()[2]!.sol;
  const spec: ChartSpec = {
    max: end,
    top: 3.45,
    cut: "",
    lines: [
      { pts: series.without, cls: "l-without" },
      { pts: series.withRule, cls: "l-with" },
    ],
    hlines: [
      { v: DEMO_RULE.threshold, cls: "l-trigger", label: `Trigger ${ratio(DEMO_RULE.threshold)}`, lcls: "t-trigger" },
      { v: 1, cls: "l-liq", label: "Liquidation 1.00×", lcls: "t-liq", left: true },
    ],
    vline: st.sol >= series.saleAt ? { s: series.saleAt, label: "Sold 200 of 400 SOL" } : undefined,
    dots: st.sol > 0 ? [{ ...series.without.at(-1)!, cls: "without" }, { ...series.withRule.at(-1)!, cls: "with" }] : [{ s: 0, b: series.withRule[0]!.b, cls: "" }],
    xTick: (v) => moveLabel(v),
    xLabel: "SOL price move · NVDA moves 5/7 as far",
    aria: `Buffer with and without Breaker up to ${st.context}: without ${st.without.value}, with ${st.with.value}`,
  };
  drawChart($("cchart"), spec);
  const box = document.querySelector<HTMLDetailsElement>("details.chartbox");
  if (box?.open) drawChart($("cchart2"), spec);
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
  shock = DEMO_OPENING_SHOCK;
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
  page = p === "compare" && view.kind !== "demo" ? "stress" : p;
  const url = new URL(location.href);
  url.hash = page === "stress" ? "" : page;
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
    if (t.dataset.nav === (page === "compare" ? "stress" : page)) t.setAttribute("aria-current", "page");
    else t.removeAttribute("aria-current");
  });
  $("envlabel")!.textContent = envLabel();
  $("main")!.innerHTML = page === "stress" ? stress() : page === "compare" ? compare() : page === "rule" ? rule() : activityPage();
  document.title = "Breaker — " + (page === "stress" ? "Stress test" : page === "compare" ? "With and without Breaker" : page === "rule" ? "Rule" : "Activity");
  bind("accountlink", "click", openAccount);
  bind("openaccount", "click", openAccount);
  bind("refresh", "click", () => view.authority && void loadAccount(view.authority));
  bind("connect", "click", () => void connect());
  if (page === "stress") {
    refreshStress();
    bind("shock", "input", (e) => {
      shock = Number((e.target as HTMLInputElement).value);
      refreshStress();
    });
    bind("mode", "change", (e) => {
      scenarioId = (e.target as HTMLSelectElement).value;
      // Each scenario has its own range; keep the move inside it (SPEC 8.1).
      shock = clampShock(shock, sliderEnd());
      render();
      $("mode")?.focus();
    });
    bind("ruletoggle", "click", () => {
      ruleLine = !ruleLine;
      render();
      $("ruletoggle")?.focus();
    });
  }
  if (page === "compare") {
    refreshCompare();
    document.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((b) =>
      b.addEventListener("click", () => {
        compareStep = b.dataset.step as Step;
        nvdaTest = false;
        render();
        document.querySelector<HTMLButtonElement>(`[data-step="${compareStep}"]`)?.focus();
      }),
    );
    bind("nvdatest", "click", () => {
      nvdaTest = !nvdaTest;
      render();
      $("nvdatest")?.focus();
    });
    document.querySelector("details.chartbox")?.addEventListener("toggle", refreshCompare);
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
  window.addEventListener("resize", () => {
    if (page === "stress") refreshStress();
    if (page === "compare") refreshCompare();
  });
  setInterval(() => {
    if (view.kind === "account" && page !== "stress" && snapshotStale() && !document.querySelector(".snapshot.warn")) render();
  }, 15_000);
  const hash = location.hash.slice(1);
  page = hash === "rule" || hash === "activity" || hash === "compare" ? hash : "stress";
  const account = new URL(location.href).searchParams.get("account");
  render();
  if (account) void loadAccount(account);
}

boot();
