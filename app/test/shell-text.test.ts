import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PAGE_NAMES, SAMPLE_INDICATOR, pageTitle } from "../src/shell-text";

// Auftrag H26, SPEC 8b "Navigation" (draft 40).
// H132: the account indicator's text is never cut: on the sample "Sample account, simulated", below 400 px
// "Sample, simulated". The browser checks (app-layout, arm-check) measure it at 360 to 1440 px.
// H133: each page's document title is "Breaker — " and its name.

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

test("H132: every redraw sets the indicator from envLabel; the sample's markup, other labels as text", () => {
  expect(main).toContain('$("envlabel")!.innerHTML = envLabel();');
  expect(main).toContain('return view.kind === "demo" ? SAMPLE_INDICATOR : "Mainnet, read-only";');
  expect(main).toContain("if (wallet) return `Wallet ${esc(short(wallet.account.address))}`;");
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
