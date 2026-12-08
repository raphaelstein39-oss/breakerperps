// Breaker web app (SPEC.md section 8). Layout, colours, type and copy follow
// design/Breaker-Claude-Design-Handoff.md (Moss Light) and design/moss/;
// where they differ, SPEC.md wins (design/moss/README.md lists the differences).

import { configErrorText } from "./error-text";
import "./styles.css";
import markSvg from "./assets/breaker-mark.svg?raw";
import { isAddress } from "@solana/kit";
import { slippageWithinCap } from "../../packages/core/src/cap";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { openingScenario } from "../../packages/core/src/scenarios";
import { accountModel } from "./account-model";
import { noPositionHtml } from "./no-position";
import { evaluate, worstAccepted, type Scenario, type StressAccount } from "../../packages/core/src/stress";
import { lotsFromUnits, unitsFromLots } from "../../packages/core/src/units";
import { legsFromTraderState, traderIdentity, type Leg, type MarketInfo } from "./account";
import { clampShock, DEMO_OPENING_SHOCK, DEMO_SLIDER_MAX, demoLegs, moveLabel, scenarioSlider, type StopRow } from "./stress-view";
import { drawChart, type ChartSpec } from "./chart";
import { refreshStressPage, stressPageHtml, type StressPageInput, OPEN_ACCOUNT, headingHtml } from "./stress-page";
import { howDialogHtml } from "./intro";
import { compareChart, comparePageHtml, type CompareStepId } from "./compare-view";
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
  type MarketRisk,
} from "./chain";
import { appRpcUrl } from "./env";
import { confirmSignature, getLatestBlockhash, simulateTransaction } from "./rpc";
import { simulateThenSign } from "./simulate";
import { hashFor, pageFromHash, type Page } from "./page-address";
import { askWallet, awaitConfirmation, outcomeOf, type SendPhase } from "./send-outcome";
import { buildArmTransaction, buildRevokeTransaction } from "./actions";
import { readActivity } from "./activity";
import { ruleInput } from "./armed-rule";
import { buildPermissionRevokeTransaction } from "./revoke";
import { riskTierText } from "./wording";
import { demoArm, demoArmedState, demoAttempt, demoRevoke, demoStatusLines, type DemoState, newestFirst } from "./demo-activity";
import { deploymentRecord } from "./deployment-record";
import { lotUnits, traderAccountCheck, type Draft, type GateInput, type Parsed, type TraderCheck } from "./rule-form";
import { activityLayoutHtml, localChipHtml } from "./activity-page";
import { breakerLimits, fieldOf, gateInputFor, parseWithField, reviewBlocker, stepThreshold, walletBlocker, type Field } from "./rule-view";
import { connectWallet, initWallets, signAndSend, solanaWallets, type Connected } from "./wallet";
import { connectFailureText, createConnections, createWaitLine, DIALOG_WAITLINE, noWalletLine, noWalletNote, paintWaitLine, type LineState } from "./wallet-wait";

/** H131: the main pointer is a touch screen (a phone or tablet). */
const coarsePointer = (): boolean => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
import { esc, fmtUnits, icon, keep, money, pair, ratio, short, statusLines, ruleAction } from "./html";
import { liveActivityHtml } from "./live-activity";
import { decimalField } from "./decimal";
import { blockerWhileLoading, loadingPageHtml, pageWhenOpening, showsLoading } from "./loading";
import { layoutEvents } from "./events-layout";
import { accountDraft, afterSaleHtml, minFollowingMax, choicesHtml, deploymentRowHtml, deploymentRowsHtml, draftForLeg, limitWhenRisksRead, permissionLinesHtml, refreshedDraft, ruleScaleHtml, whileRisksRead, blockerWhileRisksRead, limitsHtml, ruleHint, ruleScreenHtml, summaryHtml, worstHtml } from "./rule-screen";
import { DEMO_VIDEO_URL, MAINNET_EXECUTION_SIGNATURE, SOURCE_CODE_URL } from "./links";
import { indicatorFor, PAGE_NAMES, pageTitle } from "./shell-text";
import { onAccountShown } from "./account-choice";
import { createLatest, runLoad } from "./load-flow";
import { disarmFlow, revokeLeftoverFlow, type RevokeHooks, type RevokeSteps } from "./revoke-flow";
import { afterTransaction, rereadAfterFailedLoad, applyActivity, armedRuleForAccountPage, blockerWhileRuleRead, gateRule, heldRule, liveParts, onRefresh, ruleReadState, ruleWayFor, rereadsOnAnyPage, startsActivityRead, type Chain } from "./chain-state";

// ---------------------------------------------------------------------------
// State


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
  /** false: Hawkeye could not be read for an account without positions (review H18). */
  marginRead?: boolean;
  traderCheck?: TraderCheck;
  /** Phoenix API markets: symbol and decimals by asset id, also for a market with no open position. */
  markets?: MarketInfo[];
}

// The state read from chain lives in chain-state.ts (Auftrag H36), with what the pages may say from it.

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
/**
 * The fields the trader typed into (SPEC 8.2, REPORT-H4 item 2): no default replaces them, Refresh
 * keeps them; cleared only when another account is loaded.
 */
const typed = new Set<Field>();
let pageError = "";
/** The address being loaded, or null (REPORT-H5 H22). */
let loadingFor: string | null = null;
/** "Arm demo rule" and what followed: a local example, never signed or sent. */
let demoState: DemoState | null = null;

let rpcUrl = "";
try {
  rpcUrl = appRpcUrl(import.meta.env);
} catch (e) {
  pageError = configErrorText(e);
}

// ---------------------------------------------------------------------------
// Helpers

