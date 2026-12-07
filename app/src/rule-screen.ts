// The rule screen's markup (SPEC.md 8.2) as functions of their input, so
// main.ts and the measurement's account fixture render the same page. No
// state: main.ts passes what it holds (form, gate result, chain reads).

import { defaultPriceLimitBps, highestAcceptedBps, MAX_MAINTENANCE_FACTOR_BPS, TAKER_FEE_MICRO } from "../../packages/core/src/cap";
import type { DeploymentRecord } from "../../packages/core/src/deployment";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { evaluate, tripPoint, withRule, type RuleOptions, type Scenario, type StressAccount } from "../../packages/core/src/stress";
import { lotsFromUnits, unitsFromLots } from "../../packages/core/src/units";
import type { Leg } from "./account";
import type { Deployment, MarketRisk } from "./chain";
import { deploymentStatus, lotUnits, type Draft, type Parsed } from "./rule-form";
import { breakerLimits, consequence, PHOENIX_GRANTS, priceLimitLine, utc, worstOutcome, type Field } from "./rule-view";
import { bufferScale } from "./account-page";
import { esc, icon, keep, pair, ratio } from "./html";

export const expiryUnix = (days: number) => Math.floor(Date.now() / 1000) + days * 86_400;

export function summaryHtml(p: Parsed | null, days: number, legs: Leg[]): string {
  if (!p) return `<p class="phrase">Complete the form to see the rule.</p>`;
  const [first, ...rest] = consequence(
    p,
    legs.filter((l) => l.symbol !== p.leg.symbol),
  );
  // SPEC 8b: the sentence on liquidation stands once in the dark area, after the scale (CANNOT_PREVENT).
  const others = rest.filter((s) => s !== "An armed rule cannot prevent liquidation in every price path.");
  return `<p class="phrase">${keep(first!)}</p><p class="consequence">${others.map((s) => (s.startsWith("This rule can close") ? `<b>${keep(s)}</b>` : keep(s))).join(" ")}</p><p class="consequence"><b>${esc(priceLimitLine(p.leg.side, p.limitBps))}</b> Until ${esc(utc(expiryUnix(days)))}.</p>`;
}

/** SPEC 8b "Rule page": the last line of the page's dark area. */
export const CANNOT_PREVENT = "A rule cannot prevent liquidation in every price path.";

/** SPEC 8b: the scale of the dark area, as under "Buffer now", with "Your trigger" at the form's trigger and "Now" at the buffer now. */
export function ruleScaleHtml(p: Parsed | null, account: StressAccount, opening: Scenario): string {
  if (!p) return "";
  return bufferScale(evaluate(account, opening, 0).buffer, p.thresholdBps / 10_000, "armed", true);
}

/**
 * SPEC 8b card "After a sale": the buffer right after a sale at the trigger in the opening scenario, and from what
 * value: the same model as the position's line (choicesHtml) and the stress test's rule line, for the form's
 * maximum. Simulated; on a loaded account the scenario is named, as at the worst accepted fill.
 */
export function afterSaleHtml(p: Parsed | null, account: StressAccount, opening: Scenario, opts: RuleOptions, kind: "demo" | "account"): string {
  if (!p) return "";
  const rule = { symbol: p.leg.symbol, maxUnits: p.maxUnits, threshold: p.thresholdBps / 10_000 };
  const at = tripPoint(account, opening, rule, opts.step);
  if (at === null) return `<p>The scenario does not reach the trigger (simulated).</p>`;
  const after = withRule(account, opening, at, rule, at, opts)!.bufferAfterTrip;
  const before = evaluate(account, opening, at).buffer;
  return `<p class="big">${after.toFixed(2)}×</p><p>from ${before.toFixed(2)}× at the trigger (simulated)${kind === "demo" ? "" : `. Scenario: “${esc(opening.label)}”.`}</p>`;
}

export function worstHtml(p: Parsed | null, account: StressAccount, scenario: Scenario, opts: RuleOptions, kind: "demo" | "account"): string {
  if (!p) return "";
  const w = worstOutcome(account, scenario, p, opts);
  return `<p class="big">${w.value}</p><p>${keep(w.text)}${kind === "demo" ? "" : ` Scenario: “${esc(scenario.label)}”.`}</p>`;
}

