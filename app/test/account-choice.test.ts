import { expect, test } from "bun:test";
import { onAccountShown } from "../src/account-choice";
import { indicatorFor, MAINNET_INDICATOR, SAMPLE_INDICATOR, walletIndicator } from "../src/shell-text";

// H151, H155 (SPEC 8c, Auftrag H36): when an account or the sample is put on screen, the message of a failed revoke
// is cleared (H151); the connected wallet is forgotten when another account or the sample is loaded, and kept on a
// Refresh of the same account (H155, state in main.ts, wallet.ts unchanged). On the sample the indicator always reads
// the sample's text (H155). main.ts applies onAccountShown in applyAccount and useSample, and draws the indicator
// with indicatorFor.

const W = { account: { address: "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU" } };
const A = "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU";
const B = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const state = () => ({ wallet: W as typeof W | null, revokeNotice: "The wallet refused the request." });

test("H151: loading another account clears the revoke message", () => {
  expect(onAccountShown(A, B, state()).revokeNotice).toBe("");
});
test("H151: choosing the sample clears the revoke message", () => {
  expect(onAccountShown(A, null, state()).revokeNotice).toBe("");
});
test("H151: a Refresh of the same account clears it too (the account is loaded again)", () => {
  expect(onAccountShown(A, A, state()).revokeNotice).toBe("");
});

test("H155: another account: the wallet is forgotten and its connection attempts end", () => {
  const r = onAccountShown(A, B, state());
  expect(r.wallet).toBeNull();
  expect(r.endConnections).toBe(true);
});
test("H155: the sample: the wallet is forgotten", () => {
  expect(onAccountShown(A, null, state()).wallet).toBeNull();
});
test("H155: a Refresh of the same account keeps the wallet", () => {
  const r = onAccountShown(A, A, state());
  expect(r.wallet).toBe(W);
  expect(r.endConnections).toBe(false);
});

test("H155: the indicator on the sample reads the sample's text, also with a wallet still connected", () => {
  expect(indicatorFor("demo", "Cy2k…YETU")).toBe(SAMPLE_INDICATOR);
  expect(indicatorFor("demo", null)).toBe(SAMPLE_INDICATOR);
});
test("the indicator on a loaded account: the wallet if one is connected, else mainnet read-only", () => {
  expect(indicatorFor("account", "Cy2k…YETU")).toBe(walletIndicator("Cy2k…YETU"));
  expect(indicatorFor("account", null)).toBe(MAINNET_INDICATOR);
});