const $ = (id: string) => document.getElementById(id);
const dollar = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number) => (n === 0 ? "0.0%" : "−" + n.toFixed(1) + "%");
const utc = (unix: number) => new Date(unix * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";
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

/** Which load is the newest (load-flow.ts). */
const loads = createLatest();

/** The reads of an account: Phoenix API, Hawkeye, the trader account check. */
async function readAccount(authority: string) {
  if (!isAddress(authority)) throw new Error("That is not a Solana address.");
  if (!rpcUrl) throw new Error("VITE_RPC_URL is not set for this build.");
  const [state, markets] = await Promise.all([fetchTraderState(authority), fetchMarkets()]);
  const { legs, skipped } = legsFromTraderState(state, markets);
  // Review H18: an account without an open position loads too; its rule and receipts stay in reach.
  // With no position at all there is nothing to simulate, so a failed Hawkeye read does not stop
  // the load; the snapshot bar then says the margin was not read.
  const empty = legs.length === 0 && skipped.length === 0;
  const [read, traderCheck] = await Promise.all([
    empty ? hawkeyeMargin(rpcUrl, authority).catch(() => null) : hawkeyeMargin(rpcUrl, authority),
    traderAccountCheck(authority, traderIdentity(state)),
  ]);
  return { state, markets, legs, skipped, read, traderCheck };
}

async function loadAccount(authority: string): Promise<void> {
  await runLoad(
    {
      start: () => {
        // "Refresh": the account on screen is loaded again.
        if (view.kind === "account" && view.authority === authority) onRefresh(chain);
        loadingFor = authority;
        pageError = "";
        render();
      },
      read: () => readAccount(authority),
      apply: (r) => applyAccount(authority, r),
      fail: (message) => {
        pageError = message;
        // H153: a failed "Refresh" keeps the account on screen; its rule is read again so that it does not stay "being read".
        if (rereadAfterFailedLoad(view.kind === "account" ? (view.authority ?? null) : null, authority, chain)) void loadChain();
      },
      end: () => {
        loadingFor = null;
        render();
      },
    },
    loads,
  );
}

function applyAccount(authority: string, r: Awaited<ReturnType<typeof readAccount>>): void {
  const { state, markets, legs, skipped, read, traderCheck } = r;
  {
    const margin = read ?? { ec: 0, mm: 0, riskTier: "" };
    const { account, scenarios, opening, sliderMax } = accountModel(legs, margin);
    // Refresh (the same account again) keeps what the trader typed; another account starts afresh.
    const same = view.kind === "account" && view.authority === authority;
    shown(view.kind === "account" ? (view.authority ?? null) : null, authority);
    view = {
      kind: "account",
      account,
      legs,
      scenarios,
      sliderMax,
      authority,
      loadedAt: Date.now(),
      apiSlot: String((state as { slot?: unknown }).slot ?? ""),
      riskTier: margin.riskTier,
      skipped,
      marginRead: read !== null,
      traderCheck,
      markets,
    };
    scenarioId = opening?.id ?? "";
    shock = 0;
    ruleLine = false;
    chain = {};
    if (!same) typed.clear();
    draft = same ? refreshedDraft(draft, typed, legs) : accountDraft(legs);
    const url = new URL(location.href);
    url.searchParams.set("account", authority);
    history.replaceState(null, "", url);
    void loadChain();
  }
}

async function loadChain(): Promise<void> {
  if (view.kind !== "account" || !view.authority) return;
  const authority = view.authority;
  const [dep, risks, rule] = await Promise.allSettled([deployment(rpcUrl), marketRisks(rpcUrl), ruleOnChain(rpcUrl, authority)]);
  if (view.authority !== authority) return;
  chain.deployment = dep.status === "fulfilled" ? dep.value : "error";
  chain.risks = risks.status === "fulfilled" ? risks.value : "error";
  chain.risksReadAt = risks.status === "fulfilled" ? Date.now() : undefined;
  chain.rule = rule.status === "fulfilled" ? rule.value : "error";
  chain.ruleStale = false;
  if (chain.risks !== "error") draft = limitWhenRisksRead(draft, chain.risks, typed.has("limit"));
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
      // H145 (SPEC 8c): a failed activity read stays on the activity page (chain.activityError), not in pageError.
      const failed = applyActivity(chain, r);
      if (failed) pageError = failed;
    },
  );
  target.loadingActivity = false;
  if (view.authority === authority && chain === target) render();
}

// ---------------------------------------------------------------------------
// Shared pieces

function accountLabel(): string {
  return view.kind === "demo" ? "Sample account, simulated" : `Account ${short(view.authority!)}`;
}

function heading(name: string, action = "", lede = ""): string {
  return headingHtml(name, accountLabel(), view.kind === "demo", action, lede);
}

function footer(): string {
  const text =
    view.kind === "demo"
      ? "Fixed sample, the reference scenario of SPEC.md section 10: 350 NVDA and 400 SOL long, 5,900 USDC collateral, stops at SOL −8.0% and NVDA −5.0%. The model holds positions fixed and moves effective collateral and maintenance margin linearly with price, even below the liquidation level. The rule line checks the trigger in SOL steps of 0.1 percentage points and assumes one sale at 99.8% of the mark plus the 0.035% taker fee. A stop reaching its level does not establish a fill. No network requests."
      : `Positions and stops from the Phoenix API (slot ${view.apiSlot ?? ""}). Effective collateral and maintenance margin at 0% from a Hawkeye simulation over RPC at load time. Everything to the right of 0% is simulated: positions are held fixed, collateral and margin move linearly with price, the discount on positive unrealized PnL and funding are not modelled. The rule line assumes one sale where the rule executes, at mark plus the 0.035% taker fee. A stop reaching its level does not establish a fill.`;
  return `<div class="foot"><details><summary>Model &amp; data</summary><p>${keep(text)}</p></details><span>${view.kind === "demo" ? "Sample data, simulated" : "Live snapshot, scenarios simulated"}</span></div>`;
}

