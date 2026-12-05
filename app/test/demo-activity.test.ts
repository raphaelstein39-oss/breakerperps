import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { comparison, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import {
  demoArm,
  demoArmedState,
  demoAttempt,
  demoRevoke,
  demoStatusLines,
  localExecution,
  newestFirst,
  permissionLine,
  ruleLine,
  type DemoArmed,
} from "../src/demo-activity";
import { parseDraft } from "../src/rule-form";
import { demoLegs } from "../src/stress-view";

// SPEC 8.3, design handoff screen 3, design/moss/README.md (preview differences 3, 4 and 7).
const paired = DEMO_SCENARIOS[0]!;
const sol = demoLegs().find((l) => l.symbol === "SOL")!;
const solRisk = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 };
const draft = { threshold: "2.2", symbol: "SOL", max: "200", min: "160", limit: "1.50", days: 7 };
const armed = (over: Partial<typeof draft> = {}): DemoArmed => demoArm(parseDraft({ ...draft, ...over }, sol, solRisk).ok!, 1_800_000_000, 7);

test("rule state and permission state are two separate lines, with the four permission states", () => {
  expect(["armed", "tripped", "expired", "none"].map((s) => ruleLine(s as never))).toEqual(["Armed", "Executed once", "Expired", "None"]);
  expect(["granted", "used-up", "revoked", "expired", "none"].map((s) => permissionLine(s as never))).toEqual(["Granted (1 order)", "Used up", "Revoked", "Expired", "None"]);
  expect(permissionLine(undefined)).toBe("Reading…");
});

test("before Arm demo rule nothing is armed; after it the rule is armed and the permission granted", () => {
  expect(demoStatusLines(null)).toEqual([
    { label: "Rule", value: "None", note: "Local example" },
    { label: "Trading permission", value: "None", note: "Local example" },
  ]);
  const st = demoArmedState(armed());
  expect(st.phase).toBe("armed");
  expect(demoStatusLines(st).map((l) => l.value)).toEqual(["Armed", "Granted (1 order)"]);
  expect(st.events).toEqual([{ title: "Rule armed", detail: "SOL long, below 2.20×, 160–200 SOL, minimum sale price 98.5% of the mark, until 2027-01-22 08:00 UTC.", tag: "Local example" }]);
});

test("Simulate fill executes where the rule trips: the comparison's sale, SOL −2.8%, 2.18× → 2.54×", () => {
  const st = demoAttempt(demoArmedState(armed()), paired, 4.2, false);
  expect(st.phase).toBe("executed");
  const sale = comparison()[1]!;
  const r = st.receipt!;
  expect([r.move, r.before, r.after]).toEqual([`SOL −${sale.sol.toFixed(1)}%`, sale.without.toFixed(2) + "×", sale.with.toFixed(2) + "×"]);
  expect([r.move, r.before, r.after]).toEqual(["SOL −2.8%", "2.18×", "2.54×"]);
  // REPORT-H11 task 5 (H58): the title names action and amount; the move moves into the rows.
  expect(r.title).toBe("Sold 200 of 400 SOL");
  expect(r.rows).toEqual([
    ["Price move", "SOL −2.8%"],
    ["Sold", "200 SOL of 400"],
    ["Fill price", "$69.91 (99.8% of the mark)"],
    ["Signed minimum sale price", "$69.00 (98.5% of the mark)"],
    ["Fee", "$4.89"],
    ["Position left", "200 SOL long"],
  ]);
  expect(r.label).toBe("Local example, simulated, nothing on chain");
  expect(demoStatusLines(st).map((l) => l.value)).toEqual(["Executed once", "Used up"]);
  // H118 (draft 35): the row carries the receipt's title (was "Position reduced").
  expect(st.events.at(-1)).toEqual({ title: "Sold 200 of 400 SOL", detail: "At SOL −2.8%: 200 SOL sold at $69.91, buffer 2.18× → 2.54×, recorded at execution.", tag: "Local example" });
});

test("declined attempts leave the rule armed: above the trigger, too little available, price below the signed minimum", () => {
  const st = demoArmedState(armed());
  const early = demoAttempt(st, paired, 2.0, false);
  expect(early.phase).toBe("armed");
  expect(early.events.at(-1)).toEqual({ title: "Execution refused. Nothing changed.", detail: "Up to SOL −2.0% the buffer stays above 2.20× (2.45× there). Rule stays armed.", tag: "Local example" });
  const thin = demoAttempt(st, paired, 4.2, true);
  expect(thin.phase).toBe("armed");
  expect(thin.events.at(-1)!.detail).toBe("Available 159 SOL, minimum 160 SOL. Rule stays armed.");
  const tight = demoAttempt(demoArmedState(armed({ limit: "0.10" })), paired, 4.2, false);
  expect(tight.phase).toBe("armed");
  expect(tight.events.at(-1)!.detail).toBe("The fill price $69.91 is below the signed minimum sale price $69.98. Rule stays armed.");
});

test("the demo does not refuse below 1.00×: a reduction there still fills and raises the buffer (gate test G8)", () => {
  const late = localExecution(armed(), paired, 6.5, false);
  expect(late.kind).toBe("executed");
  if (late.kind !== "executed") return;
  expect(late.beforeBuffer).toBeLessThan(1);
  expect(late.afterBuffer).toBeGreaterThan(late.beforeBuffer);
});

test("revoke is local: rule disarmed, permission revoked; no attempt after it", () => {
  const st = demoRevoke(demoArmedState(armed()));
  expect(demoStatusLines(st).map((l) => l.value)).toEqual(["None", "Revoked"]);
  expect(st.events.at(-1)!.title).toBe("Rule disarmed, permission revoked");
  expect(demoAttempt(st, paired, 4.2, false)).toBe(st);
});

test("the demo path imports no gate, wallet, transaction or chain code", () => {
  const src = readFileSync(new URL("../src/demo-activity.ts", import.meta.url), "utf8");
  const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  for (const banned of ["./actions", "./wallet", "./tx", "./rpc", "./chain", "./revoke", "./rule-form", "./rule-view"]) expect(imports).not.toContain(banned);
});

// REPORT-H11 task 5 (H58), SPEC 8.3 (draft 25): the activity list shows the newest entry first.
test("H58: the demo log, newest first", () => {
  const armedState = demoArmedState(armed());
  const declinedState = demoAttempt(armedState, paired, 4.2, true);
  const st = demoAttempt(declinedState, paired, 4.2, false);
  // H118 (draft 35): "Sold 200 of 400 SOL" (was "Position reduced").
  expect(st.events.map((e) => e.title)).toEqual(["Rule armed", "Execution refused. Nothing changed.", "Sold 200 of 400 SOL"]);
  expect(newestFirst(st.events).map((e) => e.title)).toEqual(["Sold 200 of 400 SOL", "Execution refused. Nothing changed.", "Rule armed"]);
  // The state keeps the order it happened in; only the list is shown newest first.
  expect(st.events[0]!.title).toBe("Rule armed");
});
