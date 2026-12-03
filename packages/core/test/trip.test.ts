import { expect, test } from "bun:test";
import vectors from "./vectors.json";
import { PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_LOG_AUTHORITY } from "../src/phoenix";
import { arenaAddress, arenaGroup, buildTripInstruction, computeUnitLimit, numArenas } from "../src/trip";

// vectors.json: programs/breaker/tests/ts_vectors.rs, from `trip_ix`, the
// helper every LiteSVM trip test sends.
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

test("phoenix constants match the program tests", () => {
  expect(PHOENIX_GLOBAL_CONFIGURATION).toBe(vectors.phoenixGlobalConfiguration);
  expect(PHOENIX_LOG_AUTHORITY).toBe(vectors.phoenixLogAuthority);
});

for (const c of vectors.cases) {
  test(`${c.name}: trip instruction equals the program tests' trip_ix`, async () => {
    const ix = await buildTripInstruction({
      rule: c.rule,
      delegate: c.delegate,
      permission: c.permission,
      traderAccount: c.traderAccount,
      perpAssetMap: vectors.perpAssetMap,
      orderbook: c.trip.orderbook,
      spline: c.trip.spline,
      gti: c.trip.gti,
      atb: c.trip.atb,
    });
    expect({
      programId: ix.programId,
      accounts: ix.accounts.map((a) => ({ pubkey: a.pubkey, isSigner: a.isSigner, isWritable: a.isWritable })),
      data: hex(ix.data),
    }).toEqual(c.trip.instruction);
  });
}

test("arena addresses for index 1 to 3 equal the Rust SDK's (seed index as u16 little endian)", async () => {
  for (let i = 1; i <= 3; i++) {
    expect(await arenaAddress("global_trader_index", i)).toBe(vectors.arenaAddresses.globalTraderIndex[i - 1]!);
    expect(await arenaAddress("active_trader_buffer", i)).toBe(vectors.arenaAddresses.activeTraderBuffer[i - 1]!);
  }
});

function header(num: number, active: number): Uint8Array {
  // MultiArenaHeaderView (48 bytes) then SuperblockView: size u32, num_arenas u16, num_active_arenas u16.
  const d = new Uint8Array(80);
  const v = new DataView(d.buffer);
  v.setUint16(52, num, true);
  v.setUint16(54, active, true);
  return d;
}

test("arena group: header first, then num_arenas - 1 arenas (num_arenas, not num_active_arenas, as trip checks)", async () => {
  expect(numArenas(header(3, 1))).toBe(3);
  const h = "HCrPXLByGqRh2szQi3gj7oRdRVBNi1gccAyn4CQCT3HK";
  expect(await arenaGroup("global_trader_index", h, header(1, 1))).toEqual([h]);
  expect(await arenaGroup("global_trader_index", h, header(3, 1))).toEqual([h, ...vectors.arenaAddresses.globalTraderIndex.slice(0, 2)]);
  expect(() => numArenas(new Uint8Array(54))).toThrow("arena header");
  expect(() => numArenas(header(0, 0))).toThrow("arena header");
});

test("compute unit limit: simulated use plus 20%, at least 300,000, at most 1,400,000", () => {
  expect(computeUnitLimit(0)).toBe(300_000);
  expect(computeUnitLimit(176_865)).toBe(300_000);
  expect(computeUnitLimit(250_000)).toBe(300_000);
  expect(computeUnitLimit(250_001)).toBe(300_002);
  expect(computeUnitLimit(1_000_000)).toBe(1_200_000);
  expect(computeUnitLimit(1_166_667)).toBe(1_400_000);
  expect(computeUnitLimit(1_166_666)).toBe(1_400_000);
  expect(computeUnitLimit(1_166_665)).toBe(1_399_998);
  expect(computeUnitLimit(5_000_000)).toBe(1_400_000);
  expect(() => computeUnitLimit(-1)).toThrow();
  expect(() => computeUnitLimit(Number.NaN)).toThrow();
});
