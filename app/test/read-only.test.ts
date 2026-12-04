import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as page from "../src/stress-page";

// REPORT-H15 task 4 (H80), SPEC 8.1 (draft 29): beside the button that opens an own account the stress
// test says what it does. One piece of markup, used by main.ts (with and without positions) and the
// measurement's account page.
const SENTENCE = "Read-only: you enter a wallet address. No wallet is connected.";

test("H80: the button that opens an account carries the read-only sentence beside it", () => {
  const action = (page as Record<string, unknown>).OPEN_ACCOUNT;
  expect(typeof action).toBe("string");
  expect(action as string).toMatch(new RegExp(`<button class="lightbtn" id="openyouraccount">Open your account</button><p class="readonly note">${SENTENCE}</p>`));
});

test("H80: every place that renders the button uses that markup", () => {
  for (const f of ["../src/main.ts", "../measure/stress-account.ts"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    expect({ f, raw: src.includes('id="openyouraccount">Open your account</button>`') }).toEqual({ f, raw: false });
  }
});
