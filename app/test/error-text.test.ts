import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import * as et from "../src/error-text";
import { errorText, NO_REASON } from "../src/error-text";
import { sourceFiles } from "./src-files";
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
  // SPEC 8d (draft 55): under "Could not load" the reason follows the sentence on the account's state.
  const LOAD = "The page could not read this account from chain. Nothing on the account was changed.";
  expect(seen).toEqual([`${LOAD} ${NO_REASON}`, `${LOAD} ${NO_REASON}`]);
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
    expect(outcomeOf(e, "arm", "before")).toEqual({ message: WALLET_UNKNOWN, reread: true });
  }
  // SPEC 8d (draft 55): an error before the wallet was asked, without a reason: the sentence, then the reason.
  const BEFORE = "Nothing was signed or sent. The rule and the permission are as before.";
  expect(outcomeOf(undefined, "revoke", "before")).toEqual({ message: `${BEFORE} ${NO_REASON}`, reread: false });
  expect(outcomeOf({}, "arm", "before")).toEqual({ message: `${BEFORE} ${NO_REASON}`, reread: false });
  // B2 (Auftrag Stufe D 2, N4; SPEC 8d draft 60): an error before the wallet with its own reason keeps it, after the
  // state sentence, which comes first also then. Until draft 59 the reason stood alone ("messages as today").
  expect(outcomeOf(new Error("The simulation shows the arming would fail."), "arm", "before").message).toBe(`${BEFORE} The simulation shows the arming would fail.`);
});

// B2 (Auftrag Stufe D 2, N4 of review\i3\REVIEW-STUFE-AB.md; SPEC 8d draft 60): "Before the wallet is asked, the state
// sentence "Nothing was signed or sent. The rule and the permission are as before." comes first also when the error
// has a reason of its own."
test("before the wallet the state sentence comes first, with or without a reason of the error's own", () => {
  const beforeWalletText = (et as unknown as { beforeWalletText: (e: unknown) => string }).beforeWalletText;
  const BEFORE = "Nothing was signed or sent. The rule and the permission are as before.";
  expect(beforeWalletText(new Error("The Solana RPC could not be reached."))).toBe(`${BEFORE} The Solana RPC could not be reached.`);
  expect(beforeWalletText("The Solana RPC did not answer within 30 seconds.")).toBe(`${BEFORE} The Solana RPC did not answer within 30 seconds.`);
  expect(beforeWalletText(undefined)).toBe(`${BEFORE} ${NO_REASON}`);
});

// SPEC 8d (draft 61): "Where the reason itself ends with "Nothing was signed.", that sentence is not repeated."
// (wallet.ts:73, frozen: "<wallet> is not connected to <address>. Nothing was signed.")
test("a reason that ends with \"Nothing was signed.\" does not repeat it after the state sentence", () => {
  const beforeWalletText = (et as unknown as { beforeWalletText: (e: unknown) => string }).beforeWalletText;
  const BEFORE = "Nothing was signed or sent. The rule and the permission are as before.";
  expect(beforeWalletText(new Error("Phantom is not connected to Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU. Nothing was signed."))).toBe(`${BEFORE} Phantom is not connected to Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU.`);
  // only at the end of the reason
  expect(beforeWalletText(new Error("Nothing was signed. Try again."))).toBe(`${BEFORE} Nothing was signed. Try again.`);
  // a reason that is only this sentence (not covered by SPEC 61; the smallest result): the state sentence alone, not
  // "gave no reason", because the error did give one
  expect(beforeWalletText(new Error("Nothing was signed."))).toBe(BEFORE);
});

test("no file in app/src reads (e as Error).message; errorText is used where it was", () => {
  const dir = new URL("../src/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
  expect(files.length).toBeGreaterThan(20);
  const src = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, dir), "utf8")]));
  expect(Object.entries(src).filter(([, s]) => /\(e as Error\)\.message/.test(s)).map(([f]) => f)).toEqual([]);
  // positive check: the places of the finding use the helper
  // (errorText or one of its 8d forms loadErrorText, beforeWalletText, configErrorText)
  for (const f of ["load-flow.ts", "activity.ts", "main.ts", "send-outcome.ts"]) expect([f, /\b(errorText|loadErrorText|beforeWalletText|configErrorText)\(/.test(src[f]!)]).toEqual([f, true]);
});

// SPEC 8d (draft 55): a missing or unusable RPC address in the build, without a reason of its own.
test("the RPC address error without a reason: the sentence of 8d, then the reason", () => {
  const configErrorText = (et as unknown as { configErrorText: (e: unknown) => string }).configErrorText;
  expect(configErrorText(undefined)).toBe("This page is not set up to read from Solana. Nothing was read or sent. The request failed and gave no reason.");
  expect(configErrorText(new Error("VITE_RPC_URL is not set."))).toBe("VITE_RPC_URL is not set.");
});

test("NO_REASON never stands alone: it is only used after a sentence on the account's state", () => {
  const files = sourceFiles("src");
  const uses = files.flatMap((f) => (f.text.match(/[^\n]*\bNO_REASON\b[^\n]*/g) ?? []).filter((l) => !/^\s*(\/\/|\*|import |export const NO_REASON)/.test(l)).map((l) => `${f.name}: ${l.trim()}`));
  // positive check: the uses were found
  expect(uses.length).toBeGreaterThan(0);
  for (const u of uses) expect([u, /\$\{(LOAD_UNREAD|BEFORE_WALLET|NOT_SET_UP)\} \$\{NO_REASON\}|activity\.ts: .*errorText\(e\) \|\| NO_REASON/.test(u)]).toEqual([u, true]);
  // main.ts reads the RPC address error through configErrorText
  expect(files.find((f) => f.name === "src/main.ts")!.text).toContain("pageError = configErrorText(e);");
});
