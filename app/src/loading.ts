// REPORT-H5 H22, REPORT-H6 H29, SPEC 8.1 (draft 17): while an account is
// loading, the stress test, the rule page and the activity page show a loading
// state and no values of the sample or of the account shown before, and arming
// stays blocked. Opening an account keeps the visitor on the page they are on. A Refresh of the account on screen keeps
// that account's page (its values are its own, and the typed form values stay,
// SPEC 8.2); arming is blocked during it as well.

import { PAGE_NAMES } from "./shell-text";
import { esc, short } from "./html";

export const LOADING_REASON = "Loading the account. Arming waits until it is read.";

/** The loading state replaces the page while an account other than the one on screen loads. */
export function showsLoading(loadingFor: string | null, view: { kind: "demo" | "account"; authority?: string }): boolean {
  if (loadingFor === null) return false;
  return !(view.kind === "account" && view.authority === loadingFor);
}

/** The stress test, the rule page or the activity page while `authority` loads: no values, the rule page's button blocked. */
export function loadingPageHtml(page: "stress" | "rule" | "activity", authority: string): string {
  // H25 (SPEC 8b): the rule page is titled "Your rule", the activity page "Activity" (were "Configure rule", "Rule activity").
  // H156 (SPEC 8c "Names"): the account page is headed "Account" also while loading (was "Account stress test").
  const name = PAGE_NAMES[page];
  const head = `<div class="heading"><div><div class="trail">Phoenix <span>/</span> Loading account ${esc(short(authority))}</div><h1>${name}</h1></div></div>`;
  const body = `<section class="panel loading" aria-busy="true"><h2>Reading the account</h2><p class="bodycopy">Reading the positions from the Phoenix API and the margin from a Hawkeye simulation.</p></section>`;
  const sign = page === "rule" ? `<div class="signrow signbar"><small class="reason" id="reason">${esc(LOADING_REASON)}</small><div class="btnrow"><button class="darkbtn" id="arm" disabled>Review rule</button></div></div>` : "";
  return head + body + sign;
}

/** During any load, Refresh included, the gate's reason is the load. */
export function blockerWhileLoading(blocker: string, loading: boolean): string {
  return loading ? LOADING_REASON : blocker;
}

/** The page an account opens on: the one on screen; the comparison is the sample's, so it gives way to the stress test. */
export function pageWhenOpening(page: "stress" | "compare" | "rule" | "activity"): "stress" | "rule" | "activity" {
  return page === "compare" ? "stress" : page;
}
