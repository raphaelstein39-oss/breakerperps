// The activity screen's words (SPEC.md section 8.3, design handoff screen 3)
// and the sample account's local demo: "Arm demo rule", "Simulate fill",
// "Try thin liquidity" and revoke, as a small state machine. Nothing here is
// signed or sent, and this module imports no gate, wallet, transaction or
// chain code (test/demo-activity.test.ts checks its imports).
//
// Differences from the saved preview (design/moss/README.md): the
// permission is used up after an execution (3); the demo does not refuse
// below 1.00×, because the program does not (4, gate test G8); the receipt
// is the comparison's sale (7): the fill happens where the rule trips, the
// first 0.1-point step below the trigger, as the keeper would send it.

import type { PermissionState } from "../../packages/core/src/permission-state";
import { DEMO_ACCOUNT, DEMO_RULE_OPTIONS } from "../../packages/core/src/demo";
import { evaluate, tripPoint, withRule, type Scenario } from "../../packages/core/src/stress";
import { priceLimitLine, utc } from "./wording";
import { moveLabel } from "./stress-view";

const ratio = (n: number) => n.toFixed(2) + "×";
const dollar = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const LOCAL = "Local example";

/** H121 (SPEC 8.3, draft 35): said beside "Executed once". */
export const USED_UP = "The rule is used up. To stay protected, arm a new rule.";

export function ruleLine(state: "armed" | "tripped" | "expired" | "none"): string {
  return { armed: "Armed", tripped: "Executed once", expired: "Expired", none: "None" }[state];
}

/** SPEC 8.3: granted (1 order), used up, revoked or expired. */
export function permissionLine(s: PermissionState | undefined): string {
  if (s === undefined) return "Reading…";
  return { granted: "Granted (1 order)", "used-up": "Used up", revoked: "Revoked", expired: "Expired", none: "None" }[s];
}

/** The values a demo arming holds: the same the confirm step showed. */
export interface DemoArmed {
  symbol: string;
  side: "long" | "short";
  threshold: number;
  maxUnits: number;
  minUnits: number;
  limitBps: number;
  armedAt: number;
  expiresAt: number;
  local: true;
}

/** The parsed form, structurally (rule-form's Parsed fits). */
interface FormValues {
  leg: { symbol: string; side: "long" | "short" };
  thresholdBps: number;
  maxUnits: number;
  minUnits: number;
  limitBps: number;
}

/** "Arm demo rule": a local confirmation of the form's values. Nothing is signed or sent. */
export function demoArm(p: FormValues, nowUnix: number, days: number): DemoArmed {
  return {
    symbol: p.leg.symbol,
    side: p.leg.side,
    threshold: p.thresholdBps / 10_000,
    maxUnits: p.maxUnits,
    minUnits: p.minUnits,
    limitBps: p.limitBps,
    armedAt: nowUnix,
    expiresAt: nowUnix + days * 86_400,
    local: true,
  };
}

export interface DemoEvent {
  title: string;
  detail: string;
  tag: string;
}

export interface DemoReceipt {
  /** REPORT-H11 task 5 (H58): action and amount, e.g. "Sold 200 of 400 SOL". */
  title: string;
  move: string;
  before: string;
  after: string;
  rows: [string, string][];
  label: string;
}

/** REPORT-H11 task 5 (H58), SPEC 8.3 (draft 25): the list shows the newest entry first; the state keeps the order it happened in. */
export const newestFirst = <T>(events: readonly T[]): T[] => [...events].reverse();

export interface DemoState {
  armed: DemoArmed;
  phase: "armed" | "executed" | "revoked";
  events: DemoEvent[];
  receipt?: DemoReceipt;
}

const event = (title: string, detail: string): DemoEvent => ({ title, detail, tag: LOCAL });

export function demoArmedState(armed: DemoArmed): DemoState {
  const limit = priceLimitLine(armed.side, armed.limitBps).replace(": ", " ").replace(" at execution.", "");
  return {
    armed,
    phase: "armed",
    events: [event("Rule armed", `${armed.symbol} ${armed.side}, below ${ratio(armed.threshold)}, ${armed.minUnits === armed.maxUnits ? armed.maxUnits : `${armed.minUnits}–${armed.maxUnits}`} ${armed.symbol}, ${limit.charAt(0).toLowerCase() + limit.slice(1)}, until ${utc(armed.expiresAt)}.`)],
  };
}

export type Execution =
  | { kind: "declined"; reason: string }
  | { kind: "executed"; at: number; beforeBuffer: number; afterBuffer: number; sold: number; fillPrice: number; floor: number; fee: number; left: number; total: number };

/**
 * One execution attempt at `at` (percent move of the scenario's primary
 * market). Refused only for what the program refuses (SPEC 5, steps 5 to 9):
 * too little to sell, a price below the signed limit, no improvement. Not
 * for a buffer at or below 1.00×.
 */
