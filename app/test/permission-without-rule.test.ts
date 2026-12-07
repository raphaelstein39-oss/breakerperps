import { expect, test } from "bun:test";
import { POSITION_AUTHORITY_PERMISSION } from "../../packages/core/src/phoenix";
import type { BoundEvent } from "../src/chain";
import { readActivity, type ActivityDeps, type ActivityResult } from "../src/activity";
import { applyActivity, liveParts, type Chain } from "../src/chain-state";
import { liveActivityHtml } from "../src/live-activity";

// H154 (SPEC 8c "Permission without a rule"): where the account has no rule account, the row "Trading permission"
// shows the state of the permission of the newest arming the page can read: "Revoked", "Used up", "Expired", or, if it
// is still granted, the leftover text with its revoke button. "None" stands only where no arming is found. After
// "Disarm and revoke" the row therefore reads "Revoked", as on the sample. The reads below are readActivity's own
// dependencies with permission accounts of the state named; nothing stands in for Phoenix beyond these test values.

const arm = (sig: string, nonce: bigint): BoundEvent =>
  ({ signature: sig, blockTime: null, failed: false, instruction: "arm", log: { kind: "unreadable" }, nonce, delegate: "D", arming: nonce }) as unknown as BoundEvent;
const trip = (sig: string, arming: bigint): BoundEvent =>
  ({ signature: sig, blockTime: null, failed: false, instruction: "trip", log: { kind: "unreadable" }, nonce: null, delegate: "D", arming }) as unknown as BoundEvent;
const NOW = 1_000n;
const perm = (actionsRemaining: bigint, expiresAt = 5_000n, bits = POSITION_AUTHORITY_PERMISSION) =>
  ({ authority: "W", user: "D", permission: bits, actionsRemaining, expiresAt }) as never;
const GRANTED = perm(1n);
const SPENT = perm(0n, 5_000n, 0n); // a trip and a revoke leave the same bytes (permission-state.ts)
const EXPIRED = perm(1n, 900n);

async function read(events: BoundEvent[], perms: Record<string, unknown>): Promise<ActivityResult & { kind: "ok" }> {
  const deps: ActivityDeps = {
    ruleOnChain: async () => ({ traderAccount: "T", ruleAddress: "R", rule: null }),
    activity: async () => [],
    bind: async () => events,
    permissionFor: async (_a, _t, nonce) => (perms[String(nonce)] ?? null) as never,
    now: () => NOW,
  };
  let out: ActivityResult | null = null;
  await readActivity(deps, "W", () => true, (r) => (out = r));
  return out as never;
}
const row = (r: ActivityResult) => {
  const c: Chain = {};
  applyActivity(c, r);
  const h = liveActivityHtml({
    canArm: true, ruleWay: "arm", heading: "", snapshotBar: "", footer: "", ...liveParts(c, NOW),
    markets: null, risks: null, bufferNow: 2, bufferNote: "", owner: "owner", busy: "", revokeNotice: "",
  });
  return { text: h.match(/<span>Trading permission<\/span><b>([^<]*)<\/b>/)?.[1], revokeButton: h.includes('id="revokeleft"') };
};

test("after \"Disarm and revoke\" (newest arming revoked, no execution of it): \"Revoked\"", async () => {
  const r = await read([arm("a8", 8n)], { "8": SPENT });
  expect(r.permission).toBe("revoked");
  expect(row(r).text).toBe("Revoked");
});

test("the newest arming executed (its trip bound to it): \"Used up\"", async () => {
  const r = await read([trip("t8", 8n), arm("a8", 8n)], { "8": SPENT });
  expect(r.permission).toBe("used-up");
  expect(row(r).text).toBe("Used up");
});

test("the newest arming's permission past its expiry: \"Expired\"", async () => {
  const r = await read([arm("a8", 8n)], { "8": EXPIRED });
  expect(row(r).text).toBe("Expired");
});

test("the newest arming's permission still granted: the leftover text with its revoke button", async () => {
  const r = await read([arm("a8", 8n)], { "8": GRANTED });
  expect(r.leftover).toBe(8n);
  expect(row(r)).toEqual({ text: "Granted, rule disarmed (arming nonce 8)", revokeButton: true });
});

test("no arming found: \"None\"", async () => {
  const r = await read([], {});
  expect(r.permission).toBe("none");
  expect(row(r).text).toBe("None");
});

test("an older arming still granted behind a newer revoked one keeps its revoke button", async () => {
  const r = await read([arm("a8", 8n), arm("a7", 7n)], { "8": SPENT, "7": GRANTED });
  expect(r.permission).toBe("revoked");
  expect(r.leftover).toBe(7n);
  expect(row(r).revokeButton).toBe(true);
});
