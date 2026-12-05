import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIQUIDATION_FEE } from "../src/liquidation-fee";

// REPORT-H6 H35, REPORT-H7 task 5 (H45), SPEC 9 (draft 21): Phoenix's
// liquidation fee as read from mainnet by programs/breaker/examples/mainnet_facts.rs
// (run by the owner on 3 December; H96: run again on 5 December over Solana's public RPC, adding the
// transfer fee tiers). The constant in core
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

// H96 (SPEC 8.1 and 9, draft 32): the transfer fee tiers per market, from the same read.
const tiersSection = facts.split("## Transfer fee tiers")[1] ?? "";
test("H96: docs/MAINNET-FACTS.md records four transfer fee tiers per market, and core holds the same rates", () => {
  expect(tiersSection).not.toBe("");
  const rows = [...tiersSection.matchAll(/^\| ([A-Z]+) \| \d+ \| (\d+): (\d+) \| (\d+): (\d+) \| (\d+): (\d+) \| (\d+): (\d+) \| (\d+) \| (\d+) \|$/gm)];
  expect(rows.map((m) => m[1])).toEqual(["SOL", "BTC", "ETH", "NVDA"]);
  for (const m of rows) {
    const rates = [m[3], m[5], m[7], m[9]].map(Number);
    expect([m[1], rates]).toEqual([m[1], LIQUIDATION_FEE!.haircutTiersBps[m[1]!]!]);
    expect([Number(m[10]), Number(m[11])]).toEqual([Math.min(...rates), Math.max(...rates)]);
  }
  expect(Object.keys(LIQUIDATION_FEE!.haircutTiersBps)).toEqual(["SOL", "BTC", "ETH", "NVDA"]);
  expect(tiersSection).toContain(`Perp asset map at slot ${LIQUIDATION_FEE!.mapSlot}.`);
});