/**
 * The help text of the form, split by where it stands (review H12): the
 * markets at "Position to reduce", the cap at "Price limit", the rest folded
 * under "About these limits". `risksLoading`: a real account whose market
 * risks are still being read.
 */
export function helpNotes(
  l: Leg | undefined,
  r: MarketRisk | null,
  kind: "demo" | "account",
  risksLoading: boolean,
  risksReadAt?: number,
): { markets: string; cap: string; rest: string; why: string } {
  // Review H14a, then the markets note (H17: without its second half, which repeated H14a).
  const markets =
    "One rule reduces one position, once. Your other positions are not touched and still count toward the buffer. Only crypto positions (SOL, BTC, ETH) can be reduced in v1.";
  if (!l) return { markets, cap: "", rest: "", why: "" };
  const rest = `The rule applies to whatever ${esc(l.symbol)} ${l.side} position is open when it executes, until it expires, including one you close and open again.`;
  if (!r) return { markets, cap: kind === "account" && risksLoading ? READING_CAP : "The price cap could not be read from chain; arming is disabled.", rest, why: "" };
  // REPORT-H11 task 3 (H56), SPEC 8.2 and 9 (draft 25): at the field only the cap; why it exists, and
  // the values it was calculated with, under "About these limits". `arm` uses the smaller of 50% and
  // the stored maintenance factor (packages/core/src/cap.ts), so the page names the one used.
  const h = highestAcceptedBps(r.maxLeverage, r.maintenanceFactorBps);
  const sym = esc(l.symbol);
  const src =
    kind === "demo"
      ? "mainnet values, read from chain on 2 December 2026"
      : `read from the perp asset map on chain${risksReadAt === undefined ? "" : ` at ${utc(Math.floor(risksReadAt / 1000))}`}`;
  const usedBps = Math.min(r.maintenanceFactorBps, MAX_MAINTENANCE_FACTOR_BPS);
  // REPORT-H12 task 5 (H69), SPEC 8.2 and 9 (draft 27): leverage and maintenance factor are read from
  // chain, with the date; the taker fee is a fixed value in the program (TAKER_FEE_MICRO), not read.
  const stored = usedBps !== r.maintenanceFactorBps ? `; stored ${(r.maintenanceFactorBps / 100).toFixed(0)}%, the cap uses at most 50%` : "";
  const read = `${r.maxLeverage}× leverage and maintenance factor ${(usedBps / 100).toFixed(0)}% (${src}${stored})`;
  const fee = `a taker fee of ${Number(TAKER_FEE_MICRO) / 10_000}% (a fixed value in the Breaker program, not read from chain)`;
  const freed = ((usedBps / 100) / Number(r.maxLeverage)).toFixed(2);
  const why =
    h === null
      ? ""
      : `The price limit has a cap because a sale at the limit lowers the collateral value by the price difference plus the taker fee, ` +
        `and lowers the maintenance margin by the maintenance factor divided by the leverage. ` +
        `With ${read} and ${fee}, a sale of ${sym} lowers the maintenance margin by ${freed}% of the value sold, so the price limit plus the taker fee must stay below ${freed}%: for ${sym} the cap is ${(h / 100).toFixed(2)}%. ` +
        `With these values a fill at the price limit still raises the dollar buffer. ` +
        `Arming checks the cap again with the leverage and maintenance factor on chain at that moment.`;
  return {
    markets,
    cap: h === null ? `For ${sym} no price limit is within the cap.` : `For ${sym} the price limit can be at most ${(h / 100).toFixed(2)}%.`,
    rest,
    why,
  };
}

export function limitsHtml(p: Parsed | null, accountName: string, days: number, kind: "demo" | "account"): string {
  if (!p) return `<p class="note">Complete the form to see the limits.</p>`;
  return breakerLimits(p, accountName, expiryUnix(days))
    .map(([k, v]) => pair(k, k === "Account" && kind === "account" ? `<span class="addr">${esc(v)}</span>` : esc(v)))
    .join("");
}

