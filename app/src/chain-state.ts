// What the page holds from chain for the account on screen, and what it may say from it (SPEC.md 8.1, 8.3, 8c "What
// was not read is not stated"). Taken out of main.ts (Auftrag H36): main.ts reads and keeps a Chain; these functions
// decide, from that state alone, what the pages show and when a read starts.

import type { PermissionState } from "../../packages/core/src/permission-state";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { BoundEvent, Deployment, MarketRisk, RuleOnChain } from "./chain";
import { gateRuleStatus, ruleView, type ActivityResult, type RuleView } from "./activity";
import type { DeploymentRecord } from "../../packages/core/src/deployment";
import { deploymentStatus } from "./rule-form";
import { RULE_READING, RULE_UNREAD } from "./rule-screen";
import { ruleBeingRead, ruleNotKnown } from "./live-activity";
import type { RuleWay } from "./html";

export interface Chain {
  deployment?: Deployment | "error";
  risks?: Map<string, MarketRisk> | "error";
  /** When the market risks were read (ms); the rule page names it with the cap (H11 task 3). */
  risksReadAt?: number;
  rule?: RuleOnChain | "error";
  events?: BoundEvent[] | "error";
  permission?: PermissionState;
  permissionExpiresAt?: bigint;
  /** No rule on chain, but this earlier arming's permission is still granted. */
  leftover?: bigint | null;
  loadingActivity?: boolean;
  /** H138: the rule is the one read before a transaction (arm, disarm, revoke), until it is read again. */
  ruleStale?: boolean;
  /** H145: why the last activity read failed; shown on the activity page only. */
  activityError?: string;
}

/** The rule account held for the account on screen, or null. */
export const heldRule = (c: Chain): RuleAccount | null => (c.rule && c.rule !== "error" ? c.rule.rule : null);

/** The parts of the activity page that come from chain (live-activity.ts LiveInput). */
export function liveParts(c: Chain, now: bigint) {
  const rule = heldRule(c);
  const state: RuleView = ruleView(rule, now);
  return {
    rule,
    state,
    ruleReading: ruleBeingRead(c),
    ruleUnknown: ruleNotKnown(c),
    events: Array.isArray(c.events) ? c.events : [],
    // H142, H144, H145 (SPEC 8c): the last read failed; rule, permission and executions are unknown until the next.
    readFailed: c.events === "error",
    activityError: c.activityError ?? "",
    eventsStatus: (c.events === "error" ? "error" : c.loadingActivity ? "loading" : "ok") as "ok" | "loading" | "error",
    permission: c.permission,
    leftover: c.leftover ?? null,
  };
}

/**
 * The activity page starts a read of the activity when nothing has been read since the last reset, and no account is
 * being loaded: a load ends with a new state and a read of its own (H153: no second read during "Refresh").
 */
export const startsActivityRead = (c: Chain, loadingFor: string | null): boolean => loadingFor === null && c.events === undefined && !c.loadingActivity;

/**
 * SPEC 8c, 8d: a rule that counts as unknown after a transaction or after an error that came after sending (H147) is
 * read again on whatever page is on screen, not only on the activity page: a revoke can end while the visitor is on
 * the account or the rule page, which would otherwise say "Reading the rule…" until "Refresh".
 */
export const rereadsOnAnyPage = (c: Chain, loadingFor: string | null): boolean => !!c.ruleStale && startsActivityRead(c, loadingFor);

/**
 * The result of an activity read put into the state. Returns the message for the page's load error ("Could not load"
 * on every page): none, since H145 (SPEC 8c) keeps a failed activity read on the activity page (activityError).
 */
export function applyActivity(c: Chain, r: ActivityResult): string {
  if (r.kind === "error") {
    c.events = "error";
    c.activityError = r.message;
    return "";
  }
  c.activityError = undefined;
  c.rule = r.rule;
  c.ruleStale = false;
  c.events = r.events;
  c.permission = r.permission;
  c.permissionExpiresAt = r.permissionExpiresAt;
  c.leftover = r.leftover;
  return "";
}

/**
 * H153, H146 (SPEC 8c): from the press on "Refresh" and from a confirmed transaction, the rule, the permission and the
 * last execution count as being read: the activity is cleared and the rule held is the one from before. Rule and
 * leftover stay in the state for "Disarm and revoke" and "Revoke permission", which read the rule again themselves.
 */
function rereading(c: Chain): void {
  c.events = undefined;
  c.activityError = undefined;
  c.ruleStale = true;
}

/**
 * A load failed (load-flow.ts fail): whether the account still on screen has its rule read again. `onScreen`: the
 * account on screen (null: the sample); `failed`: the account the load was for.
 */
export const rereadAfterFailedLoad = (onScreen: string | null, _failed: string, c: Chain): boolean =>
  // Any account on screen whose rule is left "being read" (its own Refresh, made old by the failed load or failed
  // itself): read it again. Not while its activity read runs, which reads the rule itself.
  onScreen !== null && !!c.ruleStale && c.events === undefined && !c.loadingActivity;

/** "Refresh" pressed for the account on screen. */
export const onRefresh = (c: Chain): void => rereading(c);

/** A transaction the page sent is confirmed. */
export const afterTransaction = (c: Chain): void => rereading(c);

/**
 * The rule the account page's chart and sentence refer to as armed on chain (H137), or null. H143 (SPEC 8c): only a
 * rule read after the page's last transaction; one from before counts as unknown, and the page is drawn as for an
 * account without a rule.
 */
export const armedRuleForAccountPage = (c: Chain): RuleAccount | null => (c.ruleStale ? null : heldRule(c));

/**
 * H148: whether the rule held is known. "reading" until the first read answers and from a transaction until the rule
 * is read again; "failed" after the chain read of the rule failed, or a read after a transaction failed.
 */
export function ruleReadState(c: Chain): "read" | "reading" | "failed" {
  if (c.rule === "error" || (c.ruleStale && c.events === "error")) return "failed";
  if (c.rule === undefined || c.ruleStale) return "reading";
  return "read";
}

/** The rule status the arming gate sees (activity.ts gateRuleStatus), undefined while not known (H148: not a rule from before a transaction). */
export function gateRule(c: Chain, now: bigint): "armed" | "tripped" | null | undefined {
  const r = c.rule;
  return r === undefined || r === "error" || ruleReadState(c) !== "read" ? undefined : gateRuleStatus(r.rule, now);
}

/**
 * H148 (SPEC 8c): the reason arming waits for the rule, after the gate's own reason (which comes first); "" when the
 * rule is read.
 */
export function blockerWhileRuleRead(blocker: string, c: Chain): string {
  if (blocker) return blocker;
  const s = ruleReadState(c);
  return s === "reading" ? RULE_READING : s === "failed" ? RULE_UNREAD : "";
}

/**
 * The way to the rule page (SPEC 8 wording rule, REPORT-H7 task 1; H152, SPEC 8c "Deployment not read"): "arm" for an
 * account that can be armed (loaded, the program deployed), "preview" on the sample or after a read that found the
 * program not deployed, "none" for a loaded account whose deployment is not read yet or could not be read.
 */
export type { RuleWay } from "./html";
export function ruleWayFor(kind: "demo" | "account", record: DeploymentRecord | null, deployment: Deployment | "error" | undefined): RuleWay {
  if (kind === "demo") return "preview";
  if (deployment === undefined || deployment === "error") return "none";
  return deploymentStatus(record, deployment).deployed ? "arm" : "preview";
}
