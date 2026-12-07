import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as shell from "../src/shell-text";
import { PAGE_NAMES, SAMPLE_INDICATOR, pageTitle } from "../src/shell-text";

// Auftrag H26, SPEC 8b "Navigation" (draft 40).
// H132: the account indicator's text is never cut: on the sample "Sample account, simulated", below 400 px
// "Sample, simulated". The browser checks (app-layout, arm-check) measure it at 360 to 1440 px.
// H133: each page's document title is "Breaker — " and its name.
// Auftrag H28, SPEC 8b "Navigation" (draft 42).
// H135: below 360 px the brand in the top bar shows only its mark; the word stays for screen readers.
// H136: the indicator breaks only at a space, never inside the shortened wallet address or inside "read-only".

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const html = read("index.html");
const main = read("src/main.ts");
const css = read("src/styles.css");

test("H132: on the sample the indicator reads 'Sample account, simulated'; the word 'account' is the part that goes below 400 px", () => {
  expect(SAMPLE_INDICATOR).toBe('Sample<span class="envlong"> account</span>, simulated');
  expect(SAMPLE_INDICATOR.replace(/<[^>]+>/g, "")).toBe("Sample account, simulated");
  expect(SAMPLE_INDICATOR.replace(/<span class="envlong">[^<]*<\/span>/, "")).toBe("Sample, simulated");
});

test("H132: below 400 px the word 'account' is not shown; the indicator keeps its 14 px", () => {
  expect(css).toMatch(/@media \(max-width:399px\)\{\s*\.global \.envlong\{display:none\}\s*\}/);
  expect(css).not.toMatch(/\.env[^{]*\{[^}]*font-size:1[0-3]px/);
});

// H28 ledger: the two lines below pinned the mainnet and wallet labels as plain text (H26); H136 gives both markup.
test("H132, H136: every redraw sets the indicator from envLabel, with the markup of shell-text.ts", () => {
  expect(main).toContain('$("envlabel")!.innerHTML = envLabel();');
  // Auftrag H36 (H155): the choice of the indicator moved to shell-text.ts indicatorFor; its cases are tested in
  // account-choice.test.ts with the same markup constants.
  expect(main).toContain("return indicatorFor(view.kind, wallet ? esc(short(wallet.account.address)) : null);");
});

test("H136: 'read-only' and the shortened address are each one unbreakable piece; the texts stay", () => {
  const s = shell as Record<string, unknown>;
  expect(s.MAINNET_INDICATOR).toBe('Mainnet, <span class="nobr">read-only</span>');
  expect(typeof s.walletIndicator).toBe("function");
  const wallet = s.walletIndicator as (a: string) => string;
  expect(wallet("Cy2k…YETU")).toBe('Wallet <span class="nobr">Cy2k…YETU</span>');
  const text = (m: string) => m.replace(/<[^>]+>/g, "");
  expect(text(s.MAINNET_INDICATOR as string)).toBe("Mainnet, read-only");
  expect(text(wallet("WWWW…WWWW"))).toBe("Wallet WWWW…WWWW");
});

test("H136: an unbreakable piece of the indicator does not wrap, in the top bar and in the sidebar", () => {
  expect(css).toMatch(/(^|\n)\.env \.nobr\{white-space:nowrap\}/);
});

test("H135: the brand's word is its own span; its accessible name stays 'Breaker, account'", () => {
  expect(html).toContain('<button class="brand" data-nav="stress" aria-label="Breaker, account"><span class="logo" id="brandmark" aria-hidden="true"></span><span class="brandword">Breaker</span></button>');
});

test("H135: below 360 px the top bar's brand word is hidden from sight only (clipped, not display:none)", () => {
  const m = css.match(/@media \(max-width:359px\)\{([^@]*?)\n\}/);
  expect(m).not.toBeNull();
  const rule = m![1];
  expect(rule).toContain(".global .brandword{");
  expect(rule).toMatch(/\.global \.brandword\{[^}]*position:absolute[^}]*clip-path:inset\(50%\)/);
  expect(rule).not.toMatch(/display:none|visibility:hidden/);
});

test("H133: each page's document title is 'Breaker — ' and its name", () => {
  expect(PAGE_NAMES).toEqual({ stress: "Account", compare: "With and without a rule", rule: "Your rule", activity: "Activity" });
  expect(pageTitle("stress")).toBe("Breaker — Account");
  expect(pageTitle("compare")).toBe("Breaker — With and without a rule");
  expect(pageTitle("rule")).toBe("Breaker — Your rule");
  expect(pageTitle("activity")).toBe("Breaker — Activity");
});

test("H133: every redraw sets the title from pageTitle, nowhere else", () => {
  expect(main).toContain("document.title = pageTitle(page);");
  expect(main.match(/document\.title\s*=/g)?.length).toBe(1);
});

test("H133: index.html opens with the Account page's title; og:title, description and preview image stay", () => {
  expect(html.match(/<title>[^<]*<\/title>/g)).toEqual(["<title>Breaker — Account</title>"]);
  expect(html).toContain('<meta property="og:title" content="Breaker" />');
  expect(html).toContain('<meta name="description" content="Stops watch one price. Breaker watches the whole account." />');
  expect(html).toContain('<meta property="og:description" content="Stops watch one price. Breaker watches the whole account." />');
  expect(html).toContain('<meta property="og:image" content="https://breakerperps.com/og.png" />');
});
