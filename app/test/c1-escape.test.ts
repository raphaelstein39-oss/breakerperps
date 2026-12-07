import { expect, test } from "bun:test";
import type { BoundEvent } from "../src/chain";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";

// C1 (review\i3\REVIEW-GESAMT.md): both sinks of a signature on the activity page (the log's link and "Last confirmed
// execution") escape it, also if one that is not a signature got past the read.
const crafted = '5x"><img src=x onerror=alert(1)>';
const trip = { signature: crafted, blockTime: null, failed: false, instruction: "trip", log: { kind: "unreadable" }, nonce: null, delegate: "D", arming: 7n } as unknown as BoundEvent;
const live = (over: Partial<LiveInput>): LiveInput => ({
  canArm: true, ruleWay: "arm", heading: "", snapshotBar: "", footer: "", rule: null, state: "none", ruleReading: false, events: [trip], eventsStatus: "ok",
  permission: "none", leftover: null, markets: [{ symbol: "ETH", assetId: 2, tickSize: 1, baseLotsDecimals: 3 }], risks: null,
  bufferNow: 2.27, bufferNote: "Hawkeye, at load", owner: "none", busy: "", revokeNotice: "", ...over,
});

test("C1: a signature that is not one is escaped in href and link text", () => {
  const h = liveActivityHtml(live({}));
  expect(h).not.toContain("<img");
  expect(h).not.toContain('5x">');
  expect(h).toContain("&#60;img"); // html.ts esc writes numeric entities
});
