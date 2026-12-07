import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { RuleOnChain } from "../src/chain";
import { afterTransaction, applyActivity, onRefresh, rereadsOnAnyPage, type Chain } from "../src/chain-state";

// SPEC 8c/8d: after a confirmed transaction, and after an error that came after sending (H147), the rule counts as
// unknown and is read again; until then the account page says "Reading the rule…" and the rule page waits. The read
// must start on whatever page is on screen: a revoke started on Activity can end while the visitor is on Account or
// Rule, and before this change only the activity page started the read (advisor's finding before Stage B's checks).
// main.ts starts loadActivity from render() when rereadsOnAnyPage is true.

const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;
const read = (): Chain => {
  const c: Chain = {};
  applyActivity(c, { kind: "ok", rule: onChain(armed), events: [], permission: "granted", permissionExpiresAt: 1_900_000_000n, leftover: null });
  return c;
};

test("after a transaction (or an error after sending) the rule is read again on any page", () => {
  const c = read();
  afterTransaction(c);
  expect(rereadsOnAnyPage(c, null)).toBe(true);
});

test("not while an account loads, not twice, not once read, not after the read failed", () => {
  const c = read();
  afterTransaction(c);
  expect(rereadsOnAnyPage(c, "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU")).toBe(false);
  c.loadingActivity = true;
  expect(rereadsOnAnyPage(c, null)).toBe(false);
  c.loadingActivity = false;
  applyActivity(c, { kind: "error", message: "429" });
  expect(rereadsOnAnyPage(c, null)).toBe(false);
  expect(rereadsOnAnyPage(read(), null)).toBe(false);
});

test("a fresh load does not start the activity read on every page (only the activity page does, as before)", () => {
  expect(rereadsOnAnyPage({}, null)).toBe(false);
  const c = read();
  onRefresh(c);
  // "Refresh" loads the account again; its own load reads the rule (H153: no second read).
  expect(rereadsOnAnyPage(c, "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU")).toBe(false);
});

test("main.ts starts the read from render(), whatever page is on screen", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const render = main.slice(main.indexOf("function render(): void {"));
  expect(render.slice(0, 1500).includes('if (view.kind === "account" && rereadsOnAnyPage(chain, loadingFor)) queueMicrotask(() => void loadActivity());')).toBe(true);
});
