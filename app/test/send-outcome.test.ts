import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { RuleOnChain } from "../src/chain";
import { ChainFailure } from "../src/rpc";
import { disarmFlow, revokeLeftoverFlow, type RevokeHooks, type RevokeSteps } from "../src/revoke-flow";
import {
  askWallet,
  awaitConfirmation,
  CHAIN_FAILED_ARM,
  CHAIN_FAILED_REVOKE,
  DECLINED,
  isWalletRefusal,
  NOT_CONFIRMED,
  outcomeOf,
  WALLET_UNKNOWN,
} from "../src/send-outcome";

// H147, SPEC 8d "Errors after the wallet was asked": the wallet signs and sends in one call (wallet.ts line 64), so
// there are four outcomes. (1) Nothing was sent, for certain: an error before the wallet is called (message as
// today), or an error the wallet marks as a refusal by the user: "Declined in the wallet. Nothing was sent."
// (2) Sent and failed on chain: the sentences of 8c, then the chain's reason. (3) The wallet returned any other
// error: the sentence of 8d, then the wallet's reason. (4) Sent and not confirmed while the page waited, whatever
// the reason: the sentence of 8d, without saying that an expired transaction can no longer take effect. In (3) and
// (4) the rule counts as unknown and is read again; after (2) too (8c: after any error that came after sending).
// The marks of a refusal are the documented ones (send-outcome.ts names the sources): code 4001 (Phantom, Solflare),
// a WalletStandardError with the code 4001000 (@wallet-standard/errors). Nothing here stands in for a wallet beyond
// these error values.

const phantomRefusal = Object.assign(new Error("User rejected the request."), { code: 4001 });
const plainRefusal = { code: 4001, message: "User rejected the request." };
const standardRefusal = Object.assign(new Error("WalletStandardError #4001000"), { name: "WalletStandardError", context: { __code: 4001000 } });

test("the documented marks of a refusal count; anything else does not", () => {
  expect(isWalletRefusal(phantomRefusal)).toBe(true);
  expect(isWalletRefusal(plainRefusal)).toBe(true);
  expect(isWalletRefusal(standardRefusal)).toBe(true);
  expect(isWalletRefusal(new Error("User rejected the request."))).toBe(false);
  expect(isWalletRefusal({ code: "4001" })).toBe(false);
  expect(isWalletRefusal({ code: -32003, message: "Transaction rejected" })).toBe(false);
  expect(isWalletRefusal(Object.assign(new Error("x"), { name: "WalletStandardError", context: { __code: 4001001 } }))).toBe(false);
  expect(isWalletRefusal(null)).toBe(false);
});

const fails = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

test("(1) a refusal marked by the wallet: declined, nothing sent, no read", async () => {
  for (const r of [phantomRefusal, plainRefusal, standardRefusal]) {
    const e = await fails(askWallet(() => Promise.reject(r)));
    expect(outcomeOf(e, "arm", "before")).toEqual({ message: DECLINED, reread: false });
    expect(outcomeOf(e, "revoke", "before")).toEqual({ message: DECLINED, reread: false });
  }
  expect(DECLINED).toBe("Declined in the wallet. Nothing was sent.");
});

// B2 (Auftrag Stufe D 2, SPEC 8d draft 60): the state sentence first, then the error's own message.
const BEFORE_WALLET = "Nothing was signed or sent. The rule and the permission are as before.";
test("(1) an error before the wallet is called keeps its message after the state sentence and reads nothing", async () => {
  expect(outcomeOf(new Error("The simulation shows the arming would fail: …"), "arm", "before")).toEqual({ message: `${BEFORE_WALLET} The simulation shows the arming would fail: …`, reread: false });
  // wallet.ts line 73 throws before the wallet is asked to sign; it passes through askWallet unchanged.
  const notConnected = new Error("Phantom is not connected to Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU. Nothing was signed.");
  const e = await fails(askWallet(() => Promise.reject(notConnected)));
  expect(e).toBe(notConnected);
  // SPEC 8d (draft 61): the reason ends with "Nothing was signed.", so that sentence is not repeated.
  expect(outcomeOf(e, "arm", "before")).toEqual({ message: `${BEFORE_WALLET} Phantom is not connected to Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU.`, reread: false });
});

test("(3) any other error from the wallet: unknown, the wallet's reason, read again", async () => {
  const e = await fails(askWallet(() => Promise.reject(new Error("Something went wrong within Phantom."))));
  expect(outcomeOf(e, "arm", "before")).toEqual({ message: `${WALLET_UNKNOWN} Something went wrong within Phantom.`, reread: true });
  expect(WALLET_UNKNOWN).toBe("The wallet returned an error and did not say whether the transaction was sent. Whether the rule is armed is unknown until the next read.");
  // An unmarked "rejected" text is not a documented mark: outcome (3).
  const unmarked = await fails(askWallet(() => Promise.reject(new Error("User rejected the request."))));
  expect(outcomeOf(unmarked, "revoke", "before").reread).toBe(true);
  expect(outcomeOf(unmarked, "revoke", "before").message.startsWith(WALLET_UNKNOWN)).toBe(true);
  // A wallet that answers with a plain object and no code.
  const obj = await fails(askWallet(() => Promise.reject({ message: "Internal error" })));
  expect(outcomeOf(obj, "arm", "before")).toEqual({ message: `${WALLET_UNKNOWN} Internal error`, reread: true });
});

