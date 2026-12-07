// The activity page for a real account (SPEC.md section 8.3, draft 12), as
// one function from what was read to HTML. main.ts reads the chain and binds
// the buttons (ids revoke, revokeleft, connect); this module only words it.
//
// Quantities are in the market's units, converted from base lots with the
// market's decimals; raw lots only when the decimals cannot be read, then
// labelled as lots. The market is named by its symbol. The price limit is a
// minimum sale or maximum buy price in percent of the mark. The words are the
// sample's (demo-activity.ts) for the same things.

import type { RuleAccount } from "../../packages/core/src/accounts";
import type { PermissionState } from "../../packages/core/src/permission-state";
import type { Margin } from "../../packages/core/src/receipt";
import { quoteLotsToUsd } from "../../packages/core/src/units";
import type { MarketInfo } from "./account";
import type { BoundEvent } from "./chain";
import { currentExecution, lastExecution, logEntries, type LogRow, type RuleView } from "./activity";
import { activityLayoutHtml } from "./activity-page";
import { permissionLine, ruleLine } from "./demo-activity";
import { esc, explorer, fmtUnits, icon, moneyPair, pair, ratio, short, statusLines, ruleAction, type RuleWay } from "./html";
import { refusalText } from "./refusals";
import { priceLimitLine, utc } from "./wording";
import { PAGE_WAITLINE } from "./wallet-wait";

/** SPEC 8.3: "last observed" lives in the keeper's own log; the app says where, not whether the keeper runs. */
export const LAST_OBSERVED = "Shown in the keeper's own log";
/** SPEC 8.3: a confirmed execution whose log lines cannot be read (a node cuts off long logs). */
export const UNREADABLE_LOG = "Details could not be read from the transaction log.";

/** H149 (SPEC 8c "Wallet"). */
export const OTHER_WALLET = "The connected wallet does not own this account. Switch to the owner's wallet in your wallet app, then connect again.";

export interface MarketRef {
  symbol: string;
  /** null: the market's decimals could not be read; quantities stay in lots. */
  decimals: number | null;
}

/** The market of an asset id: symbol and decimals from the markets list, else the symbol from the perp asset map. */
export function marketRef(assetId: number, markets: readonly MarketInfo[] | null, risks: ReadonlyMap<string, { assetId: number }> | null): MarketRef {
  const m = markets?.find((x) => x.assetId === assetId);
  if (m) return { symbol: m.symbol, decimals: m.baseLotsDecimals };
  for (const [symbol, r] of risks ?? []) if (r.assetId === assetId) return { symbol, decimals: null };
  return { symbol: `market ${assetId}`, decimals: null };
}

const abs = (n: bigint) => (n < 0n ? -n : n);
const units = (lots: bigint, decimals: number) => fmtUnits(Number(abs(lots)) / 10 ** decimals, decimals);

/** "200 SOL", or "20000 lots" without decimals. */
export function qty(lots: bigint, m: MarketRef): string {
  return m.decimals === null ? `${abs(lots)} lots` : `${units(lots, m.decimals)} ${m.symbol}`;
}

/** "160–200 SOL", or "16000–20000 lots"; one number where both bounds are equal (H162, SPEC 8c "Equal bounds"). */
export function sizeRange(min: bigint, max: bigint, m: MarketRef): string {
  if (min === max) return qty(min, m);
  return m.decimals === null ? `${min}–${max} lots` : `${units(min, m.decimals)}–${units(max, m.decimals)} ${m.symbol}`;
}

/** "400 SOL long", "flat". */
function position(lots: bigint, m: MarketRef): string {
  if (lots === 0n) return "flat";
  return `${qty(lots, m)}${m.decimals === null && m.symbol ? ` ${m.symbol}` : ""} ${lots > 0n ? "long" : "short"}`;
}

/** ["Minimum sale price", "98.5% of the mark at execution"]. */
function priceLimit(side: "long" | "short", bps: number): [string, string] {
  const [k, v] = priceLimitLine(side, bps).replace(/\.$/, "").split(": ");
  return [k!, v!];
}

/** The arm entry, in the sample's words (demo-activity.ts demoArmedState). */
function armDetail(a: { assetId: number; side: "long" | "short"; thresholdBps: number; minBaseLots: bigint; maxBaseLots: bigint; maxSlippageBps: number; expiresAt: bigint }, m: MarketRef): string {
  const [k, v] = priceLimit(a.side, a.maxSlippageBps);
  return `${m.symbol} ${a.side}, below ${ratio(a.thresholdBps / 10_000)}, ${sizeRange(a.minBaseLots, a.maxBaseLots, m)}, ${k.toLowerCase()} ${v.replace(" at execution", "")}, until ${utc(Number(a.expiresAt))}.`;
}

