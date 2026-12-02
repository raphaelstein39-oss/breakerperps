import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vectors from "./vectors.json";
import { PERMISSION_DISCRIMINATOR, RULE_DISCRIMINATOR } from "../src/accounts";
import { discriminator } from "../src/discriminator";
import { PHOENIX_GLOBAL_CONFIGURATION, PHOENIX_PERP_ASSET_MAP, PHOENIX_PROGRAM_ID } from "../src/phoenix";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

test("rule discriminator is sha256('account:BreakerRule')[..8]", async () => {
  expect(hex(RULE_DISCRIMINATOR)).toBe(hex(await discriminator("account:BreakerRule")));
});

test("permission discriminator matches the rise-public decoder", () => {
  expect(hex(PERMISSION_DISCRIMINATOR)).toBe(vectors.permissionAccountDiscriminant);
});

test("Phoenix addresses match the vectors and docs/MAINNET-FACTS.md", () => {
  expect(PHOENIX_PROGRAM_ID).toBe(vectors.phoenixProgramId);
  const facts = readFileSync(join(import.meta.dir, "../../../docs/MAINNET-FACTS.md"), "utf8");
  expect(facts).toContain(`Global configuration \`${PHOENIX_GLOBAL_CONFIGURATION}\``);
  expect(facts).toContain(`perp asset map \`${PHOENIX_PERP_ASSET_MAP}\``);
});
