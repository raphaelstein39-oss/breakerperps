// What this checks: nothing by itself; the one request to outside the machine that the browser checks list instead of failing.
//
// H113 (Auftrag H21, Nachtrag 27): requests that leave the machine in the browser checks. Only the one known
// request, Phoenix's exchange snapshot, which the app reads beside the trader state and the stubs leave out on
// purpose, is listed instead of counted. Every other request fails the check. Exact URL only.
export const LISTED_OUTSIDE = Object.freeze(["https://perp-api.phoenix.trade/v1/exchange/snapshot"]);

/** "listed" for the known snapshot request, "fail" for anything else. */
export function outsideVerdict(url) {
  return LISTED_OUTSIDE.includes(url) ? "listed" : "fail";
}
