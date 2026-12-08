import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { RuleOnChain } from "../src/chain";
import { ChainFailure } from "../src/rpc";
import { disarmFlow, revokeLeftoverFlow, type RevokeHooks, type RevokeSteps } from "../src/revoke-flow";
import * as so from "../src/send-outcome";
import { CHAIN_FAILED_ARM, CHAIN_FAILED_REVOKE, NOT_CONFIRMED, NotConfirmed, outcomeOf } from "../src/send-outcome";

// B2b (Auftrag Gruppe 2, SPEC 8d draft 61, "Errors after the wallet was asked"): once the wallet returned a signature,
// an error is never worded as "Nothing was signed or sent.". Between the signature and the confirmation an error of
// the page counts as "sent, and the result could not be read" (NOT_CONFIRMED); after the confirmation it is the fifth
// outcome, "The transaction was confirmed. The page failed while showing the result. Reload the page to read the rule
// again.", then the page's reason. After either the rule is read again.

const CONFIRMED_PAGE_FAILED = "The transaction was confirmed. The page failed while showing the result. Reload the page to read the rule again.";
const BEFORE_WALLET_SENTENCE = "Nothing was signed or sent.";
type Phase = "before" | "sent" | "confirmed";
const outcome = outcomeOf as unknown as (e: unknown, action: "arm" | "revoke", phase: Phase) => { message: string; reread: boolean };

test("the fifth outcome's sentence as SPEC 8d gives it", () => {
  expect((so as unknown as { CONFIRMED_PAGE_FAILED: string }).CONFIRMED_PAGE_FAILED).toBe(CONFIRMED_PAGE_FAILED);
});

for (const action of ["arm", "revoke"] as const) {
  test(`${action}, confirmed and the page failed: the fifth outcome, then the page's reason; read again`, () => {
    expect(outcome(new TypeError("x is undefined"), action, "confirmed")).toEqual({ message: `${CONFIRMED_PAGE_FAILED} x is undefined`, reread: true });
    expect(outcome(undefined, action, "confirmed")).toEqual({ message: CONFIRMED_PAGE_FAILED, reread: true });
  });

  test(`${action}, sent and the page failed before the confirmation: the fourth outcome; read again`, () => {
    expect(outcome(new TypeError("x is undefined"), action, "sent")).toEqual({ message: NOT_CONFIRMED, reread: true });
    expect(outcome({}, action, "sent")).toEqual({ message: NOT_CONFIRMED, reread: true });
    // a failure on chain and a confirmation that did not come keep their own outcomes
    expect(outcome(new ChainFailure({ Custom: 1 }), action, "sent").message).toBe(`${action === "arm" ? CHAIN_FAILED_ARM : CHAIN_FAILED_REVOKE} {"Custom":1}`);
    expect(outcome(new NotConfirmed(new Error("timeout")), action, "sent")).toEqual({ message: NOT_CONFIRMED, reread: true });
  });

  test(`${action}, before the wallet returned a signature: as before`, () => {
    expect(outcome(new Error("The simulation shows the arming would fail."), action, "before")).toEqual({ message: `Nothing was signed or sent. The rule and the permission are as before. The simulation shows the arming would fail.`, reread: false });
  });
}

test("after a returned signature the notice never says \"Nothing was signed or sent.\", whatever the error", () => {
  const errors: unknown[] = [new Error("reason"), new Error(""), new TypeError("x is undefined"), undefined, null, {}, "a thrown string", 42, new ChainFailure({ Custom: 7 }), new NotConfirmed(new Error("timeout")), new NotConfirmed(undefined)];
  const seen: string[] = [];
  for (const phase of ["sent", "confirmed"] as const)
    for (const action of ["arm", "revoke"] as const)
      for (const e of errors) {
        const o = outcome(e, action, phase);
        seen.push(o.message);
        expect([phase, action, String(e), o.message.includes(BEFORE_WALLET_SENTENCE)]).toEqual([phase, action, String(e), false]);
        expect(o.reread).toBe(true);
      }
  expect(seen.length).toBe(44);
});

