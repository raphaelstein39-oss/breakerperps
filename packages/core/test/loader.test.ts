import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAddressEncoder, type Address } from "@solana/kit";
import { ALLOWED_ASSET_IDS } from "../src/allowlist";
import { decodeProgramAccount, decodeProgramDataHeader } from "../src/loader";

const enc = (a: string) => getAddressEncoder().encode(a as Address);
const PROGRAMDATA = "8ZqB5Z5x8F3gVWb4Gd2v3H6sJ7m7Fy4cK5Y5sP3oX1Bq";
const AUTHORITY = "US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx";

test("ALLOWED_ASSET_IDS equals the program's allowlist in programs/breaker/src/rule.rs", () => {
  const rule = readFileSync(join(import.meta.dir, "../../../programs/breaker/src/rule.rs"), "utf8");
  const ids = rule.match(/ALLOWED_ASSET_IDS: \[u32; \d+\] = \[([\d, ]+)\]/)?.[1];
  expect(ids).toBeDefined();
  expect([...ALLOWED_ASSET_IDS]).toEqual(ids!.split(",").map((s) => Number(s.trim())));
});

// Upgradeable loader state (bincode): u32 tag, then the variant's fields.
test("program account points at its programdata account", () => {
  const data = new Uint8Array(36);
  data[0] = 2;
  data.set(enc(PROGRAMDATA), 4);
  expect(decodeProgramAccount(data)).toBe(PROGRAMDATA);
  data[0] = 3;
  expect(() => decodeProgramAccount(data)).toThrow();
});

test("programdata header gives slot and upgrade authority, or none when frozen", () => {
  const data = new Uint8Array(45 + 16);
  data[0] = 3;
  new DataView(data.buffer).setBigUint64(4, 476_715_967n, true);
  data[12] = 1;
  data.set(enc(AUTHORITY), 13);
  expect(decodeProgramDataHeader(data)).toEqual({ slot: 476_715_967n, upgradeAuthority: AUTHORITY });
  data[12] = 0;
  expect(decodeProgramDataHeader(data)).toEqual({ slot: 476_715_967n, upgradeAuthority: null });
  data[0] = 2;
  expect(() => decodeProgramDataHeader(data)).toThrow();
});