function snapshotBar(): string {
  if (loadingFor !== null) return '<div class="snapshot"><div><strong>Loading account</strong><small class="note">Phoenix API and Hawkeye simulation</small></div></div>';
  const err = pageError ? `<div class="snapshot warn" role="alert"><div><strong>Could not load</strong><small class="note">${esc(pageError)}</small></div></div>` : "";
  if (view.kind !== "account") return err;
  const loaded = new Date(view.loadedAt!).toISOString().slice(11, 19);
  if (snapshotStale())
    return `${err}<div class="snapshot warn"><div><strong>Snapshot out of date</strong><small class="note">Loaded ${loaded} UTC. Rule arming is paused until refreshed.</small></div><button class="lightbtn" id="refresh">Refresh</button></div>`;
  const skipped = view.skipped?.length ? ` Not modelled (unknown market): ${esc(view.skipped.join(", "))}.` : "";
  return `${err}<div class="snapshot"><div><strong>Live snapshot</strong><small class="note">Loaded ${loaded} UTC from Phoenix API slot ${esc(view.apiSlot ?? "")}. ${view.marginRead === false ? "Hawkeye margin not read" : "Margin from Hawkeye"}.${view.riskTier ? " " + esc(riskTierText(view.riskTier)) + "." : ""}${skipped}</small></div><button class="lightbtn" id="refresh">Refresh</button></div>`;
}

// ---------------------------------------------------------------------------
// Stress test

const sliderEnd = () => scenarioSlider(view.account, scenario(), view.kind === "demo");
const primaryFactor = () => scenario().factors[scenario().primary] ?? 1;
const ruleOpts = () => (view.kind === "demo" ? DEMO_RULE_OPTIONS : {});

/**
 * The rule the chart and chip refer to: the armed rule on chain if there is one, else the draft. H137 (SPEC 8b "With an
 * armed rule", draft 43): with an armed rule its own values as read from chain, not only its trigger.
 */
function pageRule() {
  return ruleInput(armedRuleForAccountPage(chain), nowSec(), view.legs, ruleSketch(), threshold());
}

/** Review H18: a loaded account without an open position. */
const noPosition = () => view.kind === "account" && view.legs.length === 0;

/** REPORT-H7 task 1: an account on screen can be armed once the program is deployed. */
const ruleWay = () => ruleWayFor(view.kind, deploymentRecord, chain.deployment);
const canArm = (): boolean => ruleWay() === "arm";

function stressInput(): StressPageInput {
  const { phase, threshold: t, rule } = pageRule();
  return {
    kind: view.kind,
    canArm: canArm(),
    ruleWay: ruleWay(),
    ruleRead: ruleReadState(chain),
    trail: `Phoenix <span>/</span> <button class="accountlink" id="accountlink">${accountLabel()}</button>`,
    action: OPEN_ACCOUNT,
    snapshot: snapshotBar(),
    footer: footer(),
    account: view.account,
    legs: view.legs,
    scenarios: view.scenarios,
    scenario: scenario(),
    max: sliderEnd(),
    shock,
    ruleOn: ruleLine,
    rule,
    phase,
    threshold: t,
    opts: ruleOpts(),
    folds: { scenario: folds.scenario, stops: folds.stops },
    viewport: { width: window.innerWidth, height: window.innerHeight },
    // REPORT-H15 task 2 (H78): the header says "Sample account, simulated" on every page.
    nowSource: view.kind === "demo" ? "" : view.marginRead === false ? "Hawkeye margin not read." : "From a Hawkeye simulation at load.",
  };
}

function stress(): string {
  if (showsLoading(loadingFor, view)) return loadingPageHtml("stress", loadingFor!);
  if (noPosition())
    // H156 (SPEC 8c "Names"): headed "Account" also without a position (was "Account stress test").
    return heading(PAGE_NAMES.stress, `<div class="headact">${OPEN_ACCOUNT}</div>`) + snapshotBar() + noPositionHtml("stress", view.skipped) + footer();
  return stressPageHtml(stressInput());
}

function refreshStress(): void {
  refreshStressPage(stressInput(), $);
  layoutEvents($("events"));
}

// ---------------------------------------------------------------------------
// Guided comparison (sample account only)

// REPORT-H15 task 6 (H82): which folds the visitor opened below 700 px; they stay open on re-render.
const folds = { scenario: false, stops: false, compareStops: false };

let compareStep: CompareStepId = "outcome";
let nvdaTest = false;

function compare(): string {
  return comparePageHtml({
    step: compareStep,
    nvdaTest,
    stopsOpen: folds.compareStops,
  });
}

function refreshCompare(): void {
  if (!nvdaTest) drawChart($("cchart"), compareChart(compareStep));
  layoutEvents($("events"));
}

// ---------------------------------------------------------------------------
// Rule

function parseForm(): { ok: Parsed | null; error: string; field?: Field } {
  const l = leg(draft.symbol);
  return parseWithField(draft, l, l ? riskFor(l.symbol) : null);
}

/** The scenario the stress test opens with: the sample's first, an account's opening scenario. */
const openingRuleScenario = () => (view.kind === "demo" ? DEMO_SCENARIOS[0]! : openingScenario(view.account, view.scenarios));

const deploymentRows = () => deploymentRowsHtml(view.kind, deploymentRecord, chain.deployment);

const accountName = () => (view.kind === "demo" ? "Sample account, simulated" : view.authority!);

function gateState(p: Parsed | null): GateInput {
  return gateInputFor({
    kind: view.kind,
    stale: snapshotStale(),
    parsed: p,
    record: deploymentRecord,
    deployment: chain.deployment,
    rule: gateRule(chain, nowSec()),
    now: nowSec(),
    walletAddress: wallet?.account.address ?? null,
    authority: view.authority,
    traderCheck: view.traderCheck,
  });
}

/** The demo needs no gate: its button arms a local example. */
const ruleBlocker = (p: Parsed | null) =>
  blockerWhileLoading(view.kind === "demo" ? "" : blockerWhileRuleRead(blockerWhileRisksRead(reviewBlocker(gateState(p)), chain.risks === undefined), chain), loadingFor !== null);

const FIELD_KEYS: Field[] = ["threshold", "symbol", "max", "min", "limit", "days"];

function rule(): string {
  if (showsLoading(loadingFor, view)) return loadingPageHtml("rule", loadingFor!);
  if (noPosition()) return heading("Your rule") + snapshotBar() + noPositionHtml("rule", view.skipped) + footer();
  const form = parseForm();
  const l = leg(draft.symbol);
  return ruleScreenHtml({
    kind: view.kind,
    heading,
    snapshot: snapshotBar(),
    footer: footer(),
    legs: view.legs,
    draft,
    form,
    blocker: form.error ? "" : ruleBlocker(form.ok),
    busy,
    notice: armNotice,
    risk: l ? riskFor(l.symbol) : null,
    risksLoading: chain.risks === undefined,
    account: view.account,
    risksReadAt: view.kind === "demo" ? undefined : chain.risksReadAt,
    opening: openingRuleScenario(),
    opts: ruleOpts(),
    accountName: accountName(),
    deployment: deploymentRows(),
  });
}

