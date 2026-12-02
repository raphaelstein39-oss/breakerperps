import { expect, test } from "bun:test";
import vectors from "./vectors.json";
import { decodePermission, decodeRule, RULE_STATUS } from "../src/accounts";
import { permissionState } from "../src/permission-state";

const bytes = (h: string) => new Uint8Array(Buffer.from(h, "hex"));

test("rule account written by Rule::encode decodes to the arm parameters", () => {
  for (const c of vectors.cases) {
    const rule = decodeRule(bytes(c.ruleAccountData));
    expect(rule.traderAccount).toBe(c.traderAccount);
    expect(rule.authority).toBe(c.wallet);
    expect(rule.rentRecipient).toBe(c.wallet);
    expect(rule.nonce).toBe(BigInt(c.params.nonce));
    expect(rule.assetId).toBe(c.params.assetId);
    expect(rule.side).toBe(c.params.side as "long" | "short");
    expect(rule.status).toBe(c.ruleStatus === 1 ? "armed" : "tripped");
    expect(rule.thresholdBps).toBe(c.params.thresholdBps);
    expect(rule.maxSlippageBps).toBe(c.params.maxSlippageBps);
    expect(rule.maxBaseLots).toBe(BigInt(c.params.maxBaseLots));
    expect(rule.minBaseLots).toBe(BigInt(c.params.minBaseLots));
    expect(rule.expiresAt).toBe(BigInt(c.params.expiresAt));
  }
  expect(RULE_STATUS.armed).toBe(1);
});

test("rule decoding refuses wrong length and wrong discriminator", () => {
  const good = bytes(vectors.cases[0]!.ruleAccountData);
  expect(() => decodeRule(good.slice(0, 151))).toThrow();
  expect(() => decodeRule(new Uint8Array([...good, 0]))).toThrow("not a Breaker rule account");
  const bad = good.slice();
  bad[0] = bad[0]! ^ 0xff;
  expect(() => decodeRule(bad)).toThrow();
});

test("permission accounts written by Phoenix decode", () => {
  const p = vectors.permissionAccounts;
  const granted = decodePermission(bytes(p.granted));
  expect(granted).toEqual({
    authority: p.authority,
    user: p.user,
    permission: 8192n,
    expiresAt: BigInt(p.expiresAt),
    actionsRemaining: 1n,
  });
  const revoked = decodePermission(bytes(p.revoked));
  expect(revoked.permission).toBe(0n);
  expect(revoked.actionsRemaining).toBe(0n);
  expect(() => decodePermission(bytes(p.granted).slice(0, 100))).toThrow();
});

test("permission state: granted, used up, revoked, expired, none", () => {
  const p = vectors.permissionAccounts;
  const granted = decodePermission(bytes(p.granted));
  const cleared = decodePermission(bytes(p.revoked));
  const before = granted.expiresAt - 10n;
  expect(permissionState({ permission: granted, rule: "armed", now: before })).toBe("granted");
  expect(permissionState({ permission: granted, rule: "armed", now: granted.expiresAt })).toBe("expired");
  // Phoenix leaves the same bytes after a trip and after a revoke
  // (tests/program.rs revoke_and_trip_leave_different_permission_states);
  // the rule decides.
  expect(permissionState({ permission: cleared, rule: "tripped", now: before })).toBe("used-up");
  expect(permissionState({ permission: cleared, rule: "closed", now: before })).toBe("revoked");
  expect(permissionState({ permission: cleared, rule: "armed", now: before })).toBe("revoked");
  expect(permissionState({ permission: null, rule: "closed", now: before })).toBe("none");
  // Bits still set but no action left: the delegate cannot sign again.
  const spent = { ...granted, actionsRemaining: 0n };
  expect(permissionState({ permission: spent, rule: "tripped", now: before })).toBe("used-up");
});
