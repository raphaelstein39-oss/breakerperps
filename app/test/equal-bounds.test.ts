import { expect, test } from "bun:test";
import type { MarketRisk } from "../src/chain";
import type { Leg } from "../src/account";
import { parseDraft, type Draft } from "../src/rule-form";
import { consequence } from "../src/rule-view";
import { demoArmedState } from "../src/demo-activity";
import { sizeRange } from "../src/live-activity";
import { demoLegs } from "../src/stress-view";

// H162, SPEC 8c "Equal bounds" (S12): where the signed minimum and maximum are equal, the page shows one number:
// "0.003 ETH", "Breaker can sell 0.003 of your 0.006 ETH once. A successful fill leaves 0.003 ETH." Different bounds
// keep their range.

const sol = demoLegs().find((l) => l.symbol === "SOL")!;
const solRisk: MarketRisk = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 };
const draft: Draft = { threshold: "2.2", symbol: "SOL", max: "200", min: "200", limit: "1.50", days: 7 };

test("the rule page's sentence with equal bounds: one number", () => {
  const p = parseDraft(draft, sol, solRisk).ok!;
  expect(consequence(p)[0]).toBe("If your buffer falls below 2.20×, Breaker can sell 200 of your 400 SOL once. A successful fill leaves 200 SOL.");
});

test("the rule page's sentence with equal bounds, ETH as in the finding", () => {
  const eth: Leg = { ...sol, symbol: "ETH", assetId: 2, units: 0.006, lots: 6n, baseLotsDecimals: 3 };
  const ethRisk: MarketRisk = { assetId: 2, maxLeverage: 25n, maintenanceFactorBps: 5000 };
  const p = parseDraft({ ...draft, symbol: "ETH", max: "0.003", min: "0.003" }, eth, ethRisk).ok!;
  expect(consequence(p)[0]).toBe("If your buffer falls below 2.20×, Breaker can sell 0.003 of your 0.006 ETH once. A successful fill leaves 0.003 ETH.");
});

test("different bounds keep the range", () => {
  const p = parseDraft({ ...draft, min: "160" }, sol, solRisk).ok!;
  expect(consequence(p)[0]).toBe("If your buffer falls below 2.20×, Breaker can sell 160–200 of your 400 SOL once. A successful fill leaves 200–240 SOL.");
});

test("the activity page's signed range with equal bounds: one number", () => {
  const eth = { symbol: "ETH", decimals: 3 };
  expect(sizeRange(3n, 3n, eth)).toBe("0.003 ETH");
  expect(sizeRange(2n, 3n, eth)).toBe("0.002–0.003 ETH");
  expect(sizeRange(3n, 3n, { symbol: "ETH", decimals: null })).toBe("3 lots");
});

test("the sample's log with equal bounds: one number", () => {
  const st = demoArmedState({ symbol: "SOL", side: "long", threshold: 2.2, maxUnits: 200, minUnits: 200, limitBps: 150, armedAt: 0, expiresAt: 1_765_000_000, local: true });
  expect(st.events[0]!.detail).toContain(", 200 SOL, ");
  expect(st.events[0]!.detail).not.toContain("200–200");
});