const CHECK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>';
const CAUTION = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path d="M10 6v5"/><path d="M10 13.8v.2"/></svg>';
/**
 * REPORT-H11 task 7 (H60), SPEC 8.2 (draft 25): one plain sentence first, then Phoenix's own terms; body text.
 * SPEC 8b: the same words split into lines, protections with a check mark (the permission cannot withdraw) and
 * limits with a caution mark. Shared by "What you sign" on the page and the confirm step before the wallet.
 */
export function permissionLinesHtml(symbol: string | undefined): string {
  return (
    `<p class="permtext">You allow an address that only the Breaker program can sign for to place one order for this wallet, until the rule expires.</p>` +
    `<ul class="signlines">${PHOENIX_GRANTS(symbol ?? "this market")
      .map((s) => (s === "The permission cannot withdraw." ? `<li class="yes">${CHECK}<span>${esc(s)}</span></li>` : `<li class="caution">${CAUTION}<span>${esc(s)}</span></li>`))
      .join("")}</ul><p class="permtext">Phoenix calls this position authority.</p>`
  );
}
// H94 (SPEC 8.2, draft 31): the block opens with this sentence, verbatim. The page never asks the trader to
// set aside what a wallet shows (checked in test/rule-costs.test.ts).
export const DEPLOYMENT_LEAD =
  "This site and this program are new, so your wallet may show a warning before you sign. Below is what you can check yourself: the program, the recorded build and who can change the code.";
/** SPEC 8b: the deployment block is a row in "What you sign" that opens today's block. */
export const deploymentRowHtml = (rows: string) => `<details class="deployrow"><summary>Deployment</summary><p class="permtext">${esc(DEPLOYMENT_LEAD)}</p>${rows}</details>`;

// H97 (SPEC 8.2, draft 32): what arming costs besides the transaction fee. Rents measured on chain on
// 4 December 2026 (review/REPORT-FIRST-RULE.md): rule account 1,422,400 lamports, returned by disarm;
// a new Phoenix permission account 1,503,680 lamports, not returned by revoking (the account stays open).
export const RULE_RENT_LAMPORTS = 1_422_400;
export const PERMISSION_RENT_LAMPORTS = 1_503_680;
const sol = (lamports: number) => (lamports / 1e9).toFixed(4);
export const ARM_COST =
  `Besides the transaction fee, arming pays rent for two accounts: about ${sol(RULE_RENT_LAMPORTS)} SOL for the rule account, which comes back when you disarm, ` +
  `and about ${sol(PERMISSION_RENT_LAMPORTS)} SOL for a new Phoenix permission account (read on 4 December 2026), which revoking does not return.`;

export interface RuleScreenInput {
  kind: "demo" | "account";
  /** main.ts's page head: trail with the account name, h1, optional lede. */
  heading: (name: string, action?: string, lede?: string) => string;
  snapshot: string;
  footer: string;
  legs: Leg[];
  draft: Draft;
  form: { ok: Parsed | null; error: string; field?: Field };
  /** The gate's reason (empty for the demo or when the form has an error). */
  blocker: string;
  busy: string;
  /** H147: the message of the last arming that failed (SPEC 8c, 8d); drawn on every redraw, so a redraw keeps it. */
  notice?: string;
  /** Risk of the selected market; null if unknown. */
  risk: MarketRisk | null;
  risksLoading: boolean;
  account: StressAccount;
  /** When the market risks were read (ms), for the cap's derivation; undefined for the sample. */
  risksReadAt?: number;
  /** The scenario the stress test opens with (review H14c); the worst accepted fill is computed in it (H11). */
  opening: Scenario;
  opts: RuleOptions;
  accountName: string;
  /** Deployment rows (pair markup). */
  deployment: string;
}

/**
 * REPORT-H4 item 1: the price limit stays empty until the market's risk values
 * are read. Until then (`cap` "reading"), or if they could not be read
 * ("missing"), the empty field is not the trader's error: no field is marked,
 * the reason line names the cap, and with an error set the button stays
 * disabled. Once read ("read"), an empty field is an error as usual.
 */
