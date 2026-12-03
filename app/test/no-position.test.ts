import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { MarketInfo } from "../src/account";
import { accountModel } from "../src/account-model";
import type { BoundEvent } from "../src/chain";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";
import { noPositionHtml } from "../src/no-position";

// Review H18, SPEC 8.3 (draft 14): an account without an open position can be
// loaded; the activity page shows its rule, permission and receipts, and the
// stress test and rule pages say there is nothing to simulate or reduce.

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");

test("H18: an account without positions gives a model without scenarios instead of failing", () => {
  const m = accountModel([], { ec: 53.32, mm: 0 });
  expect(m.account.positions).toEqual([]);
  expect(m.scenarios).toEqual([]);
  expect(m.opening).toBeNull();
});

const MARKETS: MarketInfo[] = [{ symbol: "SOL", assetId: 0, tickSize: 1, baseLotsDecimals: 2 }];
// The rule closed the only position: 200 SOL to 0.
const rule = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 0, side: "long", status: "tripped", thresholdBps: 22_000, maxSlippageBps: 150, maxBaseLots: 20_000n, minBaseLots: 16_000n, expiresAt: 1_800_604_800n } as RuleAccount;
const trip: BoundEvent = {
  signature: "5trip",
  blockTime: 1_800_000_000,
  failed: false,
  instruction: "trip",
  log: { kind: "trip", before: { ecQuoteLots: 3_105_000_000n, mmQuoteLots: 1_424_000_000n, baseLots: 20_000n }, after: { ecQuoteLots: 3_100_000_000n, mmQuoteLots: 0n, baseLots: 0n }, markTicks: 7005n, orderLots: 20_000n, minFillLots: 16_000n, limitTicks: 6900n },
  nonce: null,
  delegate: "D",
  arming: 7n,
};
const input: LiveInput = {
  heading: "",
  snapshotBar: "",
  footer: "",
  rule,
  state: "tripped",
  ruleReading: false,
  events: [trip],
  eventsStatus: "ok",
  permission: "used-up",
  leftover: null,
  markets: MARKETS,
  risks: null,
  bufferNow: null,
  bufferNote: "Hawkeye, at load",
  owner: "owner",
  busy: "",
  revokeNotice: "",
};

test("H18: the activity page of an account without positions shows the rule, the permission and the receipt, and no buffer number", () => {
  const t = text(liveActivityHtml({ ...input, events: [] }));
  expect(t).toContain("If the buffer falls below 2.20×");
  expect(t).toContain("Account buffer now No open position");
  expect(t).not.toContain(">999×");
  const withReceipt = text(liveActivityHtml(input));
  expect(withReceipt).toContain("Execution receipt");
  expect(withReceipt).toContain("200 SOL long → flat");
});

test("H18: stress test and rule page say there is nothing to simulate or to reduce", () => {
  const s = text(noPositionHtml("stress"));
  const r = text(noPositionHtml("rule"));
  expect(s).toContain("no open position");
  expect(s).toContain("nothing to simulate");
  expect(r).toContain("nothing to reduce");
  expect(s).not.toContain("nothing to reduce");
  expect(r).not.toContain("nothing to simulate");
});

// Advisor review of H18: the rest of the load path with no legs.
import { legsFromTraderState } from "../src/account";
import { accountDraft, limitWhenRisksRead } from "../src/rule-screen";

test("H18: a cross-margin subaccount with no positions gives no legs and nothing skipped", () => {
  const state = { authority: "W", traderPdaIndex: 0, snapshot: { subaccounts: [{ subaccountIndex: 0, positions: [], margin: { positions: {} } }] } };
  expect(legsFromTraderState(state, MARKETS)).toEqual({ legs: [], skipped: [] });
});

test("H18: the first rule values and the price limit default do not fail without legs", () => {
  const d = accountDraft([]);
  expect(d.symbol).toBe("");
  const risks = new Map([["SOL", { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 }]]);
  expect(limitWhenRisksRead(d, risks, false)).toEqual(d);
});

test("H18: positions only in markets the app cannot model are named, not called no open position", () => {
  const s = text(noPositionHtml("stress", ["XYZ"]));
  expect(s).toContain("not modelled: XYZ");
  expect(s).not.toContain("has no open position in its cross-margin subaccount");
  expect(s).toContain("nothing to simulate");
});
