import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { accountScenarios } from "../../packages/core/src/scenarios";
import type { Leg } from "../src/account";
import type { MarketRisk } from "../src/chain";
import { armBlocker, parseDraft, type Draft, type GateInput } from "../src/rule-form";
import { breakerLimits, consequence, gateInputFor, parseWithField, PHOENIX_GRANTS, priceLimitLine, reviewBlocker, walletBlocker, worstOutcome } from "../src/rule-view";
import { demoLegs } from "../src/stress-view";
import { demoArm } from "../src/demo-activity";

// SPEC 6 and 8.2, design handoff screen 2.
const solRisk: MarketRisk = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 };
const sol = demoLegs().find((l) => l.symbol === "SOL")!;
const solShort: Leg = { ...sol, side: "short", lots: -400n, units: -400 };
const draft: Draft = { threshold: "2.2", symbol: "SOL", max: "200", min: "160", limit: "1.50", days: 7 };
const parsed = parseDraft(draft, sol, solRisk).ok!;

test("the consequence sentence uses the real sizes", () => {
  expect(consequence(parsed)).toEqual([
    "If your buffer falls below 2.20×, Breaker can sell 160–200 of your 400 SOL once. A successful fill leaves 200–240 SOL.",
    "If the fill is smaller than 160 SOL, the price is worse than the limit or the buffer does not improve, the attempt is refused and the rule stays armed.",
    "An armed rule cannot prevent liquidation in every price path.",
  ]);
});

test("when the maximum covers the whole position, the screen says so", () => {
  const all = parseDraft({ ...draft, max: "400", min: "320" }, sol, solRisk).ok!;
  const s = consequence(all);
  expect(s[0]).toBe("If your buffer falls below 2.20×, Breaker can sell 320–400 of your 400 SOL once. A successful fill leaves 0–80 SOL.");
  expect(s).toContain("This rule can close your entire SOL long.");
  expect(consequence(parsed)).not.toContain("This rule can close your entire SOL long.");
  const short = parseDraft({ ...draft, max: "400", min: "320" }, solShort, solRisk).ok!;
  expect(consequence(short)[0]).toBe("If your buffer falls below 2.20×, Breaker can buy back 320–400 of your 400 SOL short once. A successful fill leaves 0–80 SOL short.");
  expect(consequence(short)).toContain("This rule can close your entire SOL short.");
});

test("the price limit is a minimum sale price for a long and a maximum buy price for a short", () => {
  expect(priceLimitLine("long", 150)).toBe("Minimum sale price: 98.5% of the mark at execution.");
  expect(priceLimitLine("short", 121)).toBe("Maximum buy price: 101.21% of the mark at execution.");
  expect(priceLimitLine("long", 100)).toBe("Minimum sale price: 99% of the mark at execution.");
});

test("form errors name their field; a limit at or above the cap is refused", () => {
  expect(parseWithField({ ...draft, limit: "1.97" }, sol, solRisk)).toMatchObject({ ok: null, field: "limit" });
  expect(parseWithField({ ...draft, min: "300", max: "200" }, sol, solRisk).field).toBe("min");
  expect(parseWithField({ ...draft, max: "401" }, sol, solRisk).field).toBe("max");
  expect(parseWithField({ ...draft, max: "-5" }, sol, solRisk).field).toBe("max");
  expect(parseWithField({ ...draft, min: "x" }, sol, solRisk).field).toBe("min");
  expect(parseWithField({ ...draft, threshold: "1" }, sol, solRisk).field).toBe("threshold");
  expect(parseWithField(draft, sol, solRisk).field).toBeUndefined();
});

test("Permission granted on Phoenix lists the five points of SPEC section 6", () => {
  expect(PHOENIX_GRANTS("SOL")).toEqual([
    "The permission cannot withdraw.",
    "The permission covers all subaccounts of this wallet.",
    "It is general trading authority. Market, direction, quantity and reduce-only are enforced only by the Breaker program’s code.",
    "The program’s upgrade authority can change that code. Its address is shown under Deployment.",
    "If one of your own orders in SOL stands in the way of the sale, it is cancelled.",
  ]);
});

test("Limits enforced by Breaker: the signed account, position, direction, size, minimum fill, price, one execution, expiry", () => {
  const rows = breakerLimits(parsed, "Sample account (simulated)", 1_800_000_000);
  expect(rows).toEqual([
    ["Account", "Sample account (simulated)"],
    ["Position", "SOL long"],
    ["Direction", "Sell (reduce only)"],
    ["At most", "200 SOL"],
    ["Minimum fill", "160 SOL"],
    ["Price limit", "Minimum sale price: 98.5% of the mark at execution."],
    ["Executions", "One successful execution, then the rule is done"],
    ["Until", "2027-01-15 08:00 UTC"],
  ]);
});

