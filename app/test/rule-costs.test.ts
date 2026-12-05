import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { ARM_COST, DEPLOYMENT_LEAD, deploymentRowsHtml } from "../src/rule-screen";

// H94 and H97 (SPEC 8.2, drafts 31 and 32). The rendered placement is checked in one-position.test.ts.
test("H94: the Deployment block's opening sentence is the SPEC's, verbatim", () => {
  expect(DEPLOYMENT_LEAD).toBe(
    "This site and this program are new, so your wallet may show a warning before you sign. Below is what you can check yourself: the program, the recorded build and who can change the code.",
  );
});

test("H94: no text in the app tells the trader to ignore, dismiss or click past a warning", () => {
  const dir = new URL("../src/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
    const src = readFileSync(new URL(f, dir), "utf8");
    expect([f, /(ignore|dismiss|skip|bypass|click past|proceed anyway)[^.]{0,40}warning/i.test(src)]).toEqual([f, false]);
    expect([f, /warning[^.]{0,40}(is safe|can be ignored|is harmless|is expected)/i.test(src)]).toEqual([f, false]);
  }
});

test("H97: the cost sentence names both rents, what comes back and what does not", () => {
  expect(ARM_COST).toBe(
    "Besides the transaction fee, arming pays rent for two accounts: about 0.0014 SOL for the rule account, which comes back when you disarm, and about 0.0015 SOL for a new Phoenix permission account (read on 4 December 2026), which revoking does not return.",
  );
});

test("H94: the deployment rows are unchanged below the sentence", () => {
  expect(deploymentRowsHtml("account", null, undefined)).toContain("Program ID");
});
