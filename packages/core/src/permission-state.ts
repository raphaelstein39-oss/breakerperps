// The Phoenix permission as its own state (SPEC.md section 8). A trip and a
// revoke leave the same permission bytes (bits 0, no action left;
// programs/breaker/tests/program.rs revoke_and_trip_leave_different_permission_states),
// so the rule decides between used up and revoked.

import type { PermissionAccount } from "./accounts";
import { POSITION_AUTHORITY_PERMISSION } from "./phoenix";

export type PermissionState = "granted" | "used-up" | "revoked" | "expired" | "none";
export type RuleState = "armed" | "tripped" | "closed";

export function permissionState(input: {
  permission: PermissionAccount | null;
  rule: RuleState;
  now: bigint;
}): PermissionState {
  const { permission, rule, now } = input;
  if (!permission) return "none";
  const usable = (permission.permission & POSITION_AUTHORITY_PERMISSION) !== 0n && permission.actionsRemaining > 0n;
  if (usable) return now >= permission.expiresAt ? "expired" : "granted";
  return rule === "tripped" ? "used-up" : "revoked";
}
