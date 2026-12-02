import { expect, test } from "bun:test";
import { BREAKER_PROGRAM_ID as core } from "../../packages/core/src/program-id";
import { BREAKER_PROGRAM_ID } from "../src/program";

test("web app uses the program ID from packages/core", () => {
  expect(BREAKER_PROGRAM_ID).toBe(core);
});
