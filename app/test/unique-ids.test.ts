import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOW_WORKS } from "../src/account-page";
import { howDialogHtml } from "../src/intro";

// H139 (Auftrag H32, Nachtrag 42 Befund 2; REPORT-H31): the id "howtitle" stood twice on the Account page, on "How
// Breaker works" and on the title of the window "How it works". An id is unique in the document; the window stays
// named by its title through aria-labelledby. Here the Account page's parts that carry these ids: the shell
// (index.html, with both dialogs), "How Breaker works" and the window's content as main.ts writes it. The browser
// check (scripts/ids-check.mjs) counts every id on all pages, sample and loaded account, with the windows open and
// closed.

const shell = readFileSync(join(import.meta.dir, "../index.html"), "utf8");
const dialog = howDialogHtml({ deployment: null, links: { video: "", source: "", execution: "" } });
const ids = (html: string) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);

test("the Account page with the window \"How it works\": every id once", () => {
  const all = [...ids(shell), ...ids(HOW_WORKS), ...ids(dialog)];
  expect(all.filter((x, i) => all.indexOf(x) !== i)).toEqual([]);
});

test("the window is named by its own title, and only it carries that id", () => {
  const ref = shell.match(/<dialog id="howdialog"[^>]*aria-labelledby="([^"]+)"/)?.[1];
  expect(ref).toBeDefined();
  expect(dialog).toMatch(new RegExp(`<h2 id="${ref}"[^>]*>How it works</h2>`));
  expect(ids(HOW_WORKS)).not.toContain(ref!);
  expect(ids(shell)).not.toContain(ref!);
});

test('"How Breaker works" stays named by its own heading', () => {
  const ref = HOW_WORKS.match(/<section class="howworks" aria-labelledby="([^"]+)"/)?.[1];
  expect(ref).toBeDefined();
  expect(HOW_WORKS).toMatch(new RegExp(`<h2 id="${ref}"[^>]*>How Breaker works</h2>`));
});
