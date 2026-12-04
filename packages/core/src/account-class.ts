// REPORT-H9: the class of one account for the count of the largest Phoenix accounts
// (docs/ACCOUNT-SCAN.md). No formula of its own: the class is read from the stress test's
// finding (app/src/findings.ts stressFinding) on the account model the page builds
// (app/src/account-model.ts accountModel), in the scenario the page opens on for a real account
// (every market moves alike, in the direction that lowers the buffer more) and up to the slider's
// end the page uses (at most 50%). This module imports from app/src: the finding lives there and
// the app is not changed for the count.

import type { Leg } from "../../../app/src/account";
import { accountModel } from "../../../app/src/account-model";
import { stressFinding, type Finding } from "../../../app/src/findings";
import type { RuleOptions } from "./stress";

/**
 * noPosition and singleMarket are outside the count (N is accounts with two or more markets).
 * For N: noStop (K0) and stopsBeyond (K1) make liquidationFirst (K): the liquidation level is
 * reached first, and the account has no stop, or has stops of which none is reached before it
 * (further away, or on the far side of the move). stopFirst (S): a stop level is reached at or
 * before the liquidation level. notReached (C): the liquidation level is not reached within the
 * range, or the buffer rises in the opening scenario.
 */
export type AccountClass = "noPosition" | "singleMarket" | "noStop" | "stopsBeyond" | "stopFirst" | "notReached";

export interface Classified {
  cls: AccountClass;
  /** Open markets in the cross account. */
  markets: number;
  /** Effective collateral / maintenance margin, or null without a position. */
  buffer: number | null;
  /** The opening scenario's label ("Markets fall" or "Markets rise"), or null without a position. */
  scenario: string | null;
  /** The slider's end for this account, as on the page (at most 50). */
  max: number;
  /** Where the liquidation level is reached, in the slider's value, or null. */
  liq: number | null;
  /** Where the first stop level is reached, up to 50, or null (no stop, or none reached by 50). */
  firstStop: number | null;
  /** Positions with a stop. */
  stops: number;
  /** The page's finding, or null without a position. */
  finding: Finding | null;
}

// The rule's effect is off for the count, so the rule options are not used by the finding.
const NO_RULE: RuleOptions = {};

export function classifyAccount(legs: Leg[], margin: { ec: number; mm: number }): Classified {
  if (legs.length === 0) return { cls: "noPosition", markets: 0, buffer: null, scenario: null, max: 0, liq: null, firstStop: null, stops: 0, finding: null };
  if (!(margin.mm > 0)) throw new Error("maintenance margin of zero with an open position: not classed");
  const model = accountModel(legs, margin);
  const scenario = model.opening!;
  const input = { account: model.account, scenario, legs, rule: null, ruleOn: false, opts: NO_RULE };
  const finding = stressFinding({ ...input, max: model.sliderMax });
  // The same finding up to 50%: only to name where the first stop is when it lies beyond the
  // slider's end. It must not change the liquidation level.
  const wide = stressFinding({ ...input, max: 50 });
  if (wide.liq !== finding.liq) throw new Error(`liquidation level differs between the slider's end and 50%: ${finding.liq} / ${wide.liq}`);
  const firstStop = wide.events.find((e) => e.kind === "stop")?.s ?? null;
  const base = { markets: legs.length, buffer: margin.ec / margin.mm, scenario: scenario.label, max: model.sliderMax, liq: finding.liq, firstStop, stops: finding.stopsInAccount, finding };
  if (legs.length < 2) return { cls: "singleMarket", ...base };
  return { cls: classOf(finding), ...base };
}

/** The class from the finding alone: its liquidation level, its stops and its events. */
function classOf(f: Finding): AccountClass {
  if (f.liq === null) return "notReached";
  if (f.stopsInAccount === 0) return "noStop";
  // The stops reached at or before liquidation are all on the chart (liquidation is within the
  // slider's range), so the events hold the first of them: the finding's "reached first" case.
  if (f.events.some((e) => e.kind === "stop" && e.s <= f.liq!)) return "stopFirst";
  return "stopsBeyond";
}

/** The check that the class says what the page's finding says (SPEC 8.1 wordings). */
export function sentenceAgrees(cls: AccountClass, sentence: string): boolean {
  switch (cls) {
    case "noStop":
      return /^This account has no stops and can be liquidated at /.test(sentence);
    case "stopsBeyond":
      // REPORT-H14 task 1 (H71): a first stop just after the level with the same shown value.
      return (
        /^This account can be liquidated before (its stop|either stop|any of its \d+ stops) triggers\.$/.test(sentence) ||
        /^The \S+ stop level is reached at about the same point as the liquidation level, at /.test(sentence)
      );
    case "stopFirst":
      // REPORT-H12 task 4 (H65): where both show the same value the finding names it once.
      return /^The \S+ stop level is reached (first, at |at about the same point as the liquidation level, at )/.test(sentence);
    case "notReached":
      return /^The buffer stays above 1\.00× up to /.test(sentence) || sentence === "In this scenario the buffer rises, so the account does not reach the liquidation level.";
    case "singleMarket":
      return true;
    case "noPosition":
      return true;
  }
}