export type CapState = "reading" | "missing" | "read";
export function whileRisksRead<T extends { ok: Parsed | null; error: string; field?: Field }>(form: T, draft: Draft, cap: CapState): T {
  if (cap === "read" || draft.limit.trim() !== "" || form.field !== "limit") return form;
  return { ...form, ok: null, error: cap === "reading" ? READING_CAP : CAP_UNREAD, field: undefined };
}
export const READING_CAP = "Reading the price cap from chain…";
/** rule-form.ts's gate says the same when the cap is missing. */
export const CAP_UNREAD = "The price cap could not be read from chain.";

export const ruleHint = (kind: "demo" | "account") => (kind === "demo" ? "A local example: nothing is signed or sent." : "Your wallet is asked only when you confirm.");

export function ruleScreenHtml(i: RuleScreenInput): string {
  const { kind, draft } = i;
  const reducible = i.legs.filter((l) => l.reducible);
  if (kind === "account" && reducible.length === 0)
    return `${i.heading("Your rule")}${i.snapshot}<section class="panel"><h2>No position to reduce</h2><p class="bodycopy">v1 reduces crypto positions (SOL, BTC and ETH) in the cross-margin account. This account has none; its other positions still count toward the buffer on the stress test.</p></section>${i.footer}`;
  const cap: CapState = kind !== "account" ? "read" : i.risksLoading ? "reading" : i.risk ? "read" : "missing";
  const { ok, error, field: bad } = whileRisksRead(i.form, draft, cap);
  const blocker = i.blocker;
  const l = i.legs.find((x) => x.symbol === draft.symbol);
  const symbolUnit = l ? esc(l.symbol) : "";
  const notes = helpNotes(l, i.risk, kind, i.risksLoading, i.risksReadAt);
  const hints: Partial<Record<Field, string>> = { symbol: notes.markets, limit: notes.cap };
  const described = (key: Field) => (hints[key] ? `hint-${key} err-${key}` : `err-${key}`);
  // Review H15: a field's hint stands in a full-width block right under the field's row, so no
  // field leaves a gap beside it; on a phone it follows the field (grid-auto-flow: dense).
  const label = (key: Field, text: string, control: string) =>
    // for: the trigger's label also holds the − and + buttons; it names the field (H25).
    `<div class="field"><label for="${key}" class="${bad === key ? "bad" : ""}">${text}${control}<span class="fielderror" id="err-${key}" role="status">${bad === key ? esc(error) : ""}</span></label></div>`;
  const wide = (key: Field, extra = "") => (hints[key] || extra ? `<div class="fieldwide">${hints[key] ? `<small class="fieldhint" id="hint-${key}">${hints[key]}</small>` : ""}${extra}</div>` : "");
  // Text, not type="number": a number field shows the browser's own decimal separator (review H11).
  const num = (key: Field & keyof Draft) =>
    `<input id="${key}" name="${key}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" required value="${esc(String(draft[key]))}" aria-describedby="${described(key)}">`;
  const limitText = l?.side === "short" ? "Price limit (% above the mark)" : "Price limit (% below the mark)";
  const demo = kind === "demo";
  // SPEC 8b: on the sample the main button reads "Load your account to arm" and opens the address form; the local
  // example ("Arm demo rule", screen 2's sample action) stays beside it (REPORT-H25 names the open question).
  const action = demo
    ? `<button type="button" class="darkbtn" id="loadtoarm">Load your account to arm</button><button class="lightbtn" id="arm" ${error ? "disabled" : ""}>Arm demo rule</button>`
    : `<button class="darkbtn" id="arm" ${blocker || error || i.busy ? "disabled" : ""}>Review rule</button>`;
  const hint = ruleHint(kind);
  // SPEC 8b: the trigger with − and + beside its field (steps of 0.05×; main.ts writes the step into the field).
  const stepper =
    `<div class="stepper"><button type="button" class="stepbtn" data-threshold-step="-1" aria-label="Lower the trigger by 0.05">−</button>` +
    `${num("threshold")}<button type="button" class="stepbtn" data-threshold-step="1" aria-label="Raise the trigger by 0.05">+</button></div>`;
  // SPEC 8b: the expiry as three segments; radio buttons named "days" in a group with the field's id.
  const days =
    `<div class="segments" id="days" role="radiogroup" aria-labelledby="dayslabel">` +
    [1, 3, 7].map((n) => `<label class="segment"><input type="radio" name="days" id="days-${n}" value="${n}"${n === draft.days ? " checked" : ""}><span>${n}${n === 1 ? " day" : " days"}</span></label>`).join("") +
    `</div>`;
  return (
    i.heading("Your rule", demo ? `<p class="samplechip">Preview with the sample</p>` : "") +
    i.snapshot +
    // SPEC 8b: the dark area (consequence, scale, the sentence on liquidation), the form, the two cards, "What you
    // sign" (on the page from 900 px, a row that opens it as a sheet below), the reason and the buttons.
    `<div class="rulepage"><div class="ruleright"><section class="rulesum" aria-label="Consequence"><div id="summary">${summaryHtml(ok, draft.days, i.legs)}</div>` +
    `<div id="rulescale">${ruleScaleHtml(ok, i.account, i.opening)}</div><p class="cannotprevent">${CANNOT_PREVENT}</p></section>` +
    `<div class="rulecards"><section class="card aftersale"><h2>After a sale</h2><div id="aftersale">${afterSaleHtml(ok, i.account, i.opening, i.opts, kind)}</div></section>` +
    `<section class="card worstcard"><h2>Worst accepted fill</h2><div id="worst">${worstHtml(ok, i.account, i.opening, i.opts, kind)}</div></section></div>` +
    `<section class="whatsign" aria-labelledby="signtitle"><h2 id="signtitle">What you sign</h2><h3>Limits enforced by Breaker</h3><div id="limits">${limitsHtml(ok, i.accountName, draft.days, kind)}</div>` +
    `<h3>Permission you grant on Phoenix</h3>${permissionLinesHtml(l?.symbol)}${deploymentRowHtml(i.deployment)}</section>` +
    `<button type="button" class="signrowbtn" id="whatyousign">What you sign</button></div>` +
    `<div class="ruleleft"><section class="ruleformcard" aria-label="Execution limits"><form id="ruleform" novalidate><div class="fields">` +
    label("threshold", "Trigger (buffer below, × maintenance)", stepper) +
    label(
      "symbol",
      "Position to reduce",
      `<select name="symbol" id="symbol" aria-describedby="${described("symbol")}">${i.legs
        .map((x) => `<option value="${esc(x.symbol)}" ${x.symbol === draft.symbol ? "selected" : ""} ${x.reducible ? "" : "disabled"}>${esc(x.symbol)} ${x.side}${x.reducible ? "" : " (not crypto, not reducible in v1)"}</option>`)
        .join("")}</select>`,
    ) +
    wide("symbol", `<div class="choices" id="choices">${choicesHtml(i.legs, draft.threshold, i.account, i.opening, i.opts)}</div>`) +
    label("max", `Maximum sale${symbolUnit ? ` (${symbolUnit})` : ""}`, num("max")) +
    label("min", `Minimum fill${symbolUnit ? ` (${symbolUnit})` : ""}`, num("min")) +
    label("limit", limitText, num("limit")) +
    wide("limit") +
    `<div class="field"><div class="daysfield"><span class="dayslabel" id="dayslabel">Expires after</span>${days}</div></div>` +
    `</div>${notes.rest ? `<details class="about"><summary>About these limits</summary><p>${notes.rest}</p>${notes.why ? `<p>${notes.why}</p>` : ""}</details>` : ""}</form></section>` +
    `<div class="signrow signbar"><small class="reason" id="reason">${esc(error || blocker || i.busy || hint)}</small><div class="btnrow">${action}</div>` +
    // H97: on the account page only; the demo button signs and spends nothing.
    (demo ? "" : `<p class="note armcost">${esc(ARM_COST)}</p>`) +
    `</div><div id="error" class="error" role="status">${esc(i.notice ?? "")}</div></div></div>` +
    i.footer
  );
}

