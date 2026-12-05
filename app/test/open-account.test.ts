import { expect, test } from "bun:test";
import { headingHtml, OPEN_ACCOUNT } from "../src/stress-page";

// H99 (SPEC 8 "Said once", line 158, draft 33): where the rule page and the activity page do not show the
// breadcrumb for the sample (below 700 px), they carry "Open your account" with the hint from the stress test.
test("H99: the sample's page head carries Open your account for narrow windows; a loaded account does not", () => {
  const demo = headingHtml("Configure rule", "Sample cross-margin account (simulated)", true, "", "A preview.");
  expect(demo).toContain(`<div class="narrowopen">${OPEN_ACCOUNT}</div>`);
  expect(demo).toContain('<div class="trail">');
  const acct = headingHtml("Configure rule", "Account Cy2k…METU", false);
  expect(acct).not.toContain("openyouraccount");
});

test("H99: a page head with its own action keeps only that action", () => {
  const h = headingHtml("Account stress test", "Loading", true, OPEN_ACCOUNT);
  expect(h.split("openyouraccount").length - 1).toBe(1);
  expect(h).not.toContain("narrowopen");
});

test("H99: the button shows below 700 px only, for the sample", async () => {
  const css = await Bun.file(new URL("../src/styles.css", import.meta.url)).text();
  expect(css).toContain(".narrowopen{display:none}");
  expect(css).toContain("@media (max-width:699px){.sample .narrowopen{display:block}}");
});
