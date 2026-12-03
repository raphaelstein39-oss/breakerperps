// Review H18, SPEC 8.3 (draft 14): an account without an open position can be
// loaded, so a rule that closed the only position keeps its receipt in reach.
// The stress test and the rule page say there is nothing to simulate or reduce.

import { icon } from "./html";

export function noPositionHtml(page: "stress" | "rule"): string {
  const what = page === "stress" ? "nothing to simulate" : "nothing to reduce";
  return `<section class="panel"><div class="phead">${icon("doc")}<h2>No open position</h2></div><p class="bodycopy">This account has no open position in its cross-margin subaccount, so there is ${what}. Its rule, permission and receipts are on the Activity page.</p><div class="actionlist"><button class="darkbtn" data-nav="activity">Rule activity ${icon("arrow")}</button></div></section>`;
}