/**
 * Review H13: the sizes a position starts with. Maximum: half the position,
 * rounded down to lots; the whole position if half is under one lot.
 * Minimum: 80% of the maximum, rounded up to lots.
 */
export function defaultSizeLots(positionLots: bigint): { maxLots: bigint; minLots: bigint } {
  const lots = positionLots < 0n ? -positionLots : positionLots;
  const maxLots = lots / 2n >= 1n ? lots / 2n : lots;
  return { maxLots, minLots: (maxLots * 8n + 9n) / 10n };
}

/** The form's first values for a real account: the largest reducible position. */
export function accountDraft(legs: Leg[]): Draft {
  const pick = [...legs].filter((l) => l.reducible).sort((a, b) => b.notional - a.notional)[0];
  // REPORT-H4 item 1: the price limit stays empty until the market's risk values are read (limitWhenRisksRead).
  if (!pick) return { threshold: "2.2", symbol: "", max: "", min: "", limit: "", days: 7 };
  const { maxLots, minLots } = defaultSizeLots(pick.lots);
  return {
    threshold: "2.2",
    symbol: pick.symbol,
    max: String(unitsFromLots(maxLots, lotUnits(pick))),
    min: String(unitsFromLots(minLots, lotUnits(pick))),
    limit: "",
    days: 7,
  };
}

