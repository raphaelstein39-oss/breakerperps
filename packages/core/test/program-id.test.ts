import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BREAKER_PROGRAM_ID } from "../src/program-id";

// The on-chain program's declare_id! is the one source; this constant must match it.
test("BREAKER_PROGRAM_ID matches declare_id! in programs/breaker/src/lib.rs", () => {
  const lib = readFileSync(join(import.meta.dir, "../../../programs/breaker/src/lib.rs"), "utf8");
  const declared = lib.match(/declare_id!\("([1-9A-HJ-NP-Za-km-z]{32,44})"\)/)?.[1];
  expect(declared).toBeDefined();
  expect(BREAKER_PROGRAM_ID).toBe(declared!);
});

test("BREAKER_PROGRAM_ID is not the rise-public example program", () => {
  expect(BREAKER_PROGRAM_ID).not.toBe("6oy4nTsJWjAyMX86fxbWVK7UfpWPzzG6AdLouhLNkoen");
});
