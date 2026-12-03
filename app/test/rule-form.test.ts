import { expect, test } from "bun:test";
import type { Leg } from "../src/account";
import type { MarketRisk } from "../src/chain";
import { armBlocker, deploymentStatus, parseDraft, type Draft, type GateInput } from "../src/rule-form";

const sol: Leg = {
  symbol: "SOL", assetId: 0, side: "long", lots: 40_000n, units: 400, baseLotsDecimals: 2, mark: 72,
  maintenanceRate: 0.02, notional: 28_800, stops: [], reducible: true,
};
const btcShort: Leg = { ...sol, symbol: "BTC", assetId: 1, side: "short", lots: -3_700n, units: -0.37, baseLotsDecimals: 4 };
const solRisk: MarketRisk = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 };
const btcRisk: MarketRisk = { assetId: 1, maxLeverage: 40n, maintenanceFactorBps: 5000 };
const draft: Draft = { threshold: "2.2", symbol: "SOL", max: "200", min: "160", limit: "1.50", days: 7 };

test("a valid draft becomes the arm parameters in lots and basis points", () => {
  const { ok, error } = parseDraft(draft, sol, solRisk);
  expect(error).toBe("");
  expect(ok).toMatchObject({ thresholdBps: 22_000, maxLots: 20_000n, minLots: 16_000n, maxUnits: 200, minUnits: 160, limitBps: 150 });
});

test("thresholds that round to 1.00× or below are refused (the program needs more than 10,000 bps)", () => {
  for (const t of ["1", "1.00004", "0.9", "", "x"]) expect(parseDraft({ ...draft, threshold: t }, sol, solRisk).error).toContain("above 1.00×");
  expect(parseDraft({ ...draft, threshold: "1.0001" }, sol, solRisk).ok?.thresholdBps).toBe(10_001);
});

test("a blank or non-numeric price limit is an error, not 0%", () => {
  for (const l of ["", "  ", "abc", "-1"]) expect(parseDraft({ ...draft, limit: l }, sol, solRisk).error).toContain("price limit");
});

test("the price limit must be below the cap from chain: SOL 1.96% ok, 1.97% refused; BTC 1.21% ok, 1.22% refused", () => {
  expect(parseDraft({ ...draft, limit: "1.96" }, sol, solRisk).error).toBe("");
  expect(parseDraft({ ...draft, limit: "1.97" }, sol, solRisk).error).toContain("at most 1.96%");
  const btc = { ...draft, symbol: "BTC", max: "0.37", min: "0.296" };
  expect(parseDraft({ ...btc, limit: "1.21" }, btcShort, btcRisk).error).toBe("");
  expect(parseDraft({ ...btc, limit: "1.22" }, btcShort, btcRisk).error).toContain("at most 1.21%");
});

test("sizes: minimum at least one lot, at most the maximum, maximum at most the position", () => {
  expect(parseDraft({ ...draft, min: "0" }, sol, solRisk).error).toContain("at least one lot");
  expect(parseDraft({ ...draft, min: "300", max: "200" }, sol, solRisk).error).toContain("at most the maximum");
  expect(parseDraft({ ...draft, max: "400.01" }, sol, solRisk).error).toContain("larger than the SOL position");
  expect(parseDraft({ ...draft, max: "400" }, sol, solRisk).error).toBe("");
  expect(parseDraft({ ...draft, max: "-5" }, sol, solRisk).error).toContain("positive numbers");
  expect(parseDraft(draft, undefined, solRisk).error).toContain("Choose the position");
});

const record = { commit: "8814d6d", sha256: "a".repeat(64), date: "2026-12-05", slot: 1 };
const ready = (): GateInput => ({
  kind: "account",
  stale: false,
  parsed: parseDraft(draft, sol, solRisk).ok,
  record,
  chain: { deployed: true, upgradeAuthority: "Auth111" },
  ruleStatus: null,
  walletAddress: "Wallet1",
  authority: "Wallet1",
});

test("arming is allowed only when every condition holds", () => {
  expect(armBlocker(ready())).toBe("");
});

test("arming blockers, each with its reason", () => {
  expect(armBlocker({ ...ready(), kind: "demo" })).toContain("sample account");
  expect(armBlocker({ ...ready(), stale: true })).toContain("out of date");
  expect(armBlocker({ ...ready(), parsed: { ...ready().parsed!, leg: { ...sol, reducible: false } } })).toContain("cannot be reduced");
  expect(armBlocker({ ...ready(), parsed: { ...ready().parsed!, risk: null } })).toContain("price cap could not be read");
  expect(armBlocker({ ...ready(), chain: "error" })).toContain("could not be read");
  expect(armBlocker({ ...ready(), chain: { deployed: false, upgradeAuthority: null } })).toContain("not deployed on mainnet");
  expect(armBlocker({ ...ready(), parsed: { ...ready().parsed!, risk: { ...solRisk, assetId: 2 } } })).toContain("does not match");
  expect(armBlocker({ ...ready(), ruleStatus: "armed" })).toContain("already armed");
  expect(armBlocker({ ...ready(), walletAddress: null })).toContain("Connect the wallet");
  expect(armBlocker({ ...ready(), walletAddress: "Other" })).toContain("does not own");
});

test("without deployments/mainnet.json the app says not deployed and blocks arming, even if a program exists on chain", () => {
  const g = { ...ready(), record: null };
  expect(armBlocker(g)).toContain("not deployed on mainnet");
  expect(deploymentStatus(null, { deployed: true, upgradeAuthority: "Auth111" })).toEqual({ deployed: false, label: "Not deployed on mainnet" });
  expect(deploymentStatus(record, { deployed: true, upgradeAuthority: "Auth111" })).toEqual({ deployed: true, label: "Deployed on mainnet" });
  expect(deploymentStatus(record, { deployed: false, upgradeAuthority: null })).toEqual({ deployed: false, label: "Not deployed on mainnet" });
  expect(deploymentStatus(record, "error")).toEqual({ deployed: false, label: "Could not read from chain" });
  expect(deploymentStatus(record, undefined)).toEqual({ deployed: false, label: "Reading from chain…" });
});