/** The Deployment rows: program ID, on chain, upgrade authority, build commit. */
export function deploymentRowsHtml(kind: "demo" | "account", record: DeploymentRecord | null, d: Deployment | "error" | undefined): string {
  const st = kind === "demo" && record ? { deployed: false, label: "Load an account to read from chain" } : deploymentStatus(record, d);
  const authority = st.deployed && d && d !== "error" ? (d.upgradeAuthority ? `<span class="addr">${d.upgradeAuthority}</span>` : "None (frozen)") : st.label;
  const commit = record ? `<span class="addr">${esc(record.commit)}</span> (recorded in the repo, deployments/mainnet.json)` : "None recorded";
  return (
    pair("Program ID", `<span class="addr">${BREAKER_PROGRAM_ID}</span>`) +
    pair("On chain", st.label) +
    pair("Upgrade authority", authority) +
    pair("Build commit", commit)
  );
}

/** The form after choosing another position: its sizes and the market's default price limit. */
export function draftForLeg(draft: Draft, l: Leg, r: MarketRisk | null): Draft {
  const { maxLots, minLots } = defaultSizeLots(l.lots);
  const units = lotUnits(l);
  const def = r ? defaultPriceLimitBps(r.maxLeverage, r.maintenanceFactorBps) : null;
  return {
    ...draft,
    symbol: l.symbol,
    max: String(unitsFromLots(maxLots, units)),
    min: String(unitsFromLots(minLots, units)),
    // Without the market's risk values the field stays empty until they are read (REPORT-H4 item 1).
    limit: def === null ? "" : (def / 100).toFixed(2),
  };
}

/**
 * Review H14c, SPEC 8.2: for each position that can be reduced, the buffer
 * right after selling half of it (defaultSizeLots: the whole position if half
 * is under one lot) where the opening scenario crosses the trigger. The same
 * model as the stress test's rule line and the comparison: tripPoint, then
 * withRule's buffer right after the one sale.
 */
export function choicesHtml(legs: Leg[], thresholdText: string, account: StressAccount, opening: Scenario, opts: RuleOptions): string {
  const t = thresholdText.trim() === "" ? NaN : Number(thresholdText);
  if (!Number.isFinite(t) || Math.round(t * 10_000) <= 10_000) return `<small class="fieldhint">Enter a trigger above 1.00× to see the buffer after the sale.</small>`;
  const rows = legs
    .filter((l) => l.reducible)
    .map((l) => {
      const { maxLots } = defaultSizeLots(l.lots);
      const whole = maxLots === (l.lots < 0n ? -l.lots : l.lots);
      const units = unitsFromLots(maxLots, lotUnits(l));
      const rule = { symbol: l.symbol, maxUnits: units, threshold: t };
      const at = tripPoint(account, opening, rule, opts.step);
      const name = `${esc(l.symbol)} ${l.side}`;
      if (at === null) return `<li>${name}: the scenario does not reach the trigger.</li>`;
      const after = withRule(account, opening, at, rule, at, opts)!.bufferAfterTrip;
      const amount = Math.abs(units).toLocaleString("en-US", { maximumFractionDigits: l.baseLotsDecimals });
      return `<li>${name}: ${l.side === "long" ? "selling" : "buying back"} ${whole ? "all" : "half"}, ${amount} ${esc(l.symbol)} → ${after.toFixed(2)}×</li>`;
    })
    .join("");
  return `<small class="fieldhint">Buffer right after the sale at the trigger, scenario “${esc(opening.label)}” (simulated):</small><ul>${rows}</ul>`;
}

