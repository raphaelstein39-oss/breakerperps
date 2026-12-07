import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { howDialogHtml } from "../src/intro";

// H108 (SPEC 8 "First visit", line 151, draft 34): the explanation stands in one window "How it works",
// reachable from every page. Its texts as SPEC gives them; the program line from deployments/mainnet.json
// (no request to the chain); the links from app/src/links.ts, each shown only when set, https only, the
// signature checked for its form. Replaces the H77/H89/H100 tests of the band (REPORT-H20, ledger).
const LEAD =
  "Breaker is an account-level stop for cross-margin accounts on Phoenix. You sign one rule: if the whole account falls below the buffer you set, an on-chain program reduces one position once. It cannot withdraw or open positions.";
const SCHEMA = [
  "Your wallet",
  "signs once",
  "Rule",
  "Phoenix permission",
  "Breaker's keeper, or anyone",
  "triggers it, cannot set size or price",
  "Breaker program",
  "Check before: buffer below your trigger",
  "One reduce-only order on Phoenix",
  "Check after: position smaller, buffer higher",
  "One transaction. If any step fails, nothing changes.",
];
const AFTER = [
  "It places one reduce-only order within your limits. If the fill is too small, the price is worse than your limit or the buffer does not improve, the whole transaction fails and nothing changes.",
  "You sign one rule and allow an address that only the Breaker program can sign for to place one order for your wallet on Phoenix. The Phoenix permission itself is general trading authority: market, direction, quantity and reduce-only are enforced only by the Breaker program's code.",
  "After its one order the rule is used up; to stay protected, you arm a new one. You can disarm the rule and revoke the permission at any time.",
];
const NOT_DEPLOYED = "The program is not deployed on mainnet yet. This page is a preview.";
const RECORD = { commit: "41bf022", sha256: "a".repeat(64), date: "2026-12-07", slot: 123 };
const SIG = "5" + "j".repeat(86);
const NO_LINKS = { video: "", source: "", execution: "" };
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c))).replace(/\s+/g, " ").trim();
const dlg = (over: Partial<Parameters<typeof howDialogHtml>[0]> = {}) => howDialogHtml({ deployment: null, links: NO_LINKS, ...over });

// H122 (Nachtrag 28, SPEC 8 "First visit", draft 35): the last paragraph begins with what happens after
// the one order; both sentences in one paragraph (all four readers asked what happens after the one order).
test("H122: the last paragraph begins with 'After its one order the rule is used up'", () => {
  const html = dlg();
  expect(html).toContain('<p class="bodycopy">After its one order the rule is used up; to stay protected, you arm a new one. You can disarm the rule and revoke the permission at any time.</p>');
  expect(html.match(/<p class="bodycopy">/g)?.length).toBe(3);
});

