// H25 (SPEC 8b "Activity page"): the layout of the activity page, for the sample (main.ts) and for a loaded account
// (live-activity.ts). Head "Activity", with the chip "Local example, nothing on chain" on the sample. The receipt of
// the last execution is the page's dark area with its state ("Executed once"); beside it the sentence of screen 3
// with the button "Arm a new rule". The activity log as a history line, newest first; rule and permission as rows
// with today's disarm and revoke actions. From 1100 px two columns (receipt, sentence and the rest of today's left
// column on the left; the log and the rows on the right); below that one column in the order receipt, sentence,
// the rest of the left column, log, rows. Every text, row and rule of screen 3 stays.

import { USED_UP } from "./demo-activity";
import { icon, ruleAction, type RuleWay } from "./html";

export const LOCAL_CHIP = "Local example, nothing on chain";
export const ARM_NEW = "Arm a new rule";

export const localChipHtml = () => `<p class="samplechip">${LOCAL_CHIP}</p>`;

/**
 * SPEC 8b: beside "Executed once" the sentence of screen 3 (H121) with the button "Arm a new rule" to the rule page.
 * Section 8's wording rule stays (8b replaces only "Set up a rule"): where the account on screen cannot be armed (the
 * sample, or a loaded account while the program is not deployed) the way reads "Preview a rule" (REPORT-H25, question 8).
 */
export const usedUpHtml = (canArm: boolean, way?: RuleWay) =>
  `<section class="usedup" aria-label="Rule used up"><p>${USED_UP}</p>${way === "none" ? "" : canArm ? `<button class="lightbtn" data-nav="rule">${ARM_NEW}</button>` : `<button class="lightbtn" data-nav="rule">${ruleAction(false)}</button>`}</section>`;

export interface ActivityParts {
  /** The heading, the snapshot bar where there is one. */
  head: string;
  /** The receipt of the current execution (today's panel); empty where there is none. It becomes the dark area. */
  receipt: string;
  /** The rule is used up: the sentence and its button follow the receipt. */
  usedUp: boolean;
  /** The account on screen can be armed (not the sample): the button reads "Arm a new rule". */
  canArm: boolean;
  /** H152: "none" while the deployment is unread: the used-up sentence stands without a button. */
  ruleWay?: RuleWay;
  /** The rest of the left column: the rule on chain, the demo's panels, a kept receipt, the keeper, the way to load an account. */
  left: string;
  /** H145: a failed activity read, above the log. */
  alert?: string;
  /** The log's rows (or its empty, loading or error line) and the note under it. */
  log: string;
  logNote: string;
  /** The rows "Rule", "Trading permission" (and the buffer) with their actions, and what follows them (busy line, error). */
  rows: string;
  after: string;
  foot: string;
}

export function activityLayoutHtml(p: ActivityParts): string {
  const dark = p.receipt ? `<div class="lastreceipt"><p class="statechip">Executed once</p>${p.receipt}</div>` : "";
  return (
    `${p.head}<div class="actpage"><div class="actleft">${dark}${p.usedUp ? usedUpHtml(p.canArm, p.ruleWay) : ""}${p.left}</div>` +
    `<div class="actright">${p.alert ?? ""}<section class="panel history" aria-labelledby="historytitle"><div class="phead">${icon("doc")}<h2 id="historytitle">Activity log</h2></div>${p.log}${p.logNote}</section>` +
    `${p.rows}${p.after}</div></div>${p.foot}`
  );
}