function readForm(): void {
  const f = $("ruleform") as HTMLFormElement | null;
  if (!f) return;
  const get = (k: string) => (f.elements.namedItem(k) as HTMLInputElement | HTMLSelectElement).value;
  // Number fields: a comma becomes a dot in the field, the caret stays (review H11).
  const num = (k: string) => {
    const el = f.elements.namedItem(k) as HTMLInputElement;
    const { shown, value } = decimalField(el.value);
    if (shown !== el.value) {
      const at = el.selectionStart;
      el.value = shown;
      if (at !== null) el.setSelectionRange(at, at);
    }
    return value;
  };
  draft = { threshold: num("threshold"), symbol: get("symbol"), max: num("max"), min: num("min"), limit: num("limit"), days: Number(get("days")) };
  // REPORT-H5 H24: a typed maximum with an untyped minimum sets the minimum to 80% of it.
  const followed = minFollowingMax(draft, typed, leg(draft.symbol));
  if (followed.min !== draft.min) {
    draft = followed;
    (f.elements.namedItem("min") as HTMLInputElement).value = draft.min;
  }
  const { ok, error, field: bad } = whileRisksRead(parseForm(), draft, view.kind !== "account" ? "read" : chain.risks === undefined ? "reading" : riskFor(draft.symbol) ? "read" : "missing");
  $("summary")!.innerHTML = summaryHtml(ok, draft.days, view.legs);
  $("choices")!.innerHTML = choicesHtml(view.legs, draft.threshold, view.account, openingRuleScenario(), ruleOpts());
  $("limits")!.innerHTML = limitsHtml(ok, accountName(), draft.days, view.kind);
  $("worst")!.innerHTML = worstHtml(ok, view.account, openingRuleScenario(), ruleOpts(), view.kind);
  // SPEC 8b: the scale in the dark area and the card "After a sale" follow the form.
  $("rulescale")!.innerHTML = ruleScaleHtml(ok, view.account, openingRuleScenario());
  $("aftersale")!.innerHTML = afterSaleHtml(ok, view.account, openingRuleScenario(), ruleOpts(), view.kind);
  for (const k of FIELD_KEYS) {
    const el = $("err-" + k);
    if (!el) continue;
    el.textContent = bad === k ? error : "";
    el.closest("label")?.classList.toggle("bad", bad === k);
  }
  const blocker = error ? "" : ruleBlocker(ok);
  $("reason")!.textContent = error || blocker || busy || ruleHint(view.kind);
  const arm = $("arm") as HTMLButtonElement | null;
  if (arm) arm.disabled = !!(error || (view.kind === "account" && (blocker || busy)));
}

function changeSymbol(): void {
  const symbol = ($("symbol") as HTMLSelectElement).value;
  const l = leg(symbol);
  if (!l) return;
  draft = draftForLeg(draft, l, riskFor(symbol));
  // The position is the trader's choice; its sizes and price limit are the defaults again.
  typed.add("symbol");
  for (const f of ["max", "min", "limit"] as const) typed.delete(f);
  render();
  $("symbol")?.focus();
}

/**
 * SPEC 8b: below 900 px "What you sign" opens from its row as a sheet with the values the form would sign (the
 * rows of "Limits enforced by Breaker" as the page shows them), today's permission text in lines and the
 * deployment row. It asks nothing; arming goes through the confirm step below.
 */
function showWhatYouSign(): void {
  const { ok } = parseForm();
  showDialog(
    `<h2 id="dialogtitle">What you sign</h2><h3>Limits enforced by Breaker</h3>${limitsHtml(ok, accountName(), draft.days, view.kind)}` +
      `<h3>Permission you grant on Phoenix</h3>${permissionLinesHtml(leg(draft.symbol)?.symbol)}${deploymentRowHtml(deploymentRows())}` +
      `<div class="dialogrow"><button id="cancelDialog" class="darkbtn">Done</button></div>`,
    "cancelDialog",
    true,
  );
}