test("H108: the window's title, lead, schematic, caption and three paragraphs, in the order of SPEC", () => {
  const html = dlg();
  expect(html).toStartWith('<h2 id="howtitle" tabindex="-1">How it works</h2>');
  const t = text(html);
  const order = ["How it works", LEAD, ...SCHEMA, ...AFTER, NOT_DEPLOYED, "Close"].map((s) => t.indexOf(s));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  // The labels of the first prototype are gone (SPEC line 151).
  for (const old of ["Proof", "trip, no parameters", "Single-use permission"]) expect(t).not.toContain(old);
  // Three numbered parts, the schematic named for a screen reader, the close button.
  expect(html.match(/<span class="hw-num[^"]*" aria-hidden="true">[123]<\/span>/g)?.length).toBe(3);
  expect(html).toContain('<figure class="hw-schema" aria-label="Schematic of how Breaker works">');
  expect(html).toMatch(/<div class="dialogrow"><button type="button" class="lightbtn" id="howclose">Close<\/button><\/div>$/);
});

test("H108: without a recorded deployment the foot says the page is a preview", () => {
  const html = dlg();
  expect(html).toContain(`<p class="hw-chain">${NOT_DEPLOYED}</p>`);
  expect(html).not.toContain("explorer.solana.com");
});

test("H108: with a recorded deployment the foot links the short address to the explorer", () => {
  const html = dlg({ deployment: RECORD });
  const short = BREAKER_PROGRAM_ID.slice(0, 4) + "…" + BREAKER_PROGRAM_ID.slice(-4);
  expect(html).toContain(`<p class="hw-chain">On Solana mainnet: <a href="https://explorer.solana.com/address/${BREAKER_PROGRAM_ID}" target="_blank" rel="noopener">${short}</a></p>`);
  expect(text(html)).not.toContain(NOT_DEPLOYED);
});

test("H77, H108: empty links show nothing, not even a placeholder", () => {
  const html = dlg();
  for (const s of ["Watch the demo", "Source code", "A real execution on mainnet", 'class="hw-links"']) expect(html).not.toContain(s);
});

test("H77, H108: set links appear in order, after the program line; only https addresses and a well-formed signature", () => {
  const links = { video: "https://example.org/film", source: "https://example.org/src", execution: SIG };
  const html = dlg({ links });
  const foot = html.slice(html.indexOf('<p class="hw-chain">'));
  const a = [...foot.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[2], m[1]]);
  expect(a).toEqual([
    ["Watch the demo", "https://example.org/film"],
    ["Source code", "https://example.org/src"],
    ["A real execution on mainnet", `https://explorer.solana.com/tx/${SIG}`],
  ]);
  const bad = { video: "http://example.org/film", source: "javascript:alert(1)", execution: "not-a-signature" };
  expect(dlg({ links: bad })).not.toContain("<a ");
  const one = dlg({ links: { ...NO_LINKS, source: "https://example.org/src" } });
  expect([...one.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual(["Source code"]);
});

// H116 (Auftrag H21, Nachtrag 27): the owner set the execution to the first execution on mainnet (5 December,
// 10:31:35 UTC); the video and the source code stay empty. Before H21 this test asked for all three empty.
// H32 (Auftrag H32 point 5, Nachtrag 42): the owner set it to the third execution on mainnet, the recorded one
// (6 December, 20:52:40 UTC; signature read from chain); the video and the source code stay empty.
const RECORDED_EXECUTION = "5USM3MDtfdpJtJg2K4YJFjS8o6QFjw3YxZizVJ5ydvxCcJkkR91fsjnjrfW9rK4AbjXNFpv2bzA47RfQr68a27ye";
// B23 (REVIEW-GESAMT, Auftrag Stufe C 5): the owner set the video to https://youtu.be/a7jau7mSpRQ.
// B4 (Auftrag Stufe D): the owner set the source code to the public repository.
const DEMO_VIDEO = "https://youtu.be/a7jau7mSpRQ";
const SOURCE_CODE = "https://github.com/raphaelstein39-oss/breakerperps";
test("H77/H116/H32/B23/B4: app/src/links.ts holds three constants, all three set", () => {
  const src = readFileSync(new URL("../src/links.ts", import.meta.url), "utf8");
  const values = [...src.matchAll(/^export const (\w+) = "([^"]*)";$/gm)].map((m) => [m[1], m[2]]);
  expect(values).toEqual([["DEMO_VIDEO_URL", DEMO_VIDEO], ["SOURCE_CODE_URL", SOURCE_CODE], ["MAINNET_EXECUTION_SIGNATURE", RECORDED_EXECUTION]]);
});

test("B23/B4: the window links the video, the source code and the execution", async () => {
  const l = await import("../src/links");
  const html = howDialogHtml({ deployment: null, links: { video: l.DEMO_VIDEO_URL, source: l.SOURCE_CODE_URL, execution: l.MAINNET_EXECUTION_SIGNATURE } });
  expect(html).toContain(`href="${DEMO_VIDEO}"`);
  expect(html).toContain(`href="${SOURCE_CODE}"`);
  expect([...html.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual(["Watch the demo", "Source code", "A real execution on mainnet"]);
});

test("H116/H32: the window links that execution to its page on the explorer", () => {
  const html = howDialogHtml({ deployment: null, links: { video: "", source: "", execution: RECORDED_EXECUTION } });
  expect(html).toContain(`href="https://explorer.solana.com/tx/${RECORDED_EXECUTION}"`);
  expect(html).toContain(">A real execution on mainnet</a>");
});

test("H112: the window's title can take the focus, so the window opens at its top", () => {
  const html = howDialogHtml({ deployment: null, links: { video: "", source: "", execution: "" } });
  expect(html).toContain('<h2 id="howtitle" tabindex="-1">How it works</h2>');
});

test("H108: index.html holds one window for it, outside main, apart from the page's other dialog", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  expect(html).toContain('<dialog id="howdialog" class="howdialog" aria-labelledby="howtitle"></dialog>');
  expect(html.indexOf('id="howdialog"')).toBeGreaterThan(html.indexOf("</main>"));
});
