import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import { POSITION_AUTHORITY_PERMISSION } from "../../packages/core/src/phoenix";
import type { BoundEvent } from "../src/chain";
import { armBlocker, type GateInput } from "../src/rule-form";
import { currentReceipt, gateRuleStatus, lastExecution, leftoverNonces, logEntries, readActivity, revokeDecision, ruleView, type ActivityDeps } from "../src/activity";

const rule = (nonce: bigint, over: Partial<RuleAccount> = {}): RuleAccount =>
  ({
    authority: "W",
    traderAccount: "T",
    nonce,
    assetId: 0,
    side: "long",
    status: "armed",
    thresholdBps: 22_000,
    maxBaseLots: 200n,
    minBaseLots: 160n,
    maxSlippageBps: 150,
    expiresAt: 2_000n,
    ...over,
  }) as RuleAccount;

const trip = (sig: string, arming: bigint | null, failed = false): BoundEvent => ({
  signature: sig,
  blockTime: null,
  failed,
  instruction: "trip",
  log: failed
    ? { kind: "refused", code: 7031, reason: "buffer above threshold" }
    : { kind: "trip", before: { ecQuoteLots: 1n, mmQuoteLots: 1n, baseLots: 500n }, after: { ecQuoteLots: 3n, mmQuoteLots: 1n, baseLots: 300n }, markTicks: 1n, orderLots: 200n, minFillLots: 160n, limitTicks: 1n },
  nonce: null,
  delegate: "D",
  arming,
});
const arm = (sig: string, nonce: bigint, failed = false): BoundEvent => ({
  signature: sig,
  blockTime: null,
  failed,
  instruction: "arm",
  log: failed ? { kind: "other" } : { kind: "arm", assetId: 0, side: "long", thresholdBps: 22_000, maxBaseLots: 200n, minBaseLots: 160n, maxSlippageBps: 150, expiresAt: 2_000n, nonce },
  nonce,
  delegate: null,
  arming: nonce,
});

// G1
test("a trip of an earlier arming is not shown as the current rule's receipt", () => {
  const events = [arm("arm8", 8n), trip("trip7", 7n), arm("arm7", 7n)];
  expect(currentReceipt(events, rule(8n))).toBeNull();
  expect(currentReceipt(events, rule(7n, { status: "tripped" }))?.signature).toBe("trip7");
  // A trip whose arming is unknown is never the current rule's.
  expect(currentReceipt([trip("tripX", null)], rule(7n, { status: "tripped" }))).toBeNull();
  // No rule on chain: no current receipt.
  expect(currentReceipt(events, null)).toBeNull();
  const rows = logEntries(events, rule(8n));
  expect(rows.map((r) => [r.event.signature, r.earlier])).toEqual([
    ["arm8", false],
    ["trip7", true],
    ["arm7", true],
  ]);
});

test("failed transactions (SPEC 8.3, draft 12): a refused execution reads 'Execution refused. Nothing changed.', others 'Failed transaction', five most recent at most", () => {
  const failed = [1, 2, 3, 4, 5, 6].map((i) => trip(`f${i}`, 8n, true));
  const events = [arm("armBad", 9n, true), ...failed, arm("arm8", 8n)];
  const rows = logEntries(events, rule(8n));
  const failedRows = rows.filter((r) => r.event.failed);
  expect(failedRows.map((r) => [r.event.signature, r.label])).toEqual([
    ["armBad", "Failed transaction"],
    ["f1", "Execution refused. Nothing changed."],
    ["f2", "Execution refused. Nothing changed."],
    ["f3", "Execution refused. Nothing changed."],
    ["f4", "Execution refused. Nothing changed."],
  ]);
  expect(rows.at(-1)!.event.signature).toBe("arm8");
});

// G5
test("a rule past expires_at is shown as expired, not armed", () => {
  expect(ruleView(rule(8n, { expiresAt: 2_000n }), 1_999n)).toBe("armed");
  expect(ruleView(rule(8n, { expiresAt: 2_000n }), 2_000n)).toBe("expired");
  expect(ruleView(rule(8n, { status: "tripped", expiresAt: 2_000n }), 5_000n)).toBe("tripped");
  expect(ruleView(null, 0n)).toBe("none");
});

