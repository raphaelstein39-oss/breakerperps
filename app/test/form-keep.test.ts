import { expect, test } from "bun:test";
import type { Leg } from "../src/account";
import type { MarketRisk } from "../src/chain";
import { accountScenarios, openingScenario } from "../../packages/core/src/scenarios";
import type { StressAccount } from "../../packages/core/src/stress";
import { accountDraft, draftForLeg, limitWhenRisksRead, refreshedDraft, ruleScreenHtml, type RuleScreenInput } from "../src/rule-screen";
import { parseWithField, type Field } from "../src/rule-view";

// REPORT-H4 items 1 and 2, SPEC 8.2: the price limit stays empty until the
// market's risk values are read, then the default is filled once; Refresh
// keeps every value the trader typed and resets only for another account.

const leg = (symbol: string, assetId: number, lots: bigint, decimals: number, mark: number): Leg => {
  const units = Number(lots) / 10 ** decimals;
  return { symbol, assetId, side: lots < 0n ? "short" : "long", lots, units, baseLotsDecimals: decimals, mark, maintenanceRate: 0.02, notional: Math.abs(units) * mark, stops: [], reducible: true };
};
const SOL = leg("SOL", 0, 226n, 2, 67.02);
const ETH = leg("ETH", 2, 96n, 3, 1600.2);
const BTC = leg("BTC", 1, -50n, 4, 90_000);
const RISKS = new Map<string, MarketRisk>([
  ["SOL", { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 }],
  ["BTC", { assetId: 1, maxLeverage: 40n, maintenanceFactorBps: 5000 }],
  ["ETH", { assetId: 2, maxLeverage: 25n, maintenanceFactorBps: 5000 }],
]);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c))).replace(/\s+/g, " ");

test("item 1: on load and on a change of position without risk values, the price limit is empty, not 1.50", () => {
  expect(accountDraft([SOL, ETH]).limit).toBe("");
  expect(draftForLeg(accountDraft([SOL, ETH]), SOL, null).limit).toBe("");
  // With the risk values the default as before.
  expect(draftForLeg(accountDraft([SOL, ETH]), BTC, RISKS.get("BTC")!).limit).toBe("1.20");
  expect(limitWhenRisksRead(accountDraft([SOL, BTC, ETH]), RISKS, false).limit).toBe("1.20");
});

const acct = (legs: Leg[]): StressAccount => ({ ec: 53.32, mm: legs.reduce((s, l) => s + l.maintenanceRate * l.notional, 0), positions: legs.map((l) => ({ symbol: l.symbol, units: l.units, mark: l.mark, maintenanceRate: l.maintenanceRate })) });
const screen = (risksLoading: boolean, limit: string) => {
  const legs = [SOL, ETH];
  const a = acct(legs);
  const opening = openingScenario(a, accountScenarios(a.positions));
  const draft = { ...accountDraft(legs), limit };
  const risk = risksLoading ? null : RISKS.get("ETH")!;
  const input: RuleScreenInput = { kind: "account", heading: (n) => `<h1>${n}</h1>`, snapshot: "", footer: "", legs, draft, form: parseWithField(draft, ETH, risk), blocker: "", busy: "", risk, risksLoading, account: a, scenario: opening, opening, opts: {}, accountName: "Fixture", deployment: "" };
  return ruleScreenHtml(input);
};

test("item 1: while the risk values are read the empty price limit is not an error, and the button stays disabled", () => {
  const html = screen(true, "");
  expect(html).toContain('id="limit" name="limit" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" required value=""');
  expect(text(html)).not.toContain("Enter the price limit in percent.");
  expect(html).not.toMatch(/<label class="bad">Price limit/);
  expect(text(html)).toContain("Reading the price cap from chain…");
  expect(html).toMatch(/<button class="darkbtn" id="arm" disabled>/);
  // Once read, an empty field is an error again.
  expect(text(screen(false, ""))).toContain("Enter the price limit in percent.");
});

const typed = (...f: Field[]) => new Set<Field>(f);

test("item 2: Refresh keeps every value the trader typed, in all fields", () => {
  const old = { threshold: "3", symbol: "SOL", max: "1", min: "0.5", limit: "0.9", days: 3 };
  expect(refreshedDraft(old, typed("threshold", "symbol", "max", "min", "limit", "days"), [SOL, ETH])).toEqual(old);
});

test("item 2: fields the trader did not type get the new defaults", () => {
  const legs = [SOL, leg("ETH", 2, 200n, 3, 1600.2)];
  const old = { ...accountDraft([SOL, ETH]), limit: "1.50" };
  // Same position (ETH): the price limit default already shown stays, so Refresh does not
  // blank it and fill it again (item 1); limitWhenRisksRead sets it again once read.
  expect(refreshedDraft(old, typed(), legs)).toEqual({ ...accountDraft(legs), limit: "1.50" });
  const kept = refreshedDraft({ ...old, limit: "0.7" }, typed("limit"), legs);
  expect(kept).toEqual({ ...accountDraft(legs), limit: "0.7" });
});

