// REPORT-H5 H22, SPEC 8.1 (draft 15): while an account is loading, the stress
// test and the rule page show a loading state and none of the sample account's
// values, and arming stays blocked. A Refresh of the account on screen keeps
// that account's page (its values are its own, and the typed form values stay,
// SPEC 8.2); arming is blocked during it as well.

import { esc, short } from "./html";

export const LOADING_REASON = "Loading the account. Arming waits until it is read.";

/** The loading state replaces the page while an account other than the one on screen loads. */
export function showsLoading(loadingFor: string | null, view: { kind: "demo" | "account"; authority?: string }): boolean {
  if (loadingFor === null) return false;
  return !(view.kind === "account" && view.authority === loadingFor);
}

/** The stress test or the rule page while `authority` loads: no values, the rule page's button blocked. */
export function loadingPageHtml(page: "stress" | "rule", authority: string): string {
  const name = page === "stress" ? "Account stress test" : "Configure rule";
  const head = `<div class="heading"><div><div class="trail">Phoenix <span>/</span> Loading account ${esc(short(authority))}</div><h1>${name}</h1></div></div>`;
  const body = `<section class="panel loading" aria-busy="true"><h2>Reading the account</h2><p class="bodycopy">Reading the positions from the Phoenix API and the margin from a Hawkeye simulation.</p></section>`;
  const sign = page === "rule" ? `<div class="signrow signbar"><small class="reason" id="reason">${esc(LOADING_REASON)}</small><div class="btnrow"><button class="darkbtn" id="arm" disabled>Review rule</button></div></div>` : "";
  return head + body + sign;
}

/** During any load, Refresh included, the gate's reason is the load. */
export function blockerWhileLoading(blocker: string, loading: boolean): string {
  return loading ? LOADING_REASON : blocker;
}