/** The confirm step: the same values as the form and summary. The wallet is asked only from here. */
function reviewSignature(): void {
  const { ok } = parseForm();
  if (!ok) return;
  const p = ok;
  const demo = view.kind === "demo";
  if (!demo && ruleBlocker(p)) return;
  // The expiry shown here is the one signed: computed once.
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + draft.days * 86_400;
  const rows = breakerLimits(p, accountName(), expiresAt)
    .map(([k, v]) => pair(k, k === "Account" && !demo ? `<span class="addr">${esc(v)}</span>` : esc(v)))
    .join("");
  const wallets = demo ? [] : solanaWallets();
  const confirm = demo
    ? `<button id="confirmDemo" class="darkbtn">Arm demo rule</button>`
    : wallet
      ? `<button class="darkbtn" data-sign="-1">Sign in ${esc(wallet.name)}</button>`
      : wallets.length === 0
        ? noWalletNote(coarsePointer(), location.href, location.origin)
        : wallets.map((w, i) => `<button class="darkbtn" data-sign="${i}">Connect ${esc(w.name)} and sign</button>`).join("");
  showDialog(
    // SPEC 8b: the confirm step is "What you sign" (below 900 px the sheet): the signed rows, today's permission
    // text in lines, the deployment row; then the button that asks the wallet. Closing it asks nothing.
    `<h2 id="dialogtitle">What you sign</h2><p class="bodycopy">${
      demo
        ? "A local example with the sample account. Nothing is signed or sent, and no wallet is asked."
        : "Your wallet will ask you to sign one transaction: create the Phoenix permission for a new delegate address, set it for one order until the rule expires, and arm the rule."
    }</p><h3>Limits enforced by Breaker</h3>${rows}<h3>Permission you grant on Phoenix</h3>${permissionLinesHtml(p.leg.symbol)}${deploymentRowHtml(deploymentRows())}<p id="dlgerror" class="error" role="alert"></p><div class="dialogrow"><button id="cancelDialog" class="lightbtn">Back</button><div class="btnrow">${confirm}</div></div>${demo ? "" : DIALOG_WAITLINE}`,
    "cancelDialog",
    true,
  );
  bind("confirmDemo", "click", () => {
    ($("dialog") as HTMLDialogElement).close();
    demoState = demoArmedState(demoArm(p, now, draft.days));
    navigate("activity");
  });
  // H104: opening this dialog ends every earlier connection attempt; their answers change nothing.
  connections.supersede();
  // H101: arming starts once per dialog, whichever connect answers first.
  let started = false;
  const proceed = () => {
    if (started) return;
    // The full gate again, now with the connected wallet.
    // H148: the confirm step waits for the rule as the rule page does.
    const w = blockerWhileRuleRead(walletBlocker(gateState(p), wallet?.account.address ?? null), chain);
    if (w || !wallet) {
      $("dlgerror")!.textContent = w;
      return;
    }
    started = true;
    ($("dialog") as HTMLDialogElement).close();
    // H104 (draft 34): the wallet that signs is fixed here, before the transaction is built.
    void armRule(p, BigInt(expiresAt), wallet);
  };
  const line = document.querySelector<HTMLElement>("#dialog [data-waitline]");
  const say = (s: LineState, retry: () => void = () => {}) => paintWaitLine(line, s, retry);
  document.querySelectorAll<HTMLButtonElement>("[data-sign]").forEach((b) =>
    b.addEventListener("click", () => {
      const i = Number(b.dataset.sign);
      if (i < 0) return proceed();
      const name = wallets[i]!.name;
      say(null);
      // H101/H104/H106: after eight seconds without an answer, a line with "Try again" below these buttons; the
      // request is never cancelled; only this dialog's latest attempt changes the page.
      connections.start(() => connectWallet(wallets[i]!, view.authority), {
        slow: (retry) => say({ kind: "slow", wallet: name }, retry),
        waiting: () => say({ kind: "waiting", wallet: name }),
        done: (c) => {
          wallet = c;
          // A late answer after the dialog was closed connects, but does not arm.
          if (!line?.isConnected || !($("dialog") as HTMLDialogElement).open) return render();
          say(null);
          proceed();
        },
        failed: (e) => say({ kind: "failed", wallet: name, text: connectFailureText(name, e) }),
      });
    }),
  );
}

async function armRule(p: Parsed, expiresAt: bigint, signer: Connected): Promise<void> {
  const authority = view.authority!;
  armNotice = "";
  // B2b (SPEC 8d draft 61): how far the transaction got, for the wording of an error.
  let phase: SendPhase = "before";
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
    // H98: simulate exactly these bytes first; on failure the wallet is not opened.
    busy = "Checking the transaction…";
    render();
    const signature = await simulateThenSign(tx, "arm", { simulate: (b) => simulateTransaction(rpcUrl, b), waiting: (note) => { busy = note ? `${note} Waiting for the wallet…` : "Waiting for the wallet…"; render(); }, sign: (b) => askWallet(() => signAndSend(signer, b)) });
    phase = "sent";
    busy = "Waiting for confirmation…";
    render();
    await awaitConfirmation(() => confirmSignature(rpcUrl, signature, lifetime.lastValidBlockHeight));
    phase = "confirmed";
    busy = "";
    if (view.authority !== authority) return render();
    afterTransaction(chain);
    navigate("activity");
  } catch (e) {
    busy = "";
    if (view.authority !== authority) return render();
    // H147 (SPEC 8d): declined, failed on chain, the wallet's other error, or not confirmed (send-outcome.ts). The
    // notice is state, so a redraw keeps it (8c); after sending, the rule counts as unknown and is read again.
    const o = outcomeOf(e, "arm", phase);
    armNotice = o.message;
    // render() starts the read of the rule (rereadsOnAnyPage). The notice is set first; a failing read-again neither
    // skips the redraw nor is swallowed.
    try {
      if (o.reread) afterTransaction(chain);
    } finally {
      render();
    }
  }
}

// ---------------------------------------------------------------------------
// Activity


function demoActivity(): string {
  const st = demoState;
  // H25 ledger (SPEC 8b, H121): the sentence that the rule is used up stands beside the receipt (usedUp), not in the Rule row.
  const lines = demoStatusLines(st).map((l) => ({
    ...l,
    hint: undefined,
    action: l.label === "Trading permission" && st?.phase === "armed" ? `<div class="btnrow"><button class="lightbtn" id="demorevoke">Revoke permission</button></div>` : "",
  }));
  const sc = scenario();
  const f = sc.factors[sc.primary] ?? 1;
  let main = "";
  let receipt = "";
  if (!st)
    main = `<section class="panel"><div class="phead">${icon("doc")}<h2>No rule armed</h2></div><p class="bodycopy">Arm the demo rule on the Rule page to try an execution here. Nothing is signed or sent.</p><div class="actionlist"><button class="darkbtn" data-nav="rule">${ruleAction(false)}</button></div></section>`;
  else if (st.receipt) {
    const r = st.receipt;
    receipt = `<section class="panel receipt"><div class="caption">Execution receipt, ${esc(r.label)}</div><h2 style="margin-top:8px">${esc(r.title)}</h2><div class="receiptvals"><div><small>Buffer before execution</small><b>${r.before}</b></div><div><small>Buffer immediately after execution</small><b>${r.after}</b></div></div>${r.rows.map(([k, v]) => pair(esc(k), esc(v))).join("")}${pair("Transaction", "None: a local example is not sent")}</section>`;
  } else if (st.phase === "armed")
    main = `<section class="panel"><div class="phead">${icon("check")}<h2>Demo rule armed</h2></div><p class="bodycopy">Simulate the price path of the stress test’s scenario “${esc(sc.label)}” up to ${keep(`${sc.primary} ${moveLabel(f * shock)}`)}. The rule acts where the buffer first falls below its trigger, checked in steps of 0.1 percentage points.</p><div class="actionlist btnrow"><button class="darkbtn" id="demofill">Simulate fill</button><button class="lightbtn" id="demothin">Try thin liquidity</button></div><p class="note">Change the scenario or the point on the Account page.</p></section>`;
  else main = `<section class="panel"><div class="phead">${icon("doc")}<h2>Demo rule disarmed</h2></div><p class="bodycopy">The local example ends here. Arm it again on the Rule page.</p><div class="actionlist"><button class="darkbtn" data-nav="rule">${ruleAction(false)}</button></div></section>`;
  const log = (st?.events ?? []).length
    ? newestFirst(st!.events).map((e) => `<div class="event"><i></i><div><b>${esc(e.title)}</b><small class="tag">${esc(e.tag)}</small><small>${esc(e.detail)}</small></div></div>`).join("")
    : '<p class="bodycopy">No events yet.</p>';
  // H25 (SPEC 8b): head "Activity" with the chip "Local example, nothing on chain" (replaces the lede "A local
  // example with the sample account. Nothing here is on chain."; said once).
  return activityLayoutHtml({
    // H150 (SPEC 8c): an address in the link that was refused is reported here as on the other pages.
    head: `${heading("Activity", localChipHtml())}${snapshotBar()}`,
    receipt,
    usedUp: st?.phase === "executed",
    // Section 8's wording rule names the sample: its way to the rule page reads "Preview a rule" (REPORT-H25, question 8).
    canArm: false,
    left: main,
    log,
    logNote: "",
    rows: statusLines(lines),
    // After the rows, so that below 1100 px the log follows the receipt and its sentence (SPEC 8b's order).
    after: `<div class="loadown"><p class="bodycopy">Load your own account to see its rule, its Phoenix permission and confirmed receipts from chain.</p><div class="actionlist"><button class="lightbtn" id="openaccount">Load your account</button></div></div>`,
    foot: footer(),
  });
}

