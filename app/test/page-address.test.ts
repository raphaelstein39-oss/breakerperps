import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { hashFor, pageFromHash } from "../src/page-address";

// H161, SPEC 8c "Address and page" (S1): the page follows the address. A hash edited by hand shows that page; an
// unknown hash shows the account page and is replaced by the account page's own address (no hash). Moving between
// Breaker's pages adds no history entries (replaceState), so "Back" leaves Breaker; that stays for v1.

test("known hashes name their page; no hash is the account page", () => {
  expect(pageFromHash("#rule")).toEqual({ page: "rule", known: true });
  expect(pageFromHash("#activity")).toEqual({ page: "activity", known: true });
  expect(pageFromHash("#compare")).toEqual({ page: "compare", known: true });
  expect(pageFromHash("")).toEqual({ page: "stress", known: true });
  expect(pageFromHash("#")).toEqual({ page: "stress", known: true });
});

test("an unknown hash is the account page, and not a known one", () => {
  expect(pageFromHash("#foo")).toEqual({ page: "stress", known: false });
  expect(pageFromHash("#stress")).toEqual({ page: "stress", known: false });
  expect(pageFromHash("#Rule")).toEqual({ page: "stress", known: false });
});

test("each page's own address: the account page has no hash", () => {
  expect(hashFor("stress")).toBe("");
  expect(hashFor("rule")).toBe("rule");
  expect(hashFor("activity")).toBe("activity");
  expect(hashFor("compare")).toBe("compare");
});

const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");

test("main.ts follows a hash edited by hand and writes each page's own address without a history entry", () => {
  // A hand edit fires hashchange; navigate() shows that page and replaces the address with the page's own (an unknown
  // hash becomes none). replaceState fires no hashchange, so this does not loop.
  expect(main.includes('window.addEventListener("hashchange", () => navigate(pageFromHash(location.hash).page));')).toBe(true);
  expect(main.includes("url.hash = hashFor(page);")).toBe(true);
  expect(main.includes("history.pushState")).toBe(false);
});

test("main.ts at start: the page from the hash, and an unknown hash replaced by the account page's address", () => {
  expect(main.includes("const start = pageFromHash(location.hash);")).toBe(true);
  expect(main.includes("if (!start.known) {")).toBe(true);
});
