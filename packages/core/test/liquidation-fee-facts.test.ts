import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIQUIDATION_FEE } from "../src/liquidation-fee";

// REPORT-H6 H35, REPORT-H7 task 5 (H45), SPEC 9 (draft 21): Phoenix's
// liquidation fee as read from mainnet by programs/breaker/examples/mainnet_facts.rs
// (run by the owner, slot 477160644, 2026-12-03 23:47 UTC). The constant in core
// must be the effective rate the facts file records for every market read, with
// the slots, the date and the time of that read. No value here is typed from memory.

const facts = readFileSync(join(import.meta.dir, "../../../docs/MAINNET-FACTS.md"), "utf8");
const section = facts.split("## Liquidation fee")[1] ?? "";

test("docs/MAINNET-FACTS.md records the liquidation fee: global default, exchange portion and one row per market", () => {
  expect(section).not.toBe("");
  expect(section).toMatch(/`global_liquidation_fee_bps`: \d+/);
  expect(section).toMatch(/`liquidation_fee_exchange_portion_bps`: \d+/);
  for (const sym of ["SOL", "BTC", "ETH", "NVDA"]) expect(section).toMatch(new RegExp(`\\| ${sym} \\| \\d+ \\| (true|false) \\| \\d+ \\| \\d+ \\|`));
});

test("the effective rate is the market's override if one is set, else the global default", () => {
  const global = Number(section.match(/`global_liquidation_fee_bps`: (\d+)/)?.[1]);
  for (const sym of ["SOL", "BTC", "ETH", "NVDA"]) {
    const [, , has, override, eff] = section.match(new RegExp(`\\| ${sym} \\| (\\d+) \\| (true|false) \\| (\\d+) \\| (\\d+) \\|`))!;
    expect([sym, Number(eff)]).toEqual([sym, has === "true" ? Number(override) : global]);
  }
});

test("the constant in core is the recorded effective rate for every market read, with both slots, the date and the time", () => {
  const configSlot = Number(facts.match(/Global configuration `[^`]+` at slot (\d+)/)?.[1]);
  const mapSlot = Number(facts.match(/perp asset map `[^`]+` and arena headers at slot (\d+)/)?.[1]);
  const [, readOn, readAt] = facts.match(/Read on (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2} UTC)/)!;
  expect(LIQUIDATION_FEE).not.toBeNull();
  const fee = LIQUIDATION_FEE!;
  expect([fee.configSlot, fee.mapSlot, fee.readOn, fee.readAt]).toEqual([configSlot, mapSlot, readOn!, readAt!]);
  const rows = [...section.matchAll(/^\| ([A-Z]+) \| \d+ \| (?:true|false) \| \d+ \| (\d+) \|$/gm)].map((m) => [m[1]!, Number(m[2])] as const);
  expect(rows.map(([sym]) => sym)).toEqual(["SOL", "BTC", "ETH", "NVDA"]);
  expect(Object.entries(fee.bps)).toEqual(rows.map(([sym, eff]) => [sym, eff]));
});