function activityPage(): string {
  // REPORT-H6 H29: while another account loads, nothing of the sample or of the account before.
  if (showsLoading(loadingFor, view)) return loadingPageHtml("activity", loadingFor!);
  if (view.kind === "demo") return demoActivity();
  if (startsActivityRead(chain, loadingFor)) queueMicrotask(() => void loadActivity());
  return liveActivityHtml({
    canArm: canArm(),
    ruleWay: ruleWay(),
    heading: heading("Activity"),
    snapshotBar: snapshotBar(),
    footer: footer(),
    ...liveParts(chain, nowSec()),
    markets: view.markets ?? null,
    risks: chain.risks && chain.risks !== "error" ? chain.risks : null,
    // Without a modelled position: Hawkeye's own ratio if it has a maintenance margin (positions in
    // markets the app does not model), else none.
    bufferNow: !noPosition() ? evaluate(view.account, view.scenarios[0]!, 0).buffer : view.account.mm > 0 ? view.account.ec / view.account.mm : null,
    bufferNote: "Hawkeye, at load",
    owner: !wallet ? "none" : wallet.account.address !== view.authority ? "other" : "owner",
    busy,
    revokeNotice,
  });
}

let revokeNotice = "";
/** H147: the message of the last arming that failed; it stays until the next arming or until an account is shown. */
let armNotice = "";

/** SPEC 5 (disarm): read the rule again and build for the nonce found on chain. */
async function revokeRule(): Promise<void> {
  const authority = view.authority;
  const shown = heldRule(chain)?.nonce ?? null;
  if (!authority || !wallet || wallet.account.address !== authority) return;
  const signer = wallet;
  await disarmFlow(
    shown,
    revokeSteps(authority, "disarm", (nonce, blockhash) => buildRevokeTransaction({ authority, nonce, blockhash }), signer),
    revokeHooks(authority),
  );
}

/** The steps of a revoke for revoke-flow.ts: read, build, simulate and sign through the frozen modules, confirm. */
function revokeSteps(authority: string, kind: "disarm" | "revoke", build: (nonce: bigint, blockhash: Awaited<ReturnType<typeof getLatestBlockhash>>) => Promise<Uint8Array>, signer: Connected): RevokeSteps {
  return {
    readRule: () => ruleOnChain(rpcUrl, authority),
    send: async (nonce, waiting) => {
      const lifetime = await getLatestBlockhash(rpcUrl);
      const tx = await build(nonce, lifetime);
      const signature = await simulateThenSign(tx, kind, { simulate: (b) => simulateTransaction(rpcUrl, b), waiting, sign: (b) => askWallet(() => signAndSend(signer, b)) });
      return { signature, lastValidBlockHeight: lifetime.lastValidBlockHeight };
    },
    confirm: (s) => awaitConfirmation(() => confirmSignature(rpcUrl, s.signature, s.lastValidBlockHeight)),
  };
}

/** What a revoke does to the page: the waiting line, the notice, the state read again. */
function revokeHooks(authority: string): RevokeHooks {
  const target = chain;
  return {
    setBusy: (t) => {
      busy = t;
    },
    setNotice: (t) => {
      revokeNotice = t;
    },
    render,
    current: () => view.authority === authority && chain === target,
    changed: (fresh) => {
      chain.rule = fresh;
      chain.events = undefined;
    },
    confirmed: () => afterTransaction(chain),
    reread: () => afterTransaction(chain),
  };
}

/** SPEC 5 (disarm): no rule left, but an earlier arming's permission is still granted. */
async function revokeLeftover(): Promise<void> {
  const authority = view.authority;
  const nonce = chain.leftover;
  if (!authority || nonce == null || !wallet || wallet.account.address !== authority) return;
  const signer = wallet;
  await revokeLeftoverFlow(
    nonce,
    revokeSteps(authority, "revoke", (n, blockhash) => buildPermissionRevokeTransaction({ authority, nonce: n, blockhash }), signer),
    revokeHooks(authority),
  );
}

// ---------------------------------------------------------------------------
// Dialogs, wallet, rendering

/**
 * `sheet`: "What you sign" (from its row or as the confirm step before the wallet). Below 900 px it is a sheet from
 * the bottom (CSS .signsheet), and it opens at its top so that the values that get signed are read first (SPEC 8b,
 * "Text on the screen": never folded before the wallet is asked); the focus goes to its button without scrolling.
 */
