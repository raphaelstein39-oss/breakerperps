// Review H18, SPEC 8.3 (draft 14): an account without an open position can be
// loaded, so a rule that closed the only position keeps its receipt in reach.
// The stress test and the rule page say there is nothing to simulate or reduce.
// `skipped`: open positions in markets the app cannot model (not in the
// markets list); then the account is not empty, and the page says so.

import { esc, icon } from "./html";

export function noPositionHtml(page: "stress" | "rule", skipped: string[] = []): string {
  const what = page === "stress" ? "nothing to simulate" : "nothing to reduce";
  const head = skipped.length ? "No position Breaker can model" : "No open position";
  const why = skipped.length
    ? `This account has no open position in a market Breaker can model (not modelled: ${esc(skipped.join(", "))}), so there is ${what}.`
    : `This account has no open position in its cross-margin subaccount, so there is ${what}.`;
  return `<section class="panel"><div class="phead">${icon("doc")}<h2>${head}</h2></div><p class="bodycopy">${why} Its rule, permission and receipts are on the Activity page.</p><div class="actionlist"><button class="darkbtn" data-nav="activity">Rule activity ${icon("arrow")}</button></div></section>`;
}