test("worst accepted outcome as a number: 160 SOL at exactly the limit at the trip point gives 2.37×", () => {
  const w = worstOutcome(DEMO_ACCOUNT, DEMO_SCENARIOS[0]!, parsed, DEMO_RULE_OPTIONS);
  expect(w.value).toBe("2.37×");
  expect(w.tripAt).toBe(2.8);
  expect(w.text).toBe("160 SOL sold at exactly the price limit, $69.00, when the buffer falls below 2.20× at SOL −2.8%: the buffer goes from 2.18× to 2.37× (simulated). A smaller or worse fill is refused and the rule stays armed. The account can still be liquidated afterwards, in this path at SOL −7.0%.");
});

test("the wallet is asked only at the confirm step: review needs no wallet, signing does", () => {
  const ready: GateInput = {
    kind: "account",
    stale: false,
    parsed,
    record: { commit: "8814d6d", sha256: "a".repeat(64), date: "2026-12-05", slot: 1 },
    chain: { deployed: true, upgradeAuthority: "Auth111" },
    ruleStatus: null,
    walletAddress: null,
    authority: "Wallet1",
    traderCheck: { ok: true, displayed: "T0", armed: "T0", reason: "" },
  };
  expect(reviewBlocker(ready)).toBe("");
  expect(armBlocker(ready)).toContain("Connect the wallet");
  expect(walletBlocker(ready, null)).toContain("Connect the wallet");
  expect(walletBlocker(ready, "Other111")).toContain("does not own");
  expect(walletBlocker(ready, "Wallet1")).toBe("");
  // At the confirm step the review conditions are checked again, with the wallet.
  expect(walletBlocker({ ...ready, stale: true }, "Wallet1")).toContain("out of date");
  // Without a deployment the review is blocked and the reason shown.
  expect(reviewBlocker({ ...ready, record: null })).toBe("Breaker is not deployed on mainnet yet. Arming is disabled.");
});

test("F1 stays fail-closed: an account view without a trader account check blocks arming", () => {
  const base = { kind: "account" as const, stale: false, parsed, record: null, deployment: undefined, rule: undefined, now: 0n, walletAddress: null, authority: "Wallet1" };
  expect(gateInputFor({ ...base, traderCheck: undefined }).traderCheck).toBeNull();
  expect(reviewBlocker(gateInputFor({ ...base, traderCheck: undefined }))).toContain("not been checked");
});

test("Arm demo rule keeps the confirmed values; it lives in demo-activity.ts, away from the gate", () => {
  const d = demoArm(parsed, 1_800_000_000, 7);
  expect(d).toEqual({ symbol: "SOL", side: "long", threshold: 2.2, maxUnits: 200, minUnits: 160, limitBps: 150, armedAt: 1_800_000_000, expiresAt: 1_800_604_800, local: true });
});

// REPORT-H7 task 8 (H43), SPEC 8.1 (draft 19): in a scenario that moves every market by the slider value,
// the rule page names the move as the markets' move wherever it names a place in that scenario (the worst
// accepted outcome); where only one market moves, the move carries that market's name.
test("H43: the worst accepted outcome names the markets' move in a scenario that moves every market", () => {
  const [fallAll, , nvdaOnly] = accountScenarios(DEMO_ACCOUNT.positions);
  const w = worstOutcome(DEMO_ACCOUNT, fallAll!, parsed, DEMO_RULE_OPTIONS);
  expect(w.tripAt).not.toBeNull();
  expect(w.text).toMatch(/when the buffer falls below 2\.20× at markets −\d+\.\d%:/);
  expect(w.text).toMatch(/in this path at markets −\d+\.\d%\.$/);
  expect(w.text).not.toMatch(/\b(SOL|NVDA) [−+]\d/);
  // One market moves: its name.
  const n = worstOutcome(DEMO_ACCOUNT, nvdaOnly!, parsed, DEMO_RULE_OPTIONS);
  expect(n.text).not.toContain("markets");
  if (n.tripAt !== null) expect(n.text).toMatch(/at NVDA −\d+\.\d%/);
  // The sample's paired scenario is named by SOL, as on the stress test.
  expect(worstOutcome(DEMO_ACCOUNT, DEMO_SCENARIOS[0]!, parsed, DEMO_RULE_OPTIONS).text).toContain("at SOL −2.8%");
});