function showDialog(content: string, focusId?: string, sheet = false): void {
  const d = $("dialog") as HTMLDialogElement;
  d.classList.toggle("signsheet", sheet);
  d.innerHTML = content;
  if (!d.open) d.showModal();
  if (focusId) $(focusId)?.focus(sheet ? { preventScroll: true } : undefined);
  if (sheet) d.scrollTop = 0;
  bind("cancelDialog", "click", () => d.close());
}

function openAccount(): void {
  showDialog(
    `<h2 id="dialogtitle">Load your account</h2><p class="bodycopy">Paste the wallet address that owns a Phoenix cross-margin account. Breaker reads it from the Phoenix API and simulates its margin with Hawkeye; nothing is signed.</p><form id="lookupform"><label for="addr">Phoenix account address</label><input id="addr" class="lookup" autocomplete="off" spellcheck="false" placeholder="Paste a wallet address" value="${view.authority ? esc(view.authority) : ""}"><p id="lookupMsg" class="note" role="status">Read-only</p><div class="dialogrow"><button type="button" id="cancelDialog" class="ghost">Close</button><div class="btnrow"><button type="button" id="example" class="lightbtn">Use sample account</button><button type="submit" class="darkbtn">Load account</button></div></div></form>`,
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
    // REPORT-H6 H29: the visitor stays on the page they are on.
    page = pageWhenOpening(page);
    const url = new URL(location.href);
    url.hash = page === "stress" ? "" : page;
    history.replaceState(null, "", url);
    void loadAccount(value);
  });
  bind("example", "click", () => {
    ($("dialog") as HTMLDialogElement).close();
    useSample();
  });
}

/** An account (or the sample, null) is put on screen: what is kept of the one before (account-choice.ts). */
function shown(before: string | null, now: string | null): void {
  const k = onAccountShown(before, now, { wallet, revokeNotice });
  wallet = k.wallet;
  revokeNotice = k.revokeNotice;
  armNotice = "";
  if (k.endConnections) {
    connections.supersede();
    connectWait.clear();
  }
}

function useSample(): void {
  // H140 (SPEC 8c): a load still running is older than this choice; its answer changes nothing.
  loads.supersede();
  loadingFor = null;
  shown(view.kind === "account" ? (view.authority ?? null) : null, null);
  view = demoView();
  scenarioId = view.scenarios[0]!.id;
  shock = DEMO_OPENING_SHOCK;
  ruleLine = false;
  draft = demoDraft();
  typed.clear();
  demoState = null;
  chain = {};
  pageError = "";
  const url = new URL(location.href);
  url.searchParams.delete("account");
  history.replaceState(null, "", url);
  navigate("stress");
}

async function connect(): Promise<void> {
  const list = solanaWallets();
  const say = (s: LineState, retry?: () => void) => {
    connectWait.set(s, retry);
    paintConnectWait();
  };
  if (list.length === 0) {
    connections.supersede();
    return say(noWalletLine(coarsePointer(), location.href, location.origin));
  }
  // H101/H104/H106: after eight seconds without an answer, a line with "Try again" directly below "Connect
  // wallet"; the request is never cancelled; a new attempt ends the older ones. The line is kept in
  // connectWait, so a redraw of the page shows it again.
  const pick = (i: number) => {
    const name = list[i]!.name;
    say(null);
    connections.start(() => connectWallet(list[i]!, view.authority), {
      slow: (retry) => say({ kind: "slow", wallet: name }, retry),
      waiting: () => say({ kind: "waiting", wallet: name }),
      done: (c) => {
        connectWait.clear();
        wallet = c;
        render();
      },
      failed: (e) => say({ kind: "failed", wallet: name, text: connectFailureText(name, e) }),
    });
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

const connectWait = createWaitLine();
const connections = createConnections();

/**
 * Paints the page's line into its slot below "Connect wallet"; `focus` keeps the focus on Try again (H107).
 * A new state brings the line into view; a repaint after a redraw (`reveal` false) leaves the page where it is.
 */
function paintConnectWait(focus = false, reveal = true): void {
  const { state, retry } = connectWait.get();
  paintWaitLine($("connectwait"), state, retry, focus, reveal);
}

function bind(id: string, name: string, fn: (e: Event) => void): void {
  $(id)?.addEventListener(name, fn);
}

function navigate(p: Page): void {
  page = p === "compare" && view.kind !== "demo" ? "stress" : p;
  const url = new URL(location.href);
  url.hash = hashFor(page);
  history.replaceState(null, "", url);
  render();
  window.scrollTo(0, 0);
}

/**
 * The account indicator, as markup (H132, SPEC 8b draft 40: on the sample "Sample, simulated" below 400 px; H136,
 * draft 42: "read-only" and the shortened address do not break).
 */
function envLabel(): string {
  if (showsLoading(loadingFor, view)) return "Loading account";
  return indicatorFor(view.kind, wallet ? esc(short(wallet.account.address)) : null);
}

/**
 * H108 (SPEC 8 "First visit", line 151, draft 34): the window "How it works", filled once; opened from the
 * header button and from the link below the stress test's buttons; closed by Close, Escape (the dialog's
 * own cancel) and a click outside it. The focus goes back to the control that opened it; the link is looked
 * up again, since main may have been redrawn while the window was open.
 */
let howOpener: HTMLElement | "main" | null = null;
function initHowItWorks(): void {
  const d = $("howdialog") as HTMLDialogElement;
  d.innerHTML = howDialogHtml({ deployment: deploymentRecord, links: { video: DEMO_VIDEO_URL, source: SOURCE_CODE_URL, execution: MAINNET_EXECUTION_SIGNATURE } });
  document.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-howitworks]");
    if (!t || d.open) return;
    // 8b: the sidebar's link and the top bar's button stay in the DOM across redraws; a control in main does not.
    howOpener = t.closest("header") ? t : "main";
    d.showModal();
    d.scrollTop = 0;
    // H112: the focus at the top, on the title, and the window shows its start; Close is reached with Tab.
    $("howtitle")?.focus({ preventScroll: true });
  });
  $("howclose")!.addEventListener("click", () => d.close());
  // H111: a click outside closes only when the press began outside too; selecting text inside and releasing
  // outside does not close. A press on the backdrop lands on the dialog itself, outside its box.
  const outside = (e: MouseEvent) => {
    const r = d.getBoundingClientRect();
    return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  let pressOutside = false;
  d.addEventListener("pointerdown", (e) => {
    pressOutside = outside(e);
  });
  d.addEventListener("click", (e) => {
    const began = pressOutside;
    pressOutside = false;
    if (began && outside(e)) d.close();
  });
  d.addEventListener("close", () => {
    const back = howOpener instanceof HTMLElement ? howOpener : document.querySelector<HTMLElement>("#main [data-howitworks]");
    howOpener = null;
    back?.focus();
  });
}

