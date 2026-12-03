// The activity screen's words (SPEC.md section 8.3, design handoff screen 3):
// rule and permission as two separate lines, and the sample account's local
// example: the comparison's sale as a receipt, recorded at execution. All
// numbers come from packages/core's model.

import type { PermissionState } from "../../packages/core/src/permission-state";
import { comparison, DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { evaluate, withRule } from "../../packages/core/src/stress";
import type { DemoArmed } from "./rule-view";
import { priceLimitLine, utc } from "./rule-view";
import { moveLabel } from "./stress-view";

const ratio = (n: number) => n.toFixed(2) + "×";
const dollar = (n: number) => "$" + n.toFixed(2);
const paired = DEMO_SCENARIOS[0]!;
const rule = { symbol: DEMO_RULE.symbol, maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold };
const SOL_UNITS = DEMO_ACCOUNT.positions.find((p) => p.symbol === "SOL")!.units;
export const LOCAL = "Local example";

export function ruleLine(state: "armed" | "tripped" | "expired" | "none"): string {
  return { armed: "Armed", tripped: "Executed once", expired: "Expired", none: "None" }[state];
}

/** SPEC 8.3: granted (1 order), used up, revoked or expired. */
export function permissionLine(s: PermissionState | undefined): string {
  if (s === undefined) return "Reading…";
  return { granted: "Granted · 1 order", "used-up": "Used up", revoked: "Revoked", expired: "Expired", none: "None" }[s];
}

export interface StatusLine {
  label: "Rule" | "Trading permission";
  value: string;
  note: string;
}

/** The sample: the rule executed once in the comparison, so its permission is used up. */
export function demoStatusLines(): StatusLine[] {
  return [
    { label: "Rule", value: ruleLine("tripped"), note: LOCAL },
    { label: "Trading permission", value: permissionLine("used-up"), note: LOCAL },
  ];
}

/** One reduction at SOL −s% with the sample rule. Like the program, it does not refuse because the buffer is below 1.00× (gate test G8). */
export function localTrip(s: number): { before: number; after: number; sold: number; refused: boolean } {
  const before = evaluate(DEMO_ACCOUNT, paired, s).buffer;
  const r = withRule(DEMO_ACCOUNT, paired, s, rule, s, DEMO_RULE_OPTIONS)!;
  // The program refuses only a fill below the minimum or one that does not raise the buffer (SPEC 5, steps 8 and 9).
  const refused = r.soldUnits < DEMO_RULE.minUnits || !(r.bufferAfterTrip > before);
  return { before, after: r.bufferAfterTrip, sold: r.soldUnits, refused };
}

export interface DemoReceipt {
  move: string;
  before: string;
  after: string;
  rows: [string, string][];
  recorded: string;
  label: string;
}

/** The comparison's sale step as a receipt. */
export function demoReceipt(): DemoReceipt {
  const sale = comparison()[1]!;
  const r = withRule(DEMO_ACCOUNT, paired, sale.sol, rule, sale.sol, DEMO_RULE_OPTIONS)!;
  return {
    move: `SOL ${moveLabel(sale.sol)}`,
    before: ratio(sale.without),
    after: ratio(sale.with),
    rows: [
      ["Sold", `${sale.soldUnits} SOL of ${SOL_UNITS}`],
      ["Fill price", `${dollar(r.fillPrice)} (99.8% of the mark)`],
      ["Signed minimum sale price", priceLimitLine("long", DEMO_RULE.limitBps).replace("Minimum sale price: ", "").replace(" at execution.", "")],
      ["Fee", dollar(r.fee)],
      ["Position left", `${SOL_UNITS - sale.soldUnits} SOL long`],
    ],
    recorded: "Recorded at execution",
    label: `${LOCAL} · simulated, nothing on chain`,
  };
}

export interface DemoEvent {
  title: string;
  detail: string;
  tag: string;
}

/** The sample's activity: arming (the one from "Arm demo rule" if there was one) and the execution. */
export function demoEvents(armed: DemoArmed | null): DemoEvent[] {
  const r = demoReceipt();
  const sale = comparison()[1]!;
  const arm = armed
    ? `${armed.symbol} ${armed.side}, below ${ratio(armed.threshold)}, ${armed.minUnits}–${armed.maxUnits} ${armed.symbol}, ${priceLimitLine(armed.side, armed.limitBps).replace(": ", " ").replace(" at execution.", "").toLowerCase()}, until ${utc(armed.expiresAt)}.`
    : `the sample rule: SOL long, below ${ratio(DEMO_RULE.threshold)}, ${DEMO_RULE.minUnits}–${DEMO_RULE.maxUnits} SOL.`;
  return [
    { title: "Rule armed", detail: armed ? arm : "With " + arm, tag: LOCAL },
    { title: "Position reduced", detail: `At ${r.move}: ${sale.soldUnits} SOL sold, buffer ${r.before} → ${r.after}, recorded at execution.`, tag: LOCAL },
  ];
}
