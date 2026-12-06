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

// H25 ledger (SPEC 8b, draft 39, "Replaced in section 8 by this layout: the dark header bar from 900 px and the
// header's 'How it works' button"): the two H108 tests of the header button (after the navigation, before the
// account indicator; shown from 1200 px with a light green ring) are replaced by the navigation tests in
// app-layout.test.ts.
