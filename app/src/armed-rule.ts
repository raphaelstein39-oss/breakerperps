// H137 (Auftrag H29, SPEC 8b "With an armed rule", draft 43): which rule the Account page speaks of and draws. Where
// the account on screen has a rule that is armed and not expired (ruleView, the same test as the Activity page and the
// arming gate), the page uses that rule's own values as read from chain; a rule that has been executed or has expired
// is not armed, and the page is as for an account without a rule: the form's draft. Functions of their input only.

import type { RuleAccount } from "../../packages/core/src/accounts";
import type { RuleSketch } from "../../packages/core/src/stress";
import { unitsFromLots } from "../../packages/core/src/units";
import type { Leg } from "./account";
import { ruleView } from "./activity";
import { lotUnits } from "./rule-form";

export interface RuleInput {
  phase: "proposed" | "armed";
  threshold: number;
  /** The rule the line with the rule, the sale point and the row "With Breaker" assume, or null if it cannot sell. */
  rule: RuleSketch | null;
}

/**
 * The armed rule as the stress model takes it: its market and side (the position it reduces), its trigger, and the
 * quantity its one order sells, which is its maximum or the whole position where that is smaller. Null where that
 * order cannot happen: the position is gone or on the other side, or what it would sell is below the rule's minimum
 * (the program refuses a fill below the minimum). The price limit does not change the model's sale: the model fills
 * a loaded account at the mark (plus the taker fee), which no limit refuses.
 */
export function armedSketch(rule: RuleAccount, legs: Leg[]): RuleSketch | null {
  const leg = legs.find((l) => l.assetId === rule.assetId && l.side === rule.side);
  if (!leg) return null;
  const held = leg.lots < 0n ? -leg.lots : leg.lots;
  const lots = rule.maxBaseLots < held ? rule.maxBaseLots : held;
  if (lots <= 0n || lots < rule.minBaseLots) return null;
  return { symbol: leg.symbol, maxUnits: unitsFromLots(lots, lotUnits(leg)), threshold: rule.thresholdBps / 10_000 };
}

/** The Account page's rule: the armed rule on chain if there is one, else the form's draft and trigger. */
export function ruleInput(rule: RuleAccount | null, now: bigint, legs: Leg[], draft: RuleSketch | null, draftThreshold: number): RuleInput {
  if (rule && ruleView(rule, now) === "armed") return { phase: "armed", threshold: rule.thresholdBps / 10_000, rule: armedSketch(rule, legs) };
  return { phase: "proposed", threshold: draftThreshold, rule: draft };
}