const buffer = (x: Margin) => ratio(Number(x.ecQuoteLots) / Number(x.mmQuoteLots));

/**
 * H117, H118 (SPEC 8.3, draft 35): what was done and how much, from the program's log: the fill before
 * "of", the position before the execution after it ("Sold 0.11 of 0.22 SOL"). Without the market's
 * decimals in lots ("Sold 11 of 22 lots SOL").
 */
export function executionTitle(before: bigint, after: bigint, m: MarketRef): string {
  const verb = before < 0n ? "Bought back" : "Sold";
  const fill = abs(before) - abs(after);
  if (m.decimals === null) return `${verb} ${fill} of ${abs(before)} lots${m.symbol ? ` ${m.symbol}` : ""}`;
  return `${verb} ${units(fill, m.decimals)} of ${units(before, m.decimals)} ${m.symbol}`;
}
/** What an arming signed, from the rule on chain (same nonce) or its arm entry (H124, H125). */
export interface Arming {
  m: MarketRef;
  side: "long" | "short";
  minBaseLots: bigint;
  maxBaseLots: bigint;
}
const UNKNOWN_MARKET: MarketRef = { symbol: "", decimals: null };
/** marketRef's stand-in name ("market 5") for an asset id it cannot name counts as an unknown market. */
const knownMarket = (m: MarketRef) => m.symbol !== "" && !/^market \d+$/.test(m.symbol);

/**
 * H125 (SPEC 8.3, draft 36), H129 (draft 39): an execution whose log lines cannot be read says what happened as
 * far as its arming tells it, with the verbs of a readable receipt: "Sold SOL" for a long, "Bought back SOL" for a
 * short, "Reduced the position" where market or direction are not known. The note that the details could not be
 * read stays beside it.
 */
export function unreadTitle(a: Arming | undefined): string {
  if (!a || !knownMarket(a.m)) return "Reduced the position";
  return `${a.side === "long" ? "Sold" : "Bought back"} ${a.m.symbol}`;
}

function tripTitle(e: BoundEvent, a: Arming | undefined): string {
  return e.log.kind === "trip" ? executionTitle(e.log.before.baseLots, e.log.after.baseLots, a?.m ?? UNKNOWN_MARKET) : unreadTitle(a);
}

/** The tag of an entry of an earlier (or unknown) arming, the same on its log row and its receipt (H124). */
const earlierTag = (e: BoundEvent) => `Earlier arming${e.arming !== null ? ` (nonce ${e.arming})` : ""}`;

function eventTitle(row: LogRow, a: Arming | undefined): string {
  const e = row.event;
  if (e.failed) return row.label;
  if (e.instruction === "arm") return "Rule armed";
  if (e.instruction === "trip") return tripTitle(e, a);
  return e.log.kind === "disarm" ? "Rule disarmed, permission revoked" : "Rule disarmed";
}

function eventDetail(e: BoundEvent, marketOf: (assetId: number) => MarketRef, m: MarketRef): string {
  const l = e.log;
  if (l.kind === "arm") return armDetail(l, marketOf(l.assetId));
  if (l.kind === "trip") return `${position(l.before.baseLots, m)} → ${position(l.after.baseLots, m)}. Buffer ${buffer(l.before)} → ${buffer(l.after)}, recorded at execution.`;
  if (l.kind === "refused") return refusalText(l.code, l.reason);
  if (l.kind === "disarm") return "Rule account closed.";
  return e.failed ? "" : UNREADABLE_LOG;
}

// C1: the signature is escaped in both sinks, also after chain.ts dropped every one that is not a signature.
const link = (e: BoundEvent) => `<a class="txlink" href="${esc(explorer(e.signature))}" target="_blank" rel="noopener">${esc(short(e.signature))}</a>${e.blockTime ? ` <span class="txtime">${utc(e.blockTime)}</span>` : ""}`;

function eventRow(row: LogRow, marketOf: (assetId: number) => MarketRef, a: Arming | undefined): string {
  const e = row.event;
  const m = a?.m ?? UNKNOWN_MARKET;
  const earlier = row.earlier ? `<small class="tag">${esc(earlierTag(e))}</small>` : "";
  return `<div class="event${e.failed ? " failed" : ""}"><i></i><div><b>${esc(eventTitle(row, a))}</b>${earlier}<small>${esc(eventDetail(e, marketOf, m))}</small><small class="mono">${link(e)}</small></div></div>`;
}

