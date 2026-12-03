import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// REPORT-H6 H36, SPEC 8 (draft 17): "Stops watch one price. Breaker watches the
// whole account." stands in the header from 1200 px, between the navigation and
// the account indicator; below that width at the foot of every page. The same
// line is the page's description for search engines and link previews.

const MOTTO = "Stops watch one price. Breaker watches the whole account.";
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("H36: the line is the page's description", () => {
  expect(html.match(/<meta name="description" content="([^"]*)"/)?.[1]).toBe(MOTTO);
});

test("H36: in the header between the navigation and the account indicator, and once at the foot outside main", () => {
  const head = html.split('<header class="global">')[1]!.split("</header>")[0]!;
  const nav = head.indexOf("</nav>");
  const motto = head.indexOf(`<p class="motto note">${MOTTO}</p>`);
  const env = head.indexOf('<span class="env">');
  expect(nav).toBeGreaterThan(-1);
  expect(motto).toBeGreaterThan(nav);
  expect(env).toBeGreaterThan(motto);
  const after = html.split("</main>")[1]!;
  expect(after).toContain(`<p class="motto-foot note">${MOTTO}</p>`);
});