// The revoke flows, through their hooks: the phase is kept by revoke-flow.ts.
const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;
function hooks(over: Partial<RevokeHooks> = {}) {
  const s = { notice: "", rereads: 0, renders: 0, log: [] as string[] };
  const h: RevokeHooks = {
    setBusy: () => {},
    setNotice: (t) => { s.notice = t; s.log.push(`notice:${t}`); },
    render: () => { s.renders++; s.log.push("render"); },
    current: () => true,
    changed: () => {},
    confirmed: () => { s.log.push("confirmed"); },
    reread: () => { s.rereads++; s.log.push("reread"); },
    ...over,
  };
  return { s, h };
}
const steps = (over: Partial<RevokeSteps>): RevokeSteps => ({
  readRule: async () => onChain(armed),
  send: async () => ({ signature: "sig", lastValidBlockHeight: 1n }),
  confirm: async () => {},
  ...over,
});
const settle = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

test("Disarm and revoke, the page fails after the signature and before the confirmation: the fourth outcome, read again", async () => {
  const { s, h } = hooks();
  const r = await settle(disarmFlow(7n, steps({ confirm: async () => { throw new TypeError("x is undefined"); } }), h));
  expect(r).toBeNull();
  expect([s.notice, s.rereads]).toEqual([NOT_CONFIRMED, 1]);
});

test("Revoke permission, the page fails after the signature and before the confirmation: the fourth outcome, read again", async () => {
  const { s, h } = hooks();
  await revokeLeftoverFlow(5n, steps({ confirm: async () => { throw new TypeError("x is undefined"); } }), h);
  expect([s.notice, s.rereads]).toEqual([NOT_CONFIRMED, 1]);
});

test("Disarm and revoke, confirmed and the page fails once while showing it: the fifth outcome with the reason, read again, drawn", async () => {
  let once = true;
  const { s, h } = hooks({ confirmed: () => { if (once) { once = false; throw new TypeError("draw failed"); } } });
  await disarmFlow(7n, steps({}), h);
  expect(s.notice).toBe(`${CONFIRMED_PAGE_FAILED} draw failed`);
  expect(s.rereads).toBe(1);
  // after the notice: read again, then drawn (clearingBusy draws once more at the end)
  const after = s.log.slice(s.log.lastIndexOf(`notice:${CONFIRMED_PAGE_FAILED} draw failed`) + 1);
  expect(after.slice(0, 2)).toEqual(["reread", "render"]);
});

test("Revoke permission, confirmed and from then on every drawing fails: the notice stays the fifth outcome and the error is not swallowed", async () => {
  const err = new TypeError("render failed");
  const s = { notice: "", rereads: 0 };
  let confirmedSeen = false;
  const h: RevokeHooks = {
    setBusy: () => {},
    setNotice: (t) => (s.notice = t),
    render: () => { if (confirmedSeen) throw err; },
    current: () => true,
    changed: () => {},
    confirmed: () => { confirmedSeen = true; },
    reread: () => s.rereads++,
  };
  const r = await settle(revokeLeftoverFlow(5n, steps({}), h));
  expect(r).toBe(err);
  expect(s.notice).toBe(`${CONFIRMED_PAGE_FAILED} render failed`);
  expect(s.rereads).toBe(1);
});

test("a failing read-again in the error path does not skip the redraw, does not overwrite the notice and is not swallowed", async () => {
  const err = new Error("reread failed");
  const { s, h } = hooks({ reread: () => { throw err; } });
  const r = await settle(disarmFlow(7n, steps({ confirm: async () => { throw new TypeError("x"); } }), h));
  expect(r).toBe(err);
  expect(s.notice).toBe(NOT_CONFIRMED);
  expect(s.log.filter((l) => l.startsWith("notice:")).at(-1)).toBe(`notice:${NOT_CONFIRMED}`);
  expect(s.renders).toBeGreaterThan(0);
});

// Arming runs in main.ts, which only runs in a page; its phase is read from the source.
test("armRule keeps the phase: sent right after the signature, confirmed right after the confirmation, and words the error by it", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const start = main.indexOf("async function armRule(");
  const body = main.slice(start, main.indexOf("\n}\n", start));
  expect(body).toContain('let phase: SendPhase = "before";');
  expect(body).toMatch(/const signature = await simulateThenSign\([^\n]*\);\n    phase = "sent";\n/);
  expect(body).toContain('await awaitConfirmation(() => confirmSignature(rpcUrl, signature, lifetime.lastValidBlockHeight));\n    phase = "confirmed";\n');
  expect(body).toContain('const o = outcomeOf(e, "arm", phase);\n    armNotice = o.message;\n');
  expect(body).toContain("    try {\n      if (o.reread) afterTransaction(chain);\n    } finally {\n      render();\n    }\n");
});
