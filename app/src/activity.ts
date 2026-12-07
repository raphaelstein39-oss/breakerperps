// What the activity page shows, as plain functions (SPEC.md sections 5 and
// 8.3): the rule's state with expiry, which receipt belongs to the rule on
// chain, failed transactions, what a revoke acts on, and reading it all for
// one account without writing into another account's screen.

import { errorText, NO_REASON } from "./error-text";
import type { PermissionAccount, RuleAccount } from "../../packages/core/src/accounts";
import { permissionState, type PermissionState } from "../../packages/core/src/permission-state";
import type { ActivityEvent, BoundEvent, RuleOnChain } from "./chain";

export type RuleView = "armed" | "tripped" | "expired" | "none";

/** A rule past expires_at is expired, not armed (the program refuses its trip and lets arm replace it). */
export function ruleView(rule: RuleAccount | null, now: bigint): RuleView {
  if (!rule) return "none";
  if (rule.status === "tripped") return "tripped";
  return now >= rule.expiresAt ? "expired" : "armed";
}

/**
 * The rule status the arming gate sees: "armed" only for a live armed rule.
 * arm replaces a rule that is tripped or past expires_at
 * (programs/breaker/src/arm.rs: it refuses only status armed and now < expires_at).
 */
export function gateRuleStatus(rule: RuleAccount | null, now: bigint): "armed" | "tripped" | null {
  const v = ruleView(rule, now);
  return v === "armed" ? "armed" : v === "none" ? null : "tripped";
}

const isCurrent = (e: BoundEvent, rule: RuleAccount | null) => rule !== null && e.arming !== null && e.arming === rule.nonce;

/** The newest successful trip of the rule on chain, or null. A trip of another or unknown arming never counts. */
export function currentReceipt(events: BoundEvent[], rule: RuleAccount | null): BoundEvent | null {
  return events.find((e) => !e.failed && e.log.kind === "trip" && isCurrent(e, rule)) ?? null;
}

/**
 * The newest confirmed execution of the rule on chain, whether or not its log
 * lines could be read (SPEC 8.3: a node may cut off long logs). Bound to the
 * arming by the delegate account, not by the log.
 */
export function currentExecution(events: BoundEvent[], rule: RuleAccount | null): BoundEvent | null {
  return events.find((e) => !e.failed && e.instruction === "trip" && isCurrent(e, rule)) ?? null;
}

/** The newest successful trip of any arming (SPEC 8.3, "last confirmed execution"); `earlier` when it is not the rule on chain's. */
export function lastExecution(events: BoundEvent[], rule: RuleAccount | null): { event: BoundEvent; earlier: boolean } | null {
  const e = events.find((x) => !x.failed && x.instruction === "trip");
  return e ? { event: e, earlier: !isCurrent(e, rule) } : null;
}

export const MAX_FAILED_SHOWN = 5;

export interface LogRow {
  event: BoundEvent;
  /** For failed transactions. */
  label: string;
  /** An arm or trip that belongs to an earlier (or unknown) arming, not to the rule on chain. */
  earlier: boolean;
}

/** Every successful entry, and the five most recent failed ones, newest first. */
export function logEntries(events: BoundEvent[], rule: RuleAccount | null): LogRow[] {
  let failed = 0;
  const rows: LogRow[] = [];
  for (const e of events) {
    if (e.failed && ++failed > MAX_FAILED_SHOWN) continue;
    const label = e.failed ? (e.instruction === "trip" ? "Execution refused. Nothing changed." : "Failed transaction") : "";
    rows.push({ event: e, label, earlier: (e.instruction === "arm" || e.instruction === "trip") && !isCurrent(e, rule) });
  }
  return rows;
}

export type RevokeDecision =
  | { kind: "revoke"; nonce: bigint }
  | { kind: "changed"; message: string }
  | { kind: "gone"; message: string };