test("item 2: another position by default after Refresh: its price limit waits for the risk values", () => {
  const old = { ...accountDraft([SOL, ETH]), limit: "1.50" };
  // ETH closed in the meantime, SOL is now the default position.
  const d = refreshedDraft(old, typed(), [SOL]);
  expect(d.symbol).toBe("SOL");
  expect(d.limit).toBe("");
});

test("item 2: typed sizes keep their position; a position that is gone is reported by the normal validation", () => {
  // Sizes typed for SOL while ETH is the largest position: SOL stays chosen.
  const old = { ...draftForLeg(accountDraft([SOL, ETH]), SOL, null), max: "2" };
  const d = refreshedDraft(old, typed("max"), [SOL, ETH]);
  expect(d.symbol).toBe("SOL");
  expect(d.max).toBe("2");
  // SPEC draft 15 (REPORT-H5 H24): with the maximum typed and the minimum not, the minimum is 80% of
  // the typed maximum (until draft 14 it was the position's default minimum).
  expect(d.min).toBe("1.6");
  // The chosen position was closed in the meantime.
  const gone = refreshedDraft({ ...old, symbol: "SOL" }, typed("symbol", "max"), [ETH]);
  expect(gone.symbol).toBe("SOL");
  expect(gone.max).toBe("2");
  expect(parseWithField(gone, undefined, null).field).toBe("symbol");
  // Only a size typed, the position gone: the size still belongs to SOL, not to the new default.
  const sizeOnly = refreshedDraft(old, typed("max"), [ETH]);
  expect(sizeOnly.symbol).toBe("SOL");
});

// Seen in the running app (REPORT-H4): during Refresh the kept price limit is
// valid, and the gate said "could not be read" while the cap was still being read.
import { blockerWhileRisksRead, READING_CAP } from "../src/rule-screen";
import { gateInputFor, reviewBlocker } from "../src/rule-view";

test("item 1: while the risk values are read the gate's missing cap says it is being read, not that it failed", () => {
  const p = parseWithField({ ...accountDraft([SOL, ETH]), limit: "1.50" }, ETH, null).ok!;
  const gate = reviewBlocker(gateInputFor({ kind: "account", stale: false, parsed: p, record: null, deployment: undefined, rule: null, now: 1_800_000_000n, walletAddress: null, authority: "W", traderCheck: { ok: true, displayed: null, armed: "", reason: "" } }));
  expect(gate).toBe("The price cap could not be read from chain.");
  expect(blockerWhileRisksRead(gate, true)).toBe(READING_CAP);
  expect(blockerWhileRisksRead(gate, false)).toBe(gate);
  expect(blockerWhileRisksRead("Breaker is not deployed on mainnet yet. Arming is disabled.", true)).toBe("Breaker is not deployed on mainnet yet. Arming is disabled.");
});

// Advisor review of REPORT-H4: the two states the demo account did not reach.
test("item 1: when the risk values could not be read, the empty price limit names the failed read, not the trader", () => {
  const legs = [SOL, ETH];
  const a = acct(legs);
  const opening = openingScenario(a, accountScenarios(a.positions));
  const draft = accountDraft(legs);
  const input: RuleScreenInput = { kind: "account", heading: (n) => `<h1>${n}</h1>`, snapshot: "", footer: "", legs, draft, form: parseWithField(draft, ETH, null), blocker: "", busy: "", risk: null, risksLoading: false, account: a, scenario: opening, opening, opts: {}, accountName: "Fixture", deployment: "" };
  const html = ruleScreenHtml(input);
  expect(text(html)).not.toContain("Enter the price limit in percent.");
  expect(html).not.toMatch(/<label class="bad">Price limit/);
  expect(text(html)).toContain("The price cap could not be read from chain.");
  expect(html).toMatch(/<button class="darkbtn" id="arm" disabled>/);
});

test("item 2: Refresh keeps the position shown while it is still open, even when another one became the largest", () => {
  // ETH was the largest and shown by default; now SOL is larger.
  const old = { ...accountDraft([SOL, ETH]), limit: "1.50" };
  expect(old.symbol).toBe("ETH");
  const solGrew = leg("SOL", 0, 500n, 2, 67.02);
  const d = refreshedDraft(old, typed(), [solGrew, ETH]);
  expect(d.symbol).toBe("ETH");
  expect(d.limit).toBe("1.50");
  expect(d.max).toBe(old.max);
});
