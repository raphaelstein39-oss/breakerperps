// Measurement only, not part of the app build (vite.config.ts builds
// index.html alone; measure/vite.config.ts adds this page). Renders the live
// activity page (src/live-activity.ts) from one recorded chain answer: the
// keeper's trip on the local validator, 3 December 2026
// (test/fixtures/keeper-trip-tx.json, from review/s8-trip-tx.txt), read
// through the app's own activity() and bindArmings().
//
// Not recorded, set for the picture (named in the banner and in REPORT-H):
// the rule account's fields (as written for that run, REPORT-A section 8),
// BTC's decimals (4: 5,405 lots = 0.5405 BTC), the permission state, the
// leftover nonce, the expired rule's expiry, and the cut log of the
// "unreadable" state. No Phoenix behaviour is modelled.

import "../src/styles.css";
import markSvg from "../src/assets/breaker-mark.svg?raw";
import { getBase58Decoder } from "@solana/kit";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { PermissionState } from "../../packages/core/src/permission-state";
import trip from "../test/fixtures/keeper-trip-tx.json";
import { ruleView } from "../src/activity";
import { activity, bindArmings, type BoundEvent } from "../src/chain";
import { liveActivityHtml } from "../src/live-activity";
import type { Transport } from "../src/rpc";

/** review/s8-trip-tx.txt: "Signature 0" and "Block Time: 2026-12-03T13:43:08+01:00". */
const SIGNATURE = "3eqmajdh5dD6PdszJYypEgYzSYxVCdmVimRQmevsKp6wxpfXuG7AgMGF7DfvHkLM3wrveyFmmboP2byCEwGfnqLr";
const BLOCK_TIME = Date.parse("2026-12-03T13:43:08+01:00") / 1000;
const ix = trip.instructions[2]!;
const RULE = trip.accountKeys[ix.accounts[0]!]!;
const TRADER = trip.accountKeys[ix.accounts[7]!]!;
const NONCE = 7n;

/** Answers getSignaturesForAddress and getTransaction from the recorded transaction; anything else is an error. */
function replay(logs: string[]): Transport {
  const message = {
    accountKeys: trip.accountKeys,
    instructions: trip.instructions.map((i) => ({ programIdIndex: i.programIdIndex, accounts: i.accounts, data: getBase58Decoder().decode(new Uint8Array(i.data)) })),
  };
  return {
    sleep: async () => undefined,
    fetch: (async (_url: string, init?: RequestInit) => {
      const { method } = JSON.parse(String(init?.body)) as { method: string };
      const result =
        method === "getSignaturesForAddress"
          ? [{ signature: SIGNATURE, slot: 35, blockTime: BLOCK_TIME, err: null, memo: null, confirmationStatus: "confirmed" }]
          : method === "getTransaction"
            ? { slot: 35, blockTime: BLOCK_TIME, meta: { err: null, logMessages: logs }, transaction: { message } }
            : undefined;
      if (result === undefined) throw new Error(`fixture: no recorded answer for ${method}`);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
    }) as unknown as typeof fetch,
  };
}

/**
 * H124: the recorded trip after the trader armed a new rule (nonce 8) or disarmed. Bound as main.ts binds: with the
 * rule on chain's nonce only. The recording holds no arm entry of nonce 7, so the trip's arming stays unknown:
 * "Earlier arming" without a nonce, quantities in lots.
 */
async function laterEvents(extra: bigint[]): Promise<BoundEvent[]> {
  const bound = await bindArmings(await activity("http://fixture.invalid", RULE, 12, replay(trip.logs)), TRADER, extra);
  if (bound[0]?.arming !== null) throw new Error("fixture: the trip was bound although nonce 7 was not given");
  return bound;
}

async function events(logs: string[]): Promise<BoundEvent[]> {
  const bound = await bindArmings(await activity("http://fixture.invalid", RULE, 12, replay(logs)), TRADER, [NONCE]);
  if (bound[0]?.arming !== NONCE) throw new Error("fixture: the trip's delegate is not the delegate of nonce 7");
  return bound;
}

/** REPORT-A section 8: nonce 7, threshold 4,000,000,000 bps (always crossed), limit 1.00%, max 5,405 / min 1 lot, BTC short. */
const rule = (over: Partial<RuleAccount>): RuleAccount => ({
  traderAccount: TRADER,
  authority: TRADER,
  rentRecipient: TRADER,
  nonce: NONCE,
  assetId: 1,
  side: "short",
  status: "armed",
  thresholdBps: 4_000_000_000,
  maxSlippageBps: 100,
  maxBaseLots: 5405n,
  minBaseLots: 1n,
  expiresAt: BigInt(BLOCK_TIME + 7 * 86_400),
  ...over,
});

const MARKETS = [{ symbol: "BTC", assetId: 1, tickSize: 1, baseLotsDecimals: 4 }];
/** ec / mm before the trip, from the recorded log line. */
const BUFFER_BEFORE = 3_508_819_013 / 349_298_125;

async function render(): Promise<void> {
  const state = location.hash.slice(1) || "armed";
  const now = BigInt(BLOCK_TIME);
  const base = {
    heading: `<div class="heading"><div><div class="trail">Phoenix <span>/</span> Fixture: validator run, 3 December 2026</div><h1>Rule activity</h1></div></div>`,
    snapshotBar: `<div class="snapshot warn"><div><strong>Fixture, not a live account</strong><small class="note">Transactions: the keeper's recorded execution on a local validator, 3 December 2026 (review record s8). Set for this picture: the rule's fields (REPORT-A section 8), BTC with 4 decimals, the permission state${state === "leftover" ? ", the leftover nonce" : ""}${state === "expired" ? ", the rule's expiry" : ""}${state === "unreadable" ? ", the log cut before Breaker's lines" : ""}${state === "rearmed" ? ", a new rule of nonce 8 armed after the execution" : ""}${state === "disarmed" ? ", the rule disarmed after the execution" : ""}.</small></div></div>`,
    footer: "",
    ruleReading: false,
    eventsStatus: "ok" as const,
    markets: MARKETS,
    risks: null,
    bufferNow: BUFFER_BEFORE,
    bufferNote: "Fixture: recorded before execution",
    owner: "none" as const,
    busy: "",
    revokeNotice: "",
    leftover: null,
  };
  let r: RuleAccount | null;
  let ev: BoundEvent[] = [];
  let permission: PermissionState;
  let leftover: bigint | null = null;
  if (state === "armed") {
    r = rule({});
    permission = "granted";
  } else if (state === "executed" || state === "unreadable") {
    r = rule({ status: "tripped" });
    ev = await events(state === "executed" ? trip.logs : [...trip.logs.slice(0, 4), "Log truncated"]);
    permission = "used-up";
  } else if (state === "rearmed") {
    r = rule({ nonce: 8n });
    ev = await laterEvents([8n]);
    permission = "granted";
  } else if (state === "disarmed") {
    r = null;
    ev = await laterEvents([]);
    permission = "none";
  } else if (state === "expired") {
    r = rule({ expiresAt: now - 3_600n });
    permission = "expired";
  } else {
    r = null;
    permission = "none";
    leftover = NONCE;
  }
  document.getElementById("main")!.innerHTML = liveActivityHtml({ ...base, rule: r, state: ruleView(r, now), events: ev, permission, leftover });
  document.body.dataset.ready = state;
}

document.getElementById("brandmark")!.innerHTML = markSvg;
window.addEventListener("hashchange", () => void render());
void render();