/** Decided on the rule read from chain at the moment the trader asks to revoke (SPEC.md section 5, disarm). */
export function revokeDecision(shownNonce: bigint | null, fresh: RuleAccount | null): RevokeDecision {
  if (!fresh) return { kind: "gone", message: "There is no rule on chain any more. The page now shows the current state." };
  if (shownNonce === null || fresh.nonce !== shownNonce)
    return { kind: "changed", message: "The rule on chain is not the one this page showed. The page now shows the current rule; check it and revoke again." };
  return { kind: "revoke", nonce: fresh.nonce };
}

/** With no rule on chain: the nonces of successful arms, newest first, whose permission may still be granted. */
export function leftoverNonces(events: BoundEvent[], rule: RuleAccount | null): bigint[] {
  if (rule) return [];
  const out: bigint[] = [];
  for (const e of events) if (!e.failed && e.instruction === "arm" && e.nonce !== null && !out.includes(e.nonce)) out.push(e.nonce);
  return out;
}

export interface ActivityDeps {
  ruleOnChain: (authority: string) => Promise<RuleOnChain>;
  activity: (ruleAddress: string) => Promise<ActivityEvent[]>;
  bind: (events: ActivityEvent[], traderAccount: string, extraNonces: bigint[]) => Promise<BoundEvent[]>;
  permissionFor: (authority: string, traderAccount: string, nonce: bigint) => Promise<PermissionAccount | null>;
  now: () => bigint;
}

export type ActivityResult =
  | {
      kind: "ok";
      rule: RuleOnChain;
      events: BoundEvent[];
      /** The permission of the rule on chain; with no rule, of the newest arming found (H154), "none" if none is. */
      permission: PermissionState;
      permissionExpiresAt: bigint | undefined;
      /** With no rule: the nonce of an earlier arming whose permission is still granted. */
      leftover: bigint | null;
    }
  | { kind: "error"; message: string };

/** How many earlier armings are checked for a granted permission. */
const LEFTOVER_CHECKS = 3;

/**
 * Reads the rule, its activity and its permission for `authority`, and calls
 * `apply` only if `stillCurrent()` says the screen still shows that account.
 */
export async function readActivity(deps: ActivityDeps, authority: string, stillCurrent: () => boolean, apply: (r: ActivityResult) => void): Promise<void> {
  let result: ActivityResult;
  try {
    const rule = await deps.ruleOnChain(authority);
    const raw = await deps.activity(rule.ruleAddress);
    const events = await deps.bind(raw, rule.traderAccount, rule.rule ? [rule.rule.nonce] : []);
    const now = deps.now();
    let permission: PermissionState = "none";
    let permissionExpiresAt: bigint | undefined;
    let leftover: bigint | null = null;
    if (rule.rule) {
      const p = await deps.permissionFor(authority, rule.traderAccount, rule.rule.nonce);
      permissionExpiresAt = p?.expiresAt;
      permission = permissionState({ permission: p, rule: rule.rule.status, now });
    } else {
      // H154 (SPEC 8c "Permission without a rule"): the row shows the state of the newest arming's permission;
      // "used up" where that arming's own trip is in the activity. An older arming whose permission is still granted
      // keeps its revoke button (leftover), as before.
      const nonces = leftoverNonces(events, null).slice(0, LEFTOVER_CHECKS);
      for (const [i, nonce] of nonces.entries()) {
        const p = await deps.permissionFor(authority, rule.traderAccount, nonce);
        const tripped = events.some((e) => !e.failed && e.instruction === "trip" && e.arming === nonce);
        const state = permissionState({ permission: p, rule: tripped ? "tripped" : "closed", now });
        if (i === 0) permission = state;
        if (state === "granted") {
          leftover = nonce;
          permissionExpiresAt = p?.expiresAt;
          break;
        }
      }
    }
    result = { kind: "ok", rule, events, permission, permissionExpiresAt, leftover };
  } catch (e) {
    result = { kind: "error", message: errorText(e) || NO_REASON };
  }
  if (stillCurrent()) apply(result);
}
