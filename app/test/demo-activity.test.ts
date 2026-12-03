import { expect, test } from "bun:test";
import { comparison } from "../../packages/core/src/demo";
import { demoEvents, demoReceipt, demoStatusLines, localTrip, permissionLine, ruleLine } from "../src/demo-activity";
import { demoArm } from "../src/rule-view";
import { parseDraft } from "../src/rule-form";
import { demoLegs } from "../src/stress-view";

// SPEC 8.3 and the design handoff, screen 3.

test("rule state and permission state are two separate lines, with the four permission states", () => {
  expect(ruleLine("armed")).toBe("Armed");
  expect(ruleLine("tripped")).toBe("Executed once");
  expect(ruleLine("expired")).toBe("Expired");
  expect(ruleLine("none")).toBe("None");
  expect(permissionLine("granted")).toBe("Granted · 1 order");
  expect(permissionLine("used-up")).toBe("Used up");
  expect(permissionLine("revoked")).toBe("Revoked");
  expect(permissionLine("expired")).toBe("Expired");
  expect(permissionLine("none")).toBe("None");
  expect(permissionLine(undefined)).toBe("Reading…");
  expect(demoStatusLines()).toEqual([
    { label: "Rule", value: "Executed once", note: "Local example" },
    { label: "Trading permission", value: "Used up", note: "Local example" },
  ]);
});

test("the demo receipt is the comparison's sale: SOL −2.8%, 2.18× → 2.54×, recorded at execution", () => {
  const r = demoReceipt();
  const sale = comparison()[1]!;
  expect(r.before).toBe(sale.without.toFixed(2) + "×");
  expect(r.after).toBe(sale.with.toFixed(2) + "×");
  expect([r.move, r.before, r.after]).toEqual(["SOL −2.8%", "2.18×", "2.54×"]);
  expect(r.rows).toEqual([
    ["Sold", "200 SOL of 400"],
    ["Fill price", "$69.91 (99.8% of the mark)"],
    ["Signed minimum sale price", "98.5% of the mark"],
    ["Fee", "$4.89"],
    ["Position left", "200 SOL long"],
  ]);
  expect(r.recorded).toBe("Recorded at execution");
  expect(r.label).toBe("Local example · simulated, nothing on chain");
});

test("the demo does not refuse below 1.00×: a reduction there still fills and raises the buffer", () => {
  const t = localTrip(6.5);
  expect(t.before).toBeLessThan(1);
  expect(t.refused).toBe(false);
  expect(t.after).toBeGreaterThan(t.before);
});

test("demo events are local examples only: arming and the execution, no transaction links, no refusal", () => {
  const sol = demoLegs().find((l) => l.symbol === "SOL")!;
  const p = parseDraft({ threshold: "2.2", symbol: "SOL", max: "200", min: "160", limit: "1.50", days: 7 }, sol, { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 }).ok!;
  const ev = demoEvents(demoArm(p, 1_800_000_000, 7));
  expect(ev).toEqual([
    { title: "Rule armed", detail: "SOL long, below 2.20×, 160–200 SOL, minimum sale price 98.5% of the mark, until 2027-01-22 08:00 UTC.", tag: "Local example" },
    { title: "Position reduced", detail: "At SOL −2.8%: 200 SOL sold, buffer 2.18× → 2.54×, recorded at execution.", tag: "Local example" },
  ]);
  expect(demoEvents(null)[0]!.detail).toContain("the sample rule");
});