export function localExecution(armed: DemoArmed, scenario: Scenario, at: number, thin: boolean): Execution {
  const pos = DEMO_ACCOUNT.positions.find((p) => p.symbol === armed.symbol);
  if (!pos) return { kind: "declined", reason: `No ${armed.symbol} position in the sample account.` };
  const total = Math.abs(pos.units);
  const available = thin ? armed.minUnits - 1 : total;
  if (available < armed.minUnits) return { kind: "declined", reason: `Available ${available} ${armed.symbol}, minimum ${armed.minUnits} ${armed.symbol}.` };
  const rule = { symbol: armed.symbol, maxUnits: Math.min(armed.maxUnits, available), threshold: armed.threshold };
  const r = withRule(DEMO_ACCOUNT, scenario, at, rule, at, DEMO_RULE_OPTIONS)!;
  const mark = r.tripPrice;
  const floor = armed.side === "long" ? mark * (1 - armed.limitBps / 10_000) : mark * (1 + armed.limitBps / 10_000);
  if (armed.side === "long" ? r.fillPrice < floor : r.fillPrice > floor)
    return { kind: "declined", reason: `The fill price ${dollar(r.fillPrice)} is ${armed.side === "long" ? "below the signed minimum sale" : "above the signed maximum buy"} price ${dollar(floor)}.` };
  const before = evaluate(DEMO_ACCOUNT, scenario, at).buffer;
  if (!(r.bufferAfterTrip > before)) return { kind: "declined", reason: "The fill would not improve the buffer." };
  return { kind: "executed", at, beforeBuffer: before, afterBuffer: r.bufferAfterTrip, sold: r.soldUnits, fillPrice: r.fillPrice, floor, fee: r.fee, left: total - r.soldUnits, total };
}

/** "Simulate fill" (or "Try thin liquidity"): the scenario runs to the stress test's point; the rule acts where it first trips. */
export function demoAttempt(state: DemoState, scenario: Scenario, upTo: number, thin: boolean): DemoState {
  if (state.phase !== "armed") return state;
  const a = state.armed;
  const f = scenario.factors[scenario.primary] ?? 1;
  const where = (s: number) => `${scenario.primary} ${moveLabel(f * s)}`;
  const trip = tripPoint(DEMO_ACCOUNT, scenario, { symbol: a.symbol, maxUnits: a.maxUnits, threshold: a.threshold }, DEMO_RULE_OPTIONS.step);
  const declined = (reason: string): DemoState => ({ ...state, events: [...state.events, event("Execution refused. Nothing changed.", `${reason} Rule stays armed.`)] });
  if (trip === null || trip > upTo + 1e-9)
    return declined(`Up to ${where(upTo)} the buffer stays above ${ratio(a.threshold)} (${ratio(evaluate(DEMO_ACCOUNT, scenario, upTo).buffer)} there).`);
  const x = localExecution(a, scenario, trip, thin);
  if (x.kind === "declined") return declined(x.reason);
  const pct = (100 - a.limitBps / 100).toFixed(2).replace(/\.?0+$/, "");
  const receipt: DemoReceipt = {
    title: `${a.side === "long" ? "Sold" : "Bought back"} ${x.sold} of ${x.total} ${a.symbol}`,
    move: where(x.at),
    before: ratio(x.beforeBuffer),
    after: ratio(x.afterBuffer),
    rows: [
      ["Price move", where(x.at)],
      ["Sold", `${x.sold} ${a.symbol} of ${x.total}`],
      ["Fill price", `${dollar(x.fillPrice)} (99.8% of the mark)`],
      [a.side === "long" ? "Signed minimum sale price" : "Signed maximum buy price", `${dollar(x.floor)} (${a.side === "long" ? pct : (100 + a.limitBps / 100).toFixed(2).replace(/\.?0+$/, "")}% of the mark)`],
      ["Fee", dollar(x.fee)],
      ["Position left", `${x.left} ${a.symbol} ${a.side}`],
    ],
    label: `${LOCAL}, simulated, nothing on chain`,
  };
  return {
    ...state,
    phase: "executed",
    receipt,
    // H118 (SPEC 8.3, draft 35): the log row carries the receipt's title, not "Position reduced".
    events: [...state.events, event(receipt.title, `At ${receipt.move}: ${x.sold} ${a.symbol} sold at ${dollar(x.fillPrice)}, buffer ${receipt.before} → ${receipt.after}, recorded at execution.`)],
  };
}

/** Local revoke while the rule is armed: the rule is gone, the permission revoked. */
export function demoRevoke(state: DemoState): DemoState {
  if (state.phase !== "armed") return state;
  return { ...state, phase: "revoked", events: [...state.events, event("Rule disarmed, permission revoked", "Nothing was signed: this is the local example.")] };
}

export interface StatusLine {
  label: "Rule" | "Trading permission";
  value: string;
  hint?: string;
  note: string;
}

export function demoStatusLines(state: DemoState | null): StatusLine[] {
  const [rule, perm]: [string, string] = !state
    ? [ruleLine("none"), permissionLine("none")]
    : state.phase === "armed"
      ? [ruleLine("armed"), permissionLine("granted")]
      : state.phase === "executed"
        ? [ruleLine("tripped"), permissionLine("used-up")]
        : [ruleLine("none"), permissionLine("revoked")];
  return [
    state?.phase === "executed" ? { label: "Rule", value: rule, hint: USED_UP, note: LOCAL } : { label: "Rule", value: rule, note: LOCAL },
    { label: "Trading permission", value: perm, note: LOCAL },
  ];
}
