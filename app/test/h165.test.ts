import { expect, test } from "bun:test";
import * as ww from "../src/wallet-wait";
import { NO_WALLET_TEXT, noWalletLine, noWalletNote, phantomBrowseUrl, waitLineView } from "../src/wallet-wait";

// H165 (SPEC 8c "Open in a wallet app", draft 52): where the page offers "Open in Phantom" to a phone without a
// wallet, it offers "Open in Solflare" beside it, with the same sentence above both. The link is
// https://solflare.com/ul/v1/browse/<url>?ref=<ref>, <url> and <ref> URL-encoded and the same values as in the
// Phantom link. Released only after the owner has tried the link in Solflare's app (not by this commit).

const href = "https://breakerperps.com/path/to?account=5Ab%2Bc&x=1#activity";
const origin = "https://breakerperps.com";
const solflare = (h: string, o: string) => (ww as unknown as { solflareBrowseUrl: (h: string, o: string) => string }).solflareBrowseUrl(h, o);
const links = (html: string) => [...html.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map((m) => ({ attrs: m[1]!, text: m[2]! }));

test("H165: the Solflare browse link carries the same url and ref as the Phantom link, URL-encoded", () => {
  expect(solflare(href, origin)).toBe(`https://solflare.com/ul/v1/browse/${encodeURIComponent(href)}?ref=${encodeURIComponent(origin)}`);
  expect(solflare(href, origin)).toBe(
    "https://solflare.com/ul/v1/browse/https%3A%2F%2Fbreakerperps.com%2Fpath%2Fto%3Faccount%3D5Ab%252Bc%26x%3D1%23activity?ref=https%3A%2F%2Fbreakerperps.com",
  );
  expect(phantomBrowseUrl(href, origin).split("/ul/browse/")[1]).toBe(solflare(href, origin).split("/ul/v1/browse/")[1]);
});

test("H165: the line below Connect wallet offers both, Phantom then Solflare, after the one sentence", () => {
  const v = waitLineView(noWalletLine(true, href, origin))!;
  const a = links(v.html);
  expect(a.map((l) => l.text)).toEqual(["Open in Phantom", "Open in Solflare"]);
  expect(a[1]!.attrs).toContain(`href="${solflare(href, origin)}"`);
  expect(a[1]!.attrs).not.toContain("target=");
  expect(v.html.split("No Solana wallet was found in this browser.").length - 1).toBe(1);
  expect(v.html.indexOf("No Solana wallet was found")).toBeLessThan(v.html.indexOf("<a "));
});

test("H165: the arm dialog's note offers both after the same sentence", () => {
  const n = noWalletNote(true, href, origin);
  expect(links(n).map((l) => l.text)).toEqual(["Open in Phantom", "Open in Solflare"]);
  expect(n).toContain(`href="https://solflare.com/ul/v1/browse/${encodeURIComponent(href)}?ref=${encodeURIComponent(origin)}"`);
  expect(n.split("On a phone, open Breaker in your wallet app&#39;s browser.").length - 1).toBe(1);
});

test("H165: with a mouse neither link is offered", () => {
  expect(waitLineView(noWalletLine(false, href, origin))!.html).toBe(NO_WALLET_TEXT);
  expect(noWalletNote(false, href, origin)).not.toContain("solflare");
});
