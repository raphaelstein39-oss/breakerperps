import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// SPEC 8 (line 136, draft 34; H108): "Stops watch one price. Breaker watches the whole account." stands on
// the stress test below the finding while the sample is on screen (first-visit.test.ts); the header and
// the foot of the pages do not carry it. It stays the page's description for search engines and link
// previews. The header carries the brand, the navigation, "How it works" (from 1200 px, CSS) and the
// account indicator. Replaces the H36 test of the line in the header and at the foot (REPORT-H20, ledger).

const MOTTO = "Stops watch one price. Breaker watches the whole account.";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("H36: the line is the page's description", () => {
  expect(html.match(/<meta name="description" content="([^"]*)"/)?.[1]).toBe(MOTTO);
});

test("H108: neither the header nor the foot carries the line", () => {
  const body = html.split("<body>")[1]!;
  expect(body).not.toContain(MOTTO);
  expect(body).not.toContain("motto");
});

test("H108: the header carries How it works after the navigation, before the account indicator", () => {
  const head = html.split('<header class="global">')[1]!.split("</header>")[0]!;
  const nav = head.indexOf("</nav>");
  const how = head.indexOf('<button type="button" class="howhead" data-howitworks>How it works</button>');
  const env = head.indexOf('<span class="env">');
  expect(nav).toBeGreaterThan(-1);
  expect(how).toBeGreaterThan(nav);
  expect(env).toBeGreaterThan(how);
});

test("H108: the header button shows from 1200 px only, with a 2 px focus ring in the light green", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  expect(css).toContain(".howhead{display:none");
  expect(css).toMatch(/@media \(min-width:1200px\)\{[^}]*\.head \.howhead\{display:inline-flex/);
  expect(css).toContain(".head .howhead:focus-visible{outline:2px solid var(--with)");
});
