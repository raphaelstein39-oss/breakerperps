import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H15 task 1 (H77), SPEC 8 "First visit" (drafts 29 and 31, H89): while the sample account is on
// screen the stress test opens with an introduction, a band above both columns, then the sample line
// directly above the finding. Body text, no heading of its own, not for a
// loaded account. The program line comes from deployments/mainnet.json (no request to the chain); the
// links from app/src/links.ts, each shown only when set, https only, the signature checked for its form.
const paired = DEMO_SCENARIOS[0]!;
const MOTTO = "Stops watch one price. Breaker watches the whole account.";
const WHAT =
  "Breaker is an account-level stop for cross-margin accounts on Phoenix. You sign one rule: if the whole account falls below the buffer you set, an on-chain program reduces one position once. It cannot withdraw or open positions.";
const HOW = [
  "You sign one rule and allow an address that only the Breaker program can sign for to place one order for your wallet on Phoenix.",
  "Anyone can send the transaction that triggers the rule; Breaker's keeper does. The program reads the account's buffer on chain and goes on only if it is below your trigger.",
  "It places one reduce-only order within your limits. If the fill is too small, the price is worse than your limit or the buffer does not improve, the whole transaction fails and nothing changes.",
  "The Phoenix permission itself is general trading authority: market, direction, quantity and reduce-only are enforced only by the Breaker program's code. The rule page says this again before you sign.",
  "You can disarm the rule and revoke the permission at any time.",
];
const SAMPLE = "The account below is a sample, simulated: 350 NVDA long and 400 SOL long, each with a stop-loss.";
const NOT_DEPLOYED = "The program is not deployed on mainnet yet. This page is a preview.";
const RECORD = { commit: "41bf022", sha256: "a".repeat(64), date: "2026-12-07", slot: 123 };
const SIG = "5" + "j".repeat(86);
const NO_LINKS = { video: "", source: "", execution: "" };

const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "",
  intro: { deployment: null, links: NO_LINKS }, ...over,
});
const introOf = (html: string) => html.match(/<div class="intro band">([\s\S]*?)<\/div><div class="stressmain">/)?.[1] ?? null;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c))).replace(/\s+/g, " ").trim();

test("H77: the introduction stands above the finding, in the order of SPEC, with its sentences as written", () => {
  const intro = introOf(stressPageHtml(input()));
  expect(intro).not.toBeNull();
  const t = text(intro!);
  const order = [MOTTO, WHAT, NOT_DEPLOYED, "How it works", ...HOW].map((s) => t.indexOf(s));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(intro).toContain('<p class="intromotto">' + MOTTO + "</p>");
  // "How it works" is closed at first, and the introduction has no heading of its own.
  expect(intro).toMatch(/<details class="howitworks"><summary>How it works<\/summary><div class="howbody">/);
  expect(intro).not.toMatch(/<details[^>]* open/);
  expect(intro).not.toMatch(/<h[1-6]/);
  // The finding stays the page's h1.
  expect(stressPageHtml(input()).match(/<h1/g)?.length).toBe(1);
});

test("H89: the band stands first in the grid, above both columns; the sample line directly above the finding; no breadcrumb", () => {
  const html = stressPageHtml(input({ trail: "Phoenix / Sample" }));
  expect(html).toMatch(/^<div class="stressgrid hasband"><div class="intro band">/);
  expect(text(introOf(html)!)).not.toContain(SAMPLE);
  expect(html).toContain(`<div class="heading stresshead"><div><p class="samplenote note">${SAMPLE}</p><h1 id="finding"`);
  expect(html).not.toContain('class="trail"');
  // Program line and links in one group (the right column from 1200 px), the text before it.
  expect(introOf(html)).toMatch(/<p class="introtext">[^<]*<\/p><div class="introside"><p class="programline">/);
  // A loaded account keeps its breadcrumb and has no band.
  const acct = stressPageHtml(input({ kind: "account", trail: "Phoenix / Account" }));
  expect(acct).toContain('<div class="trail">Phoenix / Account</div><h1 id="finding"');
  expect(acct).not.toContain("hasband");
});

test("H77: without a recorded deployment the program line says the page is a preview", () => {
  const intro = introOf(stressPageHtml(input()))!;
  expect(text(intro)).toContain(NOT_DEPLOYED);
  expect(intro).not.toContain("explorer.solana.com");
  expect(text(intro)).not.toContain("The program is on Solana mainnet");
});

test("H77: with a recorded deployment the program line links the short address to the explorer", () => {
  const intro = introOf(stressPageHtml(input({ intro: { deployment: RECORD, links: NO_LINKS } })))!;
  const short = BREAKER_PROGRAM_ID.slice(0, 4) + "…" + BREAKER_PROGRAM_ID.slice(-4);
  expect(intro).toContain(`The program is on Solana mainnet: <a href="https://explorer.solana.com/address/${BREAKER_PROGRAM_ID}" target="_blank" rel="noopener">${short}</a>`);
  expect(text(intro)).not.toContain(NOT_DEPLOYED);
});

test("H77: empty links show nothing, not even a placeholder", () => {
  const intro = introOf(stressPageHtml(input()))!;
  for (const s of ["Watch the demo", "Source code", "A real execution on mainnet", 'class="introlinks"']) expect(intro).not.toContain(s);
});

test("H77: set links appear in order; only https addresses and a well-formed signature", () => {
  const links = { video: "https://example.org/film", source: "https://example.org/src", execution: SIG };
  const intro = introOf(stressPageHtml(input({ intro: { deployment: null, links } })))!;
  const a = [...intro.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[2], m[1]]);
  expect(a).toEqual([
    ["Watch the demo", "https://example.org/film"],
    ["Source code", "https://example.org/src"],
    ["A real execution on mainnet", `https://explorer.solana.com/tx/${SIG}`],
  ]);
  const bad = { video: "http://example.org/film", source: "javascript:alert(1)", execution: "not-a-signature" };
  const none = introOf(stressPageHtml(input({ intro: { deployment: null, links: bad } })))!;
  expect(none).not.toContain("<a ");
  const one = introOf(stressPageHtml(input({ intro: { deployment: null, links: { ...NO_LINKS, source: "https://example.org/src" } } })))!;
  expect([...one.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual(["Source code"]);
});

test("H77: a loaded account shows no introduction", () => {
  const html = stressPageHtml(input({ kind: "account" }));
  expect(html).not.toContain('class="intro"');
  for (const s of [WHAT, SAMPLE, "How it works"]) expect(text(html)).not.toContain(s);
});

test("H77: app/src/links.ts holds three constants, all empty until the owner sets them", () => {
  const src = readFileSync(new URL("../src/links.ts", import.meta.url), "utf8");
  const values = [...src.matchAll(/^export const (\w+) = "([^"]*)";$/gm)].map((m) => [m[1], m[2]]);
  expect(values.map((v) => v[0])).toEqual(["DEMO_VIDEO_URL", "SOURCE_CODE_URL", "MAINNET_EXECUTION_SIGNATURE"]);
  expect(values.every((v) => v[1] === "")).toBe(true);
});
