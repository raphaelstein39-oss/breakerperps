import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { headingHtml, OPEN_ACCOUNT } from "../src/stress-page";
import { sourceFiles } from "./src-files";

// H108 (SPEC 8 "First visit", line 153, draft 34): the button reads "Load your account" on every page where
// it stands, and the window it opens is titled "Load your account"; beside it no note (the window says that
// the page reads an address and that nothing is signed). Replaces the H80 sentence beside the button.
test("H108: the button reads Load your account, with no note beside it", () => {
  expect(OPEN_ACCOUNT).toBe('<button class="lightbtn" id="openyouraccount">Load your account</button>');
});

test("H108: the window it opens is titled Load your account and says that nothing is signed", () => {
  const src = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const open = src.slice(src.indexOf("function openAccount()"), src.indexOf("function useSample()"));
  expect(open).toContain('<h2 id="dialogtitle">Load your account</h2>');
  expect(open).toContain("nothing is signed");
});

test("H108: no source renders the old label or the read-only note", () => {
  // B9: every file of app/src and app/measure, not a fixed list.
  const files = [...sourceFiles("src", [".ts", ".css"]), ...sourceFiles("measure", [".ts"])];
  const old = /Open your account|Open account<|readonly note|Read-only: you enter/;
  for (const { name, text } of files) expect({ name, old: old.test(text) }).toEqual({ name, old: false });
  // positive checks: the files were read, the new label is among them, and the pattern finds the old label
  expect(files.map((f) => f.name)).toEqual(expect.arrayContaining(["src/main.ts", "src/stress-page.ts", "src/styles.css", "measure/stress-account.ts"]));
  expect(files.some((f) => f.text.includes("Load your account"))).toBe(true);
  expect(old.test('<button class="lightbtn">Open your account</button>')).toBe(true);
});

// H99 (SPEC 8 "Said once", line 158, draft 34): where the rule page and the activity page do not show the
// breadcrumb for the sample (below 700 px), they carry the button as on the stress test.
test("H99: the sample's page head carries the button for narrow windows; a loaded account does not", () => {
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