/**
 * Review H16, SPEC 8.2: once the market risks are read, the price limit of
 * the chosen market's default (1.5% or the cap rounded down to 0.1%). A value
 * the trader typed (`typed`) is never replaced.
 */
export function limitWhenRisksRead(draft: Draft, risks: Map<string, MarketRisk>, typed: boolean): Draft {
  if (typed) return draft;
  const r = risks.get(draft.symbol);
  const def = r ? defaultPriceLimitBps(r.maxLeverage, r.maintenanceFactorBps) : null;
  return def === null ? draft : { ...draft, limit: (def / 100).toFixed(2) };
}

/**
 * REPORT-H4 item 2, SPEC 8.2: Refresh keeps every value the trader typed
 * (`typed`); the other fields get the defaults of the new snapshot (the price
 * limit of the same position stays as shown until the risk values are read). Sizes are in the units of their
 * position, so typed sizes keep that position chosen. A kept value that no
 * longer fits is reported by the normal validation.
 */
export function refreshedDraft(old: Draft, typed: ReadonlySet<Field>, legs: Leg[]): Draft {
  let next = accountDraft(legs);
  // The position shown stays while it is open, even if another one became the largest (the form
  // resets only for another account); a typed one stays even when it is gone.
  const shown = legs.find((x) => x.symbol === old.symbol && x.reducible);
  if (shown) next = draftForLeg(next, shown, null);
  else if (typed.has("symbol") || typed.has("max") || typed.has("min")) next = { ...next, symbol: old.symbol };
  const out: Draft = { ...next };
  for (const f of typed) (out as unknown as Record<Field, string | number>)[f] = old[f];
  // An untyped price limit of the same position is the default already shown: it stays, so the
  // field is not blanked and filled again (item 1); limitWhenRisksRead sets it once more when read.
  if (!typed.has("limit") && out.symbol === old.symbol) out.limit = old.limit;
  // REPORT-H5 H24: a typed maximum with an untyped minimum keeps the minimum at 80% of it.
  return minFollowingMax(out, typed, legs.find((x) => x.symbol === out.symbol));
}

/**
 * REPORT-H4 item 1, seen in the running app: during Refresh the kept price
 * limit is valid, so the gate (rule-form.ts, unchanged) runs while the market's
 * risk values are still being read and reports the missing cap as a failure.
 * Until they are read, that reason says they are being read.
 */
/** H148 (SPEC 8c): arming waits for the rule; the two reasons on the rule page and at the confirm step. */
export const RULE_READING = "Reading the rule…";
export const RULE_UNREAD = "The rule could not be read. Refresh to try again.";

export function blockerWhileRisksRead(blocker: string, risksLoading: boolean): string {
  return risksLoading && blocker === CAP_UNREAD ? READING_CAP : blocker;
}

/**
 * REPORT-H5 H24, SPEC 8.2: if the trader typed the maximum and not the
 * minimum, the minimum is 80% of the typed maximum, rounded up to lots (the
 * maximum counted in whole lots, as the form parses it). A maximum that is not
 * a size of at least one lot leaves the minimum as it is; validation reports it.
 */
export function minFollowingMax(draft: Draft, typed: ReadonlySet<Field>, leg: Leg | undefined): Draft {
  if (!leg || !typed.has("max") || typed.has("min")) return draft;
  let maxLots: bigint;
  try {
    maxLots = lotsFromUnits(draft.max, lotUnits(leg));
  } catch {
    return draft;
  }
  if (maxLots <= 0n) return draft;
  return { ...draft, min: String(unitsFromLots((maxLots * 8n + 9n) / 10n, lotUnits(leg))) };
}