/**
 * The receipt of an execution, worded from its own arming (H124: the last execution's receipt stays after a new
 * arming, so market, units and signed range never come from the rule now on chain). `tag`: its log row's tag.
 * H130 (SPEC 8.3, draft 39): a receipt with a tag is of an earlier arming and is headed "Execution receipt, earlier
 * rule"; "Execution receipt, rule used" stands only over the receipt of the current rule.
 */
function receipt(e: BoundEvent, a: Arming | undefined, tag: string): string {
  const l = e.log;
  const m = a?.m ?? UNKNOWN_MARKET;
  const head = `<section class="panel receipt"><div class="caption muted">Execution receipt, ${tag ? "earlier rule" : "rule used"}</div><h2 style="margin-top:8px">${esc(tripTitle(e, a))}</h2>${tag ? `<small class="tag">${esc(tag)}</small>` : ""}`;
  if (l.kind !== "trip") return `${head}<p class="bodycopy">${esc(UNREADABLE_LOG)} The rule's state comes from the rule account.</p>${pair("Transaction", link(e))}</section>`;
  const usd = (q: bigint) => quoteLotsToUsd(q);
  const before = { ec: usd(l.before.ecQuoteLots), mm: usd(l.before.mmQuoteLots) };
  const after = { ec: usd(l.after.ecQuoteLots), mm: usd(l.after.mmQuoteLots) };
  const fill = abs(l.before.baseLots) - abs(l.after.baseLots);
  return `${head}<div class="receiptvals"><div><small>Buffer before execution</small><b>${ratio(before.ec / before.mm)}</b></div><div><small>Buffer immediately after execution</small><b>${ratio(after.ec / after.mm)}</b></div></div>${pair("Actual fill / signed range", `${esc(qty(fill, m))} / ${a ? esc(sizeRange(a.minBaseLots, a.maxBaseLots, m)) : "—"}`)}${pair("Position (recorded)", esc(`${position(l.before.baseLots, m)} → ${position(l.after.baseLots, m)}`))}${pair("Effective collateral (recorded)", moneyPair(before.ec, after.ec))}${pair("Maintenance margin (recorded)", moneyPair(before.mm, after.mm))}${pair("Dollar buffer (recorded)", moneyPair(before.ec - before.mm, after.ec - after.mm))}${pair("Transaction", link(e))}</section>`;
}

export interface LiveInput {
  /** The program is deployed, so this account can be armed (REPORT-H7 task 1). */
  canArm?: boolean;
  /** H152: "none" while the deployment is unread: no button to the rule page. */
  ruleWay?: RuleWay;
  /** Already built by main.ts: heading with the account link, the snapshot bar, the footer. */
  heading: string;
  snapshotBar: string;
  footer: string;
  rule: RuleAccount | null;
  state: RuleView;
  /** The rule is still being read. */
  ruleReading: boolean;
  /** H138: the rule's state is not known (its read failed, or the rule is from before a transaction). */
  ruleUnknown?: boolean;
  events: BoundEvent[];
  eventsStatus: "ok" | "loading" | "error";
  /** H142, H144, H145: the last read of the activity failed; its reason. */
  readFailed?: boolean;
  activityError?: string;
  permission: PermissionState | undefined;
  leftover: bigint | null;
  markets: readonly MarketInfo[] | null;
  risks: ReadonlyMap<string, { assetId: number }> | null;
  /** null: the account has no open position (review H18). */
  bufferNow: number | null;
  bufferNote: string;
  owner: "none" | "other" | "owner";
  busy: string;
  revokeNotice: string;
}

/**
 * H138 (SPEC 8.1, last paragraph, draft 46): the rule is being read until the activity read (readActivity: the rule,
 * its transactions, its permission) has been applied. main.ts clears the events to read again: it starts over with an
 * empty state after loading and after "Refresh", and clears them after arming, disarming and revoking while it still
 * holds the rule of the read before. A read that ended with an error is not being read (the log says it failed).
 */
export const ruleBeingRead = (c: { events?: unknown; loadingActivity?: boolean }): boolean => c.events === undefined || !!c.loadingActivity;

