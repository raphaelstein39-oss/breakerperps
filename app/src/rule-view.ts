// What the rule screen says, as plain functions (SPEC.md sections 6 and 8.2,
// design handoff screen 2): the consequence in words, the price limit as a
// minimum sale or maximum buy price, the two permission sections, the worst
// accepted outcome as a number, the gate input and the local demo arming.
//
// This module must not import transaction, wallet or chain code: the demo
// arming is local and never reaches the gate or a wallet (test/rule-view.test.ts).

import type { RuleOptions, Scenario, StressAccount } from "../../packages/core/src/stress";
import { tripPoint, worstAccepted } from "../../packages/core/src/stress";
import type { DeploymentRecord } from "../../packages/core/src/deployment";
import type { Leg } from "./account";
import { armBlocker, parseDraft, type Draft, type GateInput, type Parsed, type TraderCheck } from "./rule-form";

const ratio = (n: number) => n.toFixed(2) + "×";
const dollar = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n: number, decimals: number) => Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: decimals });
const trimPct = (n: number) => String(Number(n.toFixed(2)));
const fall = (s: number) => (s === 0 ? "0.0%" : "−" + s.toFixed(1) + "%");
export const utc = (unix: number) => new Date(unix * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";

/** The form field an error belongs to, so the screen can show it there. */
export type Field = "threshold" | "symbol" | "max" | "min" | "limit" | "days";

/** parseDraft's result plus the field its error belongs to (rule-form.ts stays as it is). */
export function parseWithField(draft: Draft, leg: Leg | undefined, risk: Parameters<typeof parseDraft>[2]): { ok: Parsed | null; error: string; field?: Field } {
  const r = parseDraft(draft, leg, risk);
  if (!r.error) return r;
  const e = r.error;
  const field: Field | undefined = e.startsWith("Choose the position")
    ? "symbol"
    : e.includes("threshold")
      ? "threshold"
      : e.includes("positive numbers")
        ? /^\d+(\.\d*)?$/.test(draft.max.trim()) ? "min" : "max"
        : e.startsWith("The minimum fill") || e.startsWith("Minimum fill")
          ? "min"
          : e.startsWith("The maximum sale")
            ? "max"
            : e.includes("price limit")
              ? "limit"
              : undefined;
  return { ...r, field };
}

/**
 * Everything the gate checks except the wallet, so the rule can be reviewed
 * before any wallet is asked (handoff screen 2). Evaluated by the gate itself,
 * with the account's own wallet assumed.
 */
export function reviewBlocker(g: GateInput): string {
  return armBlocker({ ...g, walletAddress: g.authority ?? "" });
}

/** At the confirm step: the full gate with the wallet that is actually connected. */
export function walletBlocker(g: GateInput, walletAddress: string | null): string {
  return armBlocker({ ...g, walletAddress });
}

/** The consequence before signing, with the account's real sizes. */
export function consequence(p: Parsed): string[] {
  const d = p.leg.baseLotsDecimals;
  const pos = Math.abs(p.leg.units);
  const sym = p.leg.symbol;
  const long = p.leg.side === "long";
  const held = long ? `${qty(pos, d)} ${sym}` : `${qty(pos, d)} ${sym} short`;
  const left = (n: number) => qty(Math.max(0, pos - n), d);
  const unit = long ? sym : `${sym} short`;
  const out = [
    `If your buffer falls below ${ratio(p.thresholdBps / 10_000)}, Breaker can ${long ? "sell" : "buy back"} ${qty(p.minUnits, d)}–${qty(p.maxUnits, d)} of your ${held} once. A successful fill leaves ${left(p.maxUnits)}–${left(p.minUnits)} ${unit}.`,
  ];
  if (p.maxUnits >= pos) out.push(`This rule can close your entire ${sym} ${p.leg.side}.`);
  // SPEC 5, trip steps 5 to 10: a short fill, a worse price or no improvement fails the whole transaction.
  out.push(
    `If the fill is smaller than ${qty(p.minUnits, d)} ${sym}, the price is worse than the limit or the buffer does not improve, the attempt is refused and the rule stays armed.`,
    "An armed rule cannot prevent liquidation in every price path.",
  );
  return out;
}

/** SPEC 5, trip step 6: a long sells no lower than mark × (1 − limit), a short buys no higher than mark × (1 + limit). */
export function priceLimitLine(side: "long" | "short", limitBps: number): string {
  return side === "long"
    ? `Minimum sale price: ${trimPct(100 - limitBps / 100)}% of the mark at execution.`
    : `Maximum buy price: ${trimPct(100 + limitBps / 100)}% of the mark at execution.`;
}

/** SPEC 6: what the trader must be told before signing. */
export const PHOENIX_GRANTS = (symbol: string): string[] => [
  "The permission cannot withdraw.",
  "The permission covers all subaccounts of this wallet.",
  "It is general trading authority. Market, direction, quantity and reduce-only are enforced only by the Breaker program’s code.",
  "The program’s upgrade authority can change that code. Its address is shown under Deployment.",
  `If one of your own orders in ${symbol} stands in the way of the sale, it is cancelled.`,
];

/** The values the arm instruction signs, as the confirm step shows them. */
export function breakerLimits(p: Parsed, account: string, expiresAt: number): [string, string][] {
  const d = p.leg.baseLotsDecimals;
  return [
    ["Account", account],
    ["Position", `${p.leg.symbol} ${p.leg.side}`],
    ["Direction", p.leg.side === "long" ? "Sell (reduce only)" : "Buy back (reduce only)"],
    ["At most", `${qty(p.maxUnits, d)} ${p.leg.symbol}`],
    ["Minimum fill", `${qty(p.minUnits, d)} ${p.leg.symbol}`],
    ["Price limit", priceLimitLine(p.leg.side, p.limitBps)],
    ["Executions", "One successful execution, then the rule is done"],
    ["Until", utc(expiresAt)],
  ];
}

/**
 * SPEC 8.2: the buffer after a fill of exactly the minimum quantity at
 * exactly the price limit, at the point where the scenario crosses the
 * trigger. `opts` must be the same options the comparison uses.
 */
export function worstOutcome(account: StressAccount, scenario: Scenario, p: Parsed, opts: RuleOptions = {}): { value: string; tripAt: number | null; text: string } {
  const rule = { symbol: p.leg.symbol, maxUnits: p.maxUnits, threshold: p.thresholdBps / 10_000 };
  const t = tripPoint(account, scenario, rule, opts.step);
  const w = worstAccepted(account, scenario, t ?? 0, { symbol: p.leg.symbol, minUnits: p.minUnits, limitBps: p.limitBps });
  const d = p.leg.baseLotsDecimals;
  const done = `${qty(p.minUnits, d)} ${p.leg.symbol} ${p.leg.side === "long" ? "sold" : "bought back"} at exactly the price limit, ${dollar(w.fillPrice)}`;
  const where =
    t === null
      ? `, at the current snapshot: the buffer goes from ${ratio(w.before)} to ${ratio(w.buffer)} (simulated).`
      : `, when the buffer falls below ${ratio(rule.threshold)} at ${scenario.primary} ${fall(t)}: the buffer goes from ${ratio(w.before)} to ${ratio(w.buffer)} (simulated).`;
  const after =
    w.liquidationAt === null
      ? " The account can still be liquidated afterwards."
      : ` The account can still be liquidated afterwards, in this path at ${scenario.primary} ${fall(w.liquidationAt)}.`;
  return { value: ratio(w.buffer), tripAt: t, text: `${done}${where} A smaller or worse fill is refused and the rule stays armed.${after}` };
}

export interface GateState {
  kind: "demo" | "account";
  stale: boolean;
  parsed: Parsed | null;
  record: DeploymentRecord | null;
  deployment: GateInput["chain"];
  rule: GateInput["ruleStatus"];
  now: bigint;
  walletAddress: string | null;
  authority?: string;
  traderCheck?: TraderCheck;
}

/** The gate's input from the screen's state. A missing trader account check stays null, which blocks arming (F1). */
export function gateInputFor(s: GateState): GateInput {
  return {
    kind: s.kind,
    stale: s.stale,
    parsed: s.parsed,
    record: s.record,
    chain: s.deployment,
    ruleStatus: s.rule,
    walletAddress: s.walletAddress,
    authority: s.authority,
    traderCheck: s.traderCheck ?? null,
  };
}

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

/** "Arm demo rule": a local confirmation of the sample's values. Nothing is signed or sent. */
export function demoArm(p: Parsed, nowUnix: number, days: number): DemoArmed {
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