test("an expired rule does not block arming again (the program replaces it); a live one does", () => {
  const gate = (status: GateInput["ruleStatus"]): GateInput => ({
    kind: "account",
    stale: false,
    parsed: null,
    record: null,
    chain: undefined,
    ruleStatus: status,
    walletAddress: null,
    authority: "W",
    traderCheck: { ok: true, displayed: "T", armed: "T", reason: "" },
  });
  // parsed: null stops armBlocker before the rule check, so call it with a parse that passes everything else.
  const parsed = { leg: { symbol: "SOL", reducible: true, assetId: 0 }, risk: { assetId: 0 } } as unknown as GateInput["parsed"];
  const deployed = { record: { programId: "P" } as unknown as GateInput["record"], chain: { deployed: true, upgradeAuthority: null } };
  const blocker = (status: GateInput["ruleStatus"]) => armBlocker({ ...gate(status), parsed, ...deployed });
  expect(blocker(gateRuleStatus(rule(8n, { expiresAt: 2_000n }), 1_000n))).toBe("A rule is already armed for this account. Disarm it first.");
  expect(blocker(gateRuleStatus(rule(8n, { expiresAt: 2_000n }), 2_000n))).toBe("Connect the wallet that owns this account.");
  expect(blocker(gateRuleStatus(null, 2_000n))).toBe("Connect the wallet that owns this account.");
});

// G3
test("revoke builds for the nonce read from chain; another rule on chain means show it and ask again", () => {
  expect(revokeDecision(8n, rule(8n))).toEqual({ kind: "revoke", nonce: 8n });
  const changed = revokeDecision(7n, rule(8n));
  expect(changed.kind).toBe("changed");
  const gone = revokeDecision(8n, null);
  expect(gone.kind).toBe("gone");
});

test("a permission left from an earlier arming: candidates are the armed nonces, newest first, only when no rule exists", () => {
  const events = [arm("arm8", 8n), trip("t", 7n), arm("arm7", 7n), arm("armBad", 9n, true), arm("arm8b", 8n)];
  expect(leftoverNonces(events, null)).toEqual([8n, 7n]);
  expect(leftoverNonces(events, rule(8n))).toEqual([]);
});

// G4
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

test("activity results are applied only if the account on screen is still the one they were read for", async () => {
  const ruleRead = deferred<{ traderAccount: string; ruleAddress: string; rule: RuleAccount | null }>();
  const deps: ActivityDeps = {
    ruleOnChain: () => ruleRead.promise,
    activity: async () => [],
    bind: async (e) => e.map((x) => ({ ...x, arming: null })),
    permissionFor: async () => null,
    now: () => 1_000n,
  };
  let current = "A";
  const applied: string[] = [];
  const run = readActivity(deps, "A", () => current === "A", (r) => applied.push(r.kind));
  current = "B";
  ruleRead.resolve({ traderAccount: "T", ruleAddress: "R", rule: rule(8n) });
  await run;
  expect(applied).toEqual([]);

  const failing: ActivityDeps = { ...deps, ruleOnChain: async () => { current = "C"; throw new Error("429"); } };
  current = "A";
  await readActivity(failing, "A", () => current === "A", (r) => applied.push(r.kind));
  expect(applied).toEqual([]);

  current = "A";
  await readActivity({ ...deps, ruleOnChain: async () => ({ traderAccount: "T", ruleAddress: "R", rule: rule(8n) }) }, "A", () => current === "A", (r) => applied.push(r.kind));
  expect(applied).toEqual(["ok"]);
});

test("activity read: no rule, a granted permission left from an earlier arming is offered for its nonce", async () => {
  const perm = (left: bigint) => ({ authority: "W", user: "D", permission: POSITION_AUTHORITY_PERMISSION, actionsRemaining: left, expiresAt: 5_000n }) as never;
  const deps: ActivityDeps = {
    ruleOnChain: async () => ({ traderAccount: "T", ruleAddress: "R", rule: null }),
    activity: async () => [],
    bind: async () => [arm("arm8", 8n), arm("arm7", 7n)],
    permissionFor: async (_a, _t, nonce) => (nonce === 7n ? perm(1n) : perm(0n)),
    now: () => 1_000n,
  };
  let out: unknown = null;
  await readActivity(deps, "A", () => true, (r) => (out = r));
  // H154 (SPEC 8c "Permission without a rule"): the newest arming (8) is revoked; was "none".
  expect(out).toMatchObject({ kind: "ok", leftover: 7n, permission: "revoked" });
});

test("last confirmed execution: the newest successful trip of any arming, marked when it is not the rule on chain's (SPEC 8.3)", () => {
  // Trip, then disarm: no rule, the execution still shows.
  const events = [arm("arm9", 9n), trip("f", 9n, true), trip("trip7", 7n), arm("arm7", 7n)];
  expect(lastExecution(events, rule(9n))).toEqual({ event: events[2]!, earlier: true });
  expect(lastExecution(events, null)).toEqual({ event: events[2]!, earlier: true });
  expect(lastExecution(events, rule(7n, { status: "tripped" }))).toEqual({ event: events[2]!, earlier: false });
  expect(lastExecution([arm("a", 1n)], null)).toBeNull();
});
