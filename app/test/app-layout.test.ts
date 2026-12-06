import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Auftrag H25, SPEC 8b (owner decision, 6 December, draft 39): the app layout.
// Navigation. From 900 px a left sidebar, 232 px wide, in the navigation colour with a 1 px line to the content:
// the brand; "Account", "Rule" and "Activity" with today's icons, the current page on the pressed colour; at its
// foot the account indicator, "Load your account" and "How it works", which opens the existing window. Below
// 900 px a dark green top bar of 56 px with the brand, the account indicator and a 44x44 button labelled "How it
// works" (question mark icon), and the fixed bottom navigation "Account", "Rule", "Activity". The stress test is
// called "Account" in the navigation.

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const head = html.split('<header class="global">')[1]!.split("</header>")[0]!;
// The navigation's block in styles.css, from its comment to the next block (the Account page's rules follow it).
const nav = css.slice(css.indexOf("Navigation: from 900 px a left sidebar"), css.indexOf("App layout (SPEC 8b), the Account page"));
const block = (media: string) => {
  const at = nav.indexOf(media);
  expect(at).toBeGreaterThan(-1);
  return nav.slice(at);
};

test("8b: the navigation names the stress test Account, then Rule and Activity, with their icons", () => {
  const tabs = [...head.matchAll(/<button class="tab" data-nav="(\w+)"><svg[^>]*>.*?<\/svg><span>([^<]*)<\/span><\/button>/g)].map((m) => [m[1], m[2]]);
  expect(tabs).toEqual([["stress", "Account"], ["rule", "Rule"], ["activity", "Activity"]]);
  expect(head).not.toContain("Stress test");
});

test("8b: the sidebar's foot holds the account indicator, Load your account and How it works, in this order", () => {
  const foot = head.split('<div class="navfoot">')[1]!.split("</div>")[0]!;
  const env = foot.indexOf('<span class="env">');
  const load = foot.indexOf(">Load your account</button>");
  const how = foot.indexOf("data-howitworks>How it works</button>");
  expect(env).toBeGreaterThan(-1);
  expect(load).toBeGreaterThan(env);
  expect(how).toBeGreaterThan(load);
  expect(head.indexOf('<div class="navfoot">')).toBeGreaterThan(head.indexOf("</nav>"));
});

test("8b: below 900 px the top bar carries a 44x44 button labelled How it works, with a question mark", () => {
  const b = head.match(/<button type="button" class="howtop" data-howitworks aria-label="How it works">(.*?)<\/button>/)?.[1];
  expect(b).toBeDefined();
  expect(b).toContain("<circle");
  const below = block("@media (max-width:899px){");
  expect(below).toMatch(/\.howtop\{display:grid;[^}]*width:44px;height:44px/);
  expect(below).toMatch(/\.global\{position:sticky;[^}]*height:56px;[^}]*background:var\(--header\)/);
  expect(below).toMatch(/\.tabs\{position:fixed;left:0;right:0;bottom:0/);
});

test("8b: from 900 px the sidebar is 232 px wide, in the navigation colour, with a 1 px line to the content", () => {
  const side = block("@media (min-width:900px){");
  expect(side).toMatch(/body\{padding-left:232px\}/);
  expect(side).toMatch(/\.global\{position:fixed;left:0;top:0;bottom:0;[^}]*width:232px;[^}]*background:var\(--nav\);[^}]*border-right:1px solid var\(--line\)/);
  // The current page on the pressed colour (design/app-2026-12-06/README.md: pressed item #D3DCC8).
  expect(side).toMatch(/\.global \.tab\[aria-current=page\]\{background:var\(--tab-hover\)/);
  expect(css).toContain("--tab-hover:#D3DCC8;");
});