test("(2) sent and failed on chain: the sentences of 8c, then the chain's reason, read again", async () => {
  const e = await fails(awaitConfirmation(() => Promise.reject(new ChainFailure({ InstructionError: [0, { Custom: 6003 }] }))));
  expect(outcomeOf(e, "arm", "before")).toEqual({ message: `${CHAIN_FAILED_ARM} {"InstructionError":[0,{"Custom":6003}]}`, reread: true });
  expect(outcomeOf(e, "revoke", "before").message.startsWith(CHAIN_FAILED_REVOKE)).toBe(true);
  expect(CHAIN_FAILED_ARM).toBe("The transaction failed on chain. No rule was armed and no permission was granted.");
  expect(CHAIN_FAILED_REVOKE).toBe("The transaction failed on chain. The rule and the permission are as before.");
});

test("(4) sent and not confirmed (result unreadable or lifetime ran out): the sentence of 8d, nothing about expiry, read again", async () => {
  const expired = await fails(awaitConfirmation(() => Promise.reject(new Error("The transaction expired before it was confirmed: its blockhash is no longer valid, so it will not land. Nothing changed; you can try again."))));
  expect(outcomeOf(expired, "arm", "before")).toEqual({ message: NOT_CONFIRMED, reread: true });
  const unreadable = await fails(awaitConfirmation(() => Promise.reject(new Error("RPC getSignatureStatuses failed: 429"))));
  expect(outcomeOf(unreadable, "revoke", "before")).toEqual({ message: NOT_CONFIRMED, reread: true });
  expect(NOT_CONFIRMED).toBe("The transaction was sent, but it was not confirmed while the page waited. Whether the rule is armed is unknown until the next read.");
  expect(NOT_CONFIRMED).not.toContain("will not land");
});

test("rpc.ts: a transaction that failed on chain is a ChainFailure with the same message as before", () => {
  const e = new ChainFailure({ Custom: 1 });
  expect(e.message).toBe('The transaction failed on chain: {"Custom":1}');
  expect(e.err).toEqual({ Custom: 1 });
});

// The revoke flows (revoke-flow.ts) word their notice by the same outcomes and read again where 8d says so.
const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const onChain = (rule: RuleAccount | null) => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;
function hooks() {
  const s = { notice: "", rereads: 0 };
  const h: RevokeHooks = {
    setBusy: () => {},
    setNotice: (t) => (s.notice = t),
    render: () => {},
    current: () => true,
    changed: () => {},
    confirmed: () => {},
    reread: () => s.rereads++,
  };
  return { s, h };
}
const steps = (over: Partial<RevokeSteps>): RevokeSteps => ({
  readRule: async () => onChain(armed),
  send: async () => ({ signature: "sig", lastValidBlockHeight: 1n }),
  confirm: async () => {},
  ...over,
});

test("Disarm and revoke, declined in the wallet: the notice says so, nothing is read again", async () => {
  const { s, h } = hooks();
  await disarmFlow(7n, steps({ send: () => askWallet(() => Promise.reject(phantomRefusal)) }), h);
  expect(s).toEqual({ notice: DECLINED, rereads: 0 });
});

test("Revoke permission, the wallet's other error: unknown, read again", async () => {
  const { s, h } = hooks();
  await revokeLeftoverFlow(5n, steps({ send: () => askWallet(() => Promise.reject(new Error("Internal error"))) }), h);
  expect(s).toEqual({ notice: `${WALLET_UNKNOWN} Internal error`, rereads: 1 });
});

test("Disarm and revoke, not confirmed while the page waited: the sentence of 8d, read again", async () => {
  const { s, h } = hooks();
  await disarmFlow(7n, steps({ confirm: () => awaitConfirmation(() => Promise.reject(new Error("timeout"))) }), h);
  expect(s).toEqual({ notice: NOT_CONFIRMED, rereads: 1 });
});

test("Disarm and revoke, failed on chain: the revoke sentence of 8c and the chain's reason, read again", async () => {
  const { s, h } = hooks();
  await disarmFlow(7n, steps({ confirm: () => awaitConfirmation(() => Promise.reject(new ChainFailure({ Custom: 1 }))) }), h);
  expect(s).toEqual({ notice: `${CHAIN_FAILED_REVOKE} {"Custom":1}`, rereads: 1 });
});

test("main.ts asks the wallet and waits for the confirmation through send-outcome.ts on both ways, and keeps the arming's notice", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const count = (s: string) => main.split(s).length - 1;
  expect(count("sign: (b) => askWallet(() => signAndSend(signer, b))")).toBe(2);
  expect(count("awaitConfirmation(() => confirmSignature(")).toBe(2);
  expect(main.includes('outcomeOf(e, "arm", phase)')).toBe(true);
  expect(main.includes("reread: () => afterTransaction(chain)")).toBe(true);
  // The arming's notice is state, drawn on every redraw of the rule page (8c: redrawing does not remove it).
  expect(main.includes("notice: armNotice,")).toBe(true);
});