/**
 * H138, a read that failed: the rule's state is not known when no read of it has answered, the last one failed, or
 * the rule main.ts holds is from before a transaction (ruleStale). Then "No rule armed" may not stand (SPEC 8.1:
 * only after a read that found no rule); the log says the read failed.
 */
export const ruleNotKnown = (c: { rule?: unknown; ruleStale?: boolean }): boolean => c.rule === undefined || c.rule === "error" || !!c.ruleStale;

/** H142, H144 (SPEC 8c): the value of a row whose read failed. */
const NOT_READ = "Could not be read";
/** H145 (SPEC 8c): only the reading of the activity failed. */
export const ACTIVITY_NOT_READ = "Could not read the activity from chain. The account is loaded; rule, permission and executions are unknown until the next read.";

export function liveActivityHtml(i: LiveInput): string {
  const nowText = i.bufferNow === null ? "No open position" : ratio(i.bufferNow);
  const rr = i.rule;
  // H152 (SPEC 8c): while the deployment is unread, no button leads to the rule page.
  const toRule = i.ruleWay === "none" ? "" : `<div class="actionlist"><button class="darkbtn" data-nav="rule">${ruleAction(!!i.canArm)}</button></div>`;
  const marketOf = (assetId: number) => marketRef(assetId, i.markets, i.risks);
  const m = marketOf(rr?.assetId ?? 0);
  // The trip log line names no market: each execution entry takes its arming's market, side and signed range,
  // from the rule on chain (same nonce) or else the arm entry with that nonce; unknown arming: raw lots, no symbol.
  const armings = new Map<bigint, Arming>();
  if (rr) armings.set(rr.nonce, { m, side: rr.side, minBaseLots: rr.minBaseLots, maxBaseLots: rr.maxBaseLots });
  for (const e of i.events)
    if (!e.failed && e.log.kind === "arm" && !armings.has(e.log.nonce))
      armings.set(e.log.nonce, { m: marketOf(e.log.assetId), side: e.log.side, minBaseLots: e.log.minBaseLots, maxBaseLots: e.log.maxBaseLots });
  const armingOf = (e: BoundEvent): Arming | undefined => (e.arming !== null ? armings.get(e.arming) : undefined);
  const exec = currentExecution(i.events, rr);
  const executed = exec !== null && i.state !== "armed";
  // H124 (SPEC 8.3, draft 36): the receipt of the last confirmed execution stays after a new arming or a
  // disarming, below the rule on chain, with the tag of its log row.
  const last = lastExecution(i.events, rr);
  const kept = !executed && last ? receipt(last.event, armingOf(last.event), last.earlier ? earlierTag(last.event) : "") : "";
  // H25 (SPEC 8b): the receipt of the current execution is the page's dark area (activityLayoutHtml).
  let main = "";
  // H138: while the rule is read, "Reading the rule…" in place of its state, and no way to the rule page; the rule
  // main.ts may still hold is the one of the read before.
  if (i.ruleReading) main = `<section class="panel" aria-busy="true"><div class="phead">${icon("doc")}<h2>Reading the rule…</h2></div></section>`;
  // H142, H144 (SPEC 8c): after a read that failed, no rule state; the message stands above the log.
  else if (i.readFailed) main = "";
  // H138: after a read that failed, no rule state and no way to the rule page; no new wording.
  else if (i.ruleUnknown) main = "";
  else if (executed) main = "";
  else if (rr) {
    const head = i.state === "armed" ? "Rule armed" : i.state === "expired" ? "Rule expired" : ruleLine("tripped");
    const expiredNote =
      i.state === "expired"
        ? `<p class="bodycopy">This rule is past its expiry: it can no longer execute, and arming a new rule replaces it.</p>${toRule}`
        : "";
    const [k, v] = priceLimit(rr.side, rr.maxSlippageBps);
    const max = rr.side === "long" ? "sell" : "buy back";
    main = `<section class="summary"><div class="state">${esc(head)}</div><p class="phrase">If the buffer falls below <b class="trig">${ratio(rr.thresholdBps / 10_000)}</b>, ${max} up to <b>${esc(qty(rr.maxBaseLots, m))}${m.decimals === null ? ` ${esc(m.symbol)}` : ""}</b>. Once.</p>${pair("Account buffer now", nowText)}${pair("Minimum fill", esc(qty(rr.minBaseLots, m)))}${pair(esc(k), esc(v))}${pair("Expires", utc(Number(rr.expiresAt)))}${expiredNote}</section>`;
  } else
    main = `<section class="panel"><div class="phead">${icon("doc")}<h2>No rule armed</h2></div><p class="bodycopy">There is no Breaker rule for this account on chain.</p>${toRule}</section>`;
  main += kept;
  const walletGate = i.owner === "none" ? `<button class="lightbtn" id="connect">Connect wallet</button>` : i.owner === "other"
        ? // H149 (SPEC 8c "Wallet"): the way away from another wallet, and "Connect wallet" again.
          `<span class="reason">${OTHER_WALLET}</span><button class="lightbtn" id="connect">Connect wallet</button>`
        : "";
  const revokeBlock = rr
    ? i.owner === "owner"
      ? `<button class="lightbtn" id="revoke" ${i.busy ? "disabled" : ""}>Disarm and revoke</button>`
      : walletGate
    : i.leftover != null
      ? i.owner === "owner"
        ? `<button class="lightbtn" id="revokeleft" ${i.busy ? "disabled" : ""}>Revoke permission</button>`
        : walletGate
      : "";
  // H153, H146 (SPEC 8c): while the rule is being read, no value of the read before.
  const permText = i.readFailed ? NOT_READ : i.ruleReading ? "Reading…" : !rr && i.leftover != null ? `Granted, rule disarmed (arming nonce ${i.leftover})` : permissionLine(i.permission);
  const lastExec = i.readFailed
    ? NOT_READ
    : i.ruleReading
    ? "Reading…"
    : last
    ? `<a class="txlink" href="${esc(explorer(last.event.signature))}" target="_blank" rel="noopener">${last.event.blockTime ? utc(last.event.blockTime) : esc(short(last.event.signature))}</a>${last.earlier ? " (earlier arming)" : ""}`
    : i.eventsStatus === "loading"
      ? "Reading…"
      : "None";
  const keeper = `<div class="sectionhead"><h2>Keeper</h2></div>${pair("Last observed", esc(LAST_OBSERVED))}${pair("Last confirmed execution", lastExec)}`;
  const authority = `<p class="reason" style="margin-top:6px">${esc(i.busy)}</p><div id="error" class="error" role="status">${esc(i.revokeNotice)}</div>`;
  const log =
    i.eventsStatus === "error"
      ? ""
      : i.eventsStatus === "loading" && i.events.length === 0
        ? '<p class="loading">Reading confirmed transactions…</p>'
        : i.events.length === 0
          ? '<p class="bodycopy">No confirmed Breaker transactions for this account.</p>'
          : logEntries(i.events, rr)
              .map((row) => eventRow(row, marketOf, armingOf(row.event)))
              .join("");
  const showAfter = executed && exec.log.kind === "trip";
  const bufferValue = showAfter && exec.log.kind === "trip" ? buffer(exec.log.after) : nowText;
  const lines = statusLines([
    // H25 ledger (SPEC 8b, H121): the sentence that the rule is used up stands beside the receipt with "Arm a new rule" (was the Rule row's hint).
    { label: "Rule", value: i.readFailed ? NOT_READ : i.ruleReading ? "Reading…" : ruleLine(i.state) },
    { label: "Trading permission", value: permText, action: revokeBlock ? (revokeBlock === walletGate && i.owner === "none" ? `<div class="actcol"><div class="btnrow">${revokeBlock}</div>${PAGE_WAITLINE}</div>` : `<div class="btnrow">${revokeBlock}</div>`) : "" },
    { label: showAfter ? "Buffer immediately after execution" : "Account buffer now", value: bufferValue, note: showAfter ? "Recorded at execution" : i.bufferNote },
  ]);
  return activityLayoutHtml({
    head: `${i.heading}${i.snapshotBar}`,
    receipt: executed ? receipt(exec, armingOf(exec), "") : "",
    usedUp: !i.ruleReading && !i.ruleUnknown && !i.readFailed && i.state === "tripped",
    alert: i.readFailed
      ? `<div class="snapshot warn" role="alert"><div><strong>${esc(ACTIVITY_NOT_READ)}</strong><small class="note">${esc(i.activityError ?? "")}</small></div><button class="lightbtn" id="refreshactivity">Refresh</button></div>`
      : "",
    canArm: !!i.canArm,
    ruleWay: i.ruleWay,
    left: `${main}${keeper}`,
    log,
    logNote: `<p class="note" style="margin-top:10px">Confirmed transactions that call Breaker with this account's rule. Failed ones: the five most recent.</p>`,
    rows: lines,
    after: authority,
    foot: i.footer,
  });
}