function render(): void {
  // SPEC 8c, 8d: a rule unknown after a transaction is read again whatever page is on screen.
  if (view.kind === "account" && rereadsOnAnyPage(chain, loadingFor)) queueMicrotask(() => void loadActivity());
  // Review H18: the comparison runs the scenarios; without a position there are none.
  if (page === "compare" && noPosition()) page = "stress";
  // REPORT-H5 H22: the comparison is the sample's; while an account loads the stress test shows the load.
  if (page === "compare" && loadingFor !== null) page = "stress";
  document.querySelectorAll<HTMLElement>("nav .tab").forEach((t) => {
    if (t.dataset.nav === (page === "compare" ? "stress" : page)) t.setAttribute("aria-current", "page");
    else t.removeAttribute("aria-current");
  });
  $("envlabel")!.innerHTML = envLabel();
  // H107: keyboard focus on "Try again" survives the redraw.
  const onTryAgain = document.activeElement instanceof HTMLElement && document.activeElement.matches("#main .tryagain");
  $("main")!.innerHTML = page === "stress" ? stress() : page === "compare" ? compare() : page === "rule" ? rule() : activityPage();
  // REPORT-H15 task 2 (H78): below 700 px no breadcrumb on the stress test and the comparison for the sample.
  // H88: only while the sample is on screen; the loading page keeps its breadcrumb ("Loading account").
  document.body.classList.toggle("sample", view.kind === "demo" && !showsLoading(loadingFor, view));
  // H133 (SPEC 8b draft 40): "Breaker — " and the page's name, set on every redraw, so after every way between pages.
  document.title = pageTitle(page);
  bind("accountlink", "click", openAccount);
  bind("openaccount", "click", openAccount);
  bind("openyouraccount", "click", openAccount);
  bind("refresh", "click", () => view.authority && void loadAccount(view.authority));
  // H145: the activity page's own "Refresh" after a failed activity read is the same Refresh.
  bind("refreshactivity", "click", () => view.authority && void loadAccount(view.authority));
  bind("connect", "click", () => void connect());
  paintConnectWait(onTryAgain, false);
  const fold = (id: string, key: keyof typeof folds) =>
    bind(id, "click", () => {
      folds[key] = !folds[key];
      $(id)?.setAttribute("aria-expanded", String(folds[key]));
      $(id)?.closest(".fold")?.classList.toggle("open", folds[key]);
    });
  fold("foldscenario", "scenario");
  fold("foldstops", "stops");
  fold("foldcstops", "compareStops");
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
  }
  if (page === "compare") {
    refreshCompare();
    document.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((b) =>
      b.addEventListener("click", () => {
        compareStep = b.dataset.step as CompareStepId;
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
  }
  if (page === "rule" && $("ruleform")) {
    bind("symbol", "change", changeSymbol);
    bind("ruleform", "input", (e) => {
      // H25 (SPEC 8b): the field by the control's name, so an expiry segment ("days-3") counts as the field days.
      const field = fieldOf(e.target as HTMLInputElement);
      if (field && field !== "symbol") typed.add(field);
      if (field !== "symbol") readForm();
    });
    bind("days", "change", readForm);
    // SPEC 8b: − and + write the trigger moved by 0.05× into its field and run the field's own input path.
    document.querySelectorAll<HTMLButtonElement>("[data-threshold-step]").forEach((b) =>
      b.addEventListener("click", () => {
        const el = $("threshold") as HTMLInputElement;
        const next = stepThreshold(el.value, b.dataset.thresholdStep === "-1" ? -1 : 1);
        if (next === null) return;
        el.value = next;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }),
    );
    bind("loadtoarm", "click", openAccount);
    bind("whatyousign", "click", showWhatYouSign);
    bind("ruleform", "submit", (e) => {
      e.preventDefault();
      reviewSignature();
    });
    bind("arm", "click", reviewSignature);
  }
  if (page === "activity") {
    const demoStep = (next: DemoState | null) => {
      demoState = next;
      render();
    };
    bind("demofill", "click", () => demoState && demoStep(demoAttempt(demoState, scenario(), shock, false)));
    bind("demothin", "click", () => demoState && demoStep(demoAttempt(demoState, scenario(), shock, true)));
    bind("demorevoke", "click", () => demoState && demoStep(demoRevoke(demoState)));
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
  initHowItWorks();
  // 8b: "Load your account" at the foot of the sidebar, on every page.
  bind("navopenaccount", "click", openAccount);
  window.addEventListener("resize", () => {
    if (page === "stress") refreshStress();
    if (page === "compare") refreshCompare();
  });
  setInterval(() => {
    if (view.kind === "account" && page !== "stress" && snapshotStale() && !document.querySelector(".snapshot.warn")) render();
  }, 15_000);
  // H161 (SPEC 8c "Address and page"): the page from the hash; an unknown hash shows the account page and is replaced
  // by its own address. A hash edited by hand later shows that page (navigate replaces the address, no hashchange).
  const start = pageFromHash(location.hash);
  page = start.page;
  if (!start.known) {
    const url = new URL(location.href);
    url.hash = "";
    history.replaceState(null, "", url);
  }
  window.addEventListener("hashchange", () => navigate(pageFromHash(location.hash).page));
  const account = new URL(location.href).searchParams.get("account");
  render();
  if (account) void loadAccount(account);
}

boot();
