import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { errorText, NO_REASON } from "../src/error-text";
import { createLatest, runLoad } from "../src/load-flow";
import { readActivity, type ActivityDeps, type ActivityResult } from "../src/activity";
import { askWallet, outcomeOf, WALLET_UNKNOWN } from "../src/send-outcome";

// B8 (review\i3\REVIEW-GESAMT.md): a wallet or a request that throws a value without a `message` (not an Error) must
// not take a page down: esc(undefined) throws inside render(). Every place that showed `(e as Error).message` takes
// the reason through errorText, after the pattern of connectFailureText (wallet-wait.ts): an Error's or an object's
// message, a thrown string as it is, else nothing, and the place's own sentence stands alone.

test("errorText: the message where there is one, a thrown string as it is, else empty", () => {
  expect(errorText(new Error("429 Too Many Requests"))).toBe("429 Too Many Requests");
  expect(errorText({ code: 4900, message: " Disconnected " })).toBe("Disconnected");
  expect(errorText("timeout")).toBe("timeout");
  for (const v of [undefined, null, {}, { message: 7 }, new Error(""), 42n, Symbol("x")]) expect(errorText(v)).toBe("");
});

test("a load whose read throws a value without a message fails with a sentence, not undefined", async () => {
  const seen: unknown[] = [];
  await runLoad({ start() {}, read: () => Promise.reject(undefined), apply() {}, fail: (m) => seen.push(m), end() {} }, createLatest());
  await runLoad({ start() {}, read: async () => 1, apply: () => { throw {}; }, fail: (m) => seen.push(m), end() {} }, createLatest());
  expect(seen).toEqual([NO_REASON, NO_REASON]);
  const kept: unknown[] = [];
  await runLoad({ start() {}, read: () => Promise.reject(new Error("RPC getAccountInfo failed: 503")), apply() {}, fail: (m) => kept.push(m), end() {} }, createLatest());
  expect(kept).toEqual(["RPC getAccountInfo failed: 503"]);
});

test("an activity read that throws a value without a message gives a string reason", async () => {
  const deps: ActivityDeps = {
    ruleOnChain: () => Promise.reject({ code: -32000 }),
    activity: async () => [],
    bind: async (e) => e.map((x) => ({ ...x, arming: null })),
    permissionFor: async () => null,
    now: () => 1_000n,
  };
  let out: ActivityResult | undefined;
  await readActivity(deps, "A", () => true, (r) => (out = r));
  expect(out).toEqual({ kind: "error", message: NO_REASON } as ActivityResult);
});

test("the wallet's error without a message: the sentence of 8d alone, no \"undefined\"", async () => {
  for (const v of [undefined, {}, { code: -32603 }]) {
    const e = await askWallet(() => Promise.reject(v)).then(() => null, (x: unknown) => x);
    expect(outcomeOf(e, "arm")).toEqual({ message: WALLET_UNKNOWN, reread: true });
  }
  expect(outcomeOf(undefined, "revoke")).toEqual({ message: NO_REASON, reread: false });
});

test("no file in app/src reads (e as Error).message; errorText is used where it was", () => {
  const dir = new URL("../src/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
  expect(files.length).toBeGreaterThan(20);
  const src = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, dir), "utf8")]));
  expect(Object.entries(src).filter(([, s]) => /\(e as Error\)\.message/.test(s)).map(([f]) => f)).toEqual([]);
  // positive check: the places of the finding use the helper
  for (const f of ["load-flow.ts", "activity.ts", "main.ts", "send-outcome.ts"]) expect(src[f]).toContain("errorText(");
});
