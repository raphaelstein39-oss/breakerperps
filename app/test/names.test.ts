import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { loadingPageHtml } from "../src/loading";
import { noPositionHtml } from "../src/no-position";

// H156, H157, H158 (SPEC 8c "Names"): the account page's heading is "Account" also while loading and for an account
// without a position (H156). The way to the activity page reads "Activity" everywhere (H157). The demo's text says
// "on the Account page" (H158). main.ts draws the no-position heading and the demo's note itself, so those two are
// read from its source, as shell-text.test.ts reads the indicator's wiring.

const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
const ADDR = "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU";

test("H156: the account page while loading is headed \"Account\"", () => {
  const h = loadingPageHtml("stress", ADDR);
  expect(h).toContain("<h1>Account</h1>");
  expect(h).not.toContain("Account stress test");
});

test("H156: the account page of an account without a position is headed \"Account\"", () => {
  expect(main.includes('heading("Account stress test"')).toBe(false);
  expect(main.includes("heading(PAGE_NAMES.stress, ")).toBe(true);
});

test("H157: the no-position panel's way to the activity page reads \"Activity\"", () => {
  for (const page of ["stress", "rule"] as const) {
    const h = noPositionHtml(page);
    expect(h).toContain('<button class="darkbtn" data-nav="activity">Activity</button>');
    expect(h).not.toContain("Rule activity");
  }
});

test("H158: the demo's note names the Account page", () => {
  expect(main.includes("Change the scenario or the point on the Account page.")).toBe(true);
  expect(main.includes("Stress test page")).toBe(false);
});

// H159 (SPEC 8c "Names"): the breadcrumb and "What you sign" call the sample "Sample account, simulated", as the
// indicator and the chip do. main.ts draws both names (accountLabel, accountName).
test("H159: the breadcrumb and \"What you sign\" call the sample \"Sample account, simulated\"", () => {
  expect(main.includes('view.kind === "demo" ? "Sample account, simulated" : `Account ${short(view.authority!)}`')).toBe(true);
  expect(main.includes('const accountName = () => (view.kind === "demo" ? "Sample account, simulated" : view.authority!);')).toBe(true);
  expect(main.includes("Sample cross-margin account (simulated)")).toBe(false);
  expect(main.includes("Sample account (simulated)")).toBe(false);
});
