// What this checks: the app layout in a browser: first screens, no sideways scrolling from 360 to 1920 px, the account indicator. Local build and fixtures; a request leaving the machine fails the run unless outside.mjs lists it.
//
// Auftrag H25, SPEC 8b "Goal" (draft 39): the app layout's first screens and its widths, in a browser.
//   - 390x844 (touch), sample account: the finding, the line "Stops watch one price. Breaker watches the whole
//     account.", the levels card with its last row "With Breaker", "How Breaker works" with its three steps and its
//     last sentence, and the button to the rule page stand between the top bar and the bottom navigation, unscrolled.
//   - 1440x900 and 1920x1080, sample account: the finding, its line, the button, the chart card down to its numbered
//     legend, and "How Breaker works" stand within the window, unscrolled.
//   - No page scrolls sideways at any width from 360 to 1920 px: the four pages of the sample and the fixture pages
//     of a real account (stress test, rule page, live activity).
//   - Pictures of the four pages at 390x844, 1440x900 and 1920x1080 (top of the window and the whole page).
//   - H132 (Auftrag H26, SPEC 8b draft 40): on the sample the account indicator reads "Sample account, simulated",
//     below 400 px "Sample, simulated", never cut, at 360x780, 375x812, 390x844, 414x896 and 1440x900 on all four
//     pages, and after the window narrows and widens again (414 -> 360 -> 414). The other three labels ("Loading
//     account", "Mainnet, read-only", "Wallet Cy2k…METU") are put into the indicator by the check at the same
//     widths (their geometry only; arm-check shows a loaded account's at 320 and 360 px). Pictures of the top bar
//     at 320, 360, 400 and 414 px.
//   - H134 (Auftrag H27, SPEC 8b draft 41): where one line does not fit, the indicator's text wraps onto a second
//     line inside the top bar, never cut. 320x568 and 400x860 (the order gives no height for 400) are judged on all
//     four pages like the other widths: at 320 every label takes two lines, both wholly inside the indicator and
//     the top bar, clear of the brand and "How it works"; at 360, 375, 390, 400, 414 and 1440 one line, as in H26.
//     The window also narrows to 320 and widens again (414 -> 360 -> 320 -> 414).
//   - H135, H136 (Auftrag H28, SPEC 8b draft 42): below 360 px the brand shows only its mark (the word clipped from
//     sight, the button's accessible name unchanged, "Breaker, account"); from 360 px the word shows. The indicator
//     breaks only at a space: "Sample, simulated", "Sample account, simulated" (from 400), "Loading account",
//     "Mainnet, read-only", "Wallet Cy2k…YETU", "Wallet GMWm…QWMD" and "Wallet WWWW…WWWW" (the last five put in by the
//     check with the markup of src/shell-text.ts) at 320, 344, 360, 375, 390, 400, 414 and 1440: nothing cut, wholly
//     inside the bar, no line ending inside the address or after "read-"; below 360 px one line each, from 360 px
//     one line, the two wide addresses at most two. Pictures of the top bar at 320 and 360 px with the sample and
//     with "Wallet WWWW…WWWW" (80 px high).
//   - H133 (same): document.title "Breaker — Account", "Breaker — With and without a rule", "Breaker — Your rule",
//     "Breaker — Activity", when a page is opened by its address and after every way between them: the tabs,
//     the brand, the ways to the comparison and its way back (link from 900 px, back arrow below).
// Nothing leaves the machine: every request outside the served build is aborted and fails the run.
//
// Usage: node app/scripts/app-layout.mjs <dist dir> <screens dir>
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { homedir } from "node:os";
import { brandFaults, brandSummary, indicatorFaults, indicatorLines, indicatorSummary, readBrand, readIndicator, sampleText } from "./indicator.mjs";

const [dist, screens] = process.argv.slice(2);
if (!dist || !screens) {
  console.error("usage: node app-layout.mjs <dist dir> <screens dir>");
  process.exit(2);
}
await mkdir(screens, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT_CORE ?? join(homedir(), "breaker-tools/node_modules/playwright-core/index.mjs"));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  for (const p of [path === "/" ? "/index.html" : path, "/index.html"]) {
    try {
      const body = await readFile(join(dist, p));
      res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" });
      return res.end(body);
    } catch {}
  }
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const passes = [];
const notes = [];
const fail = (where, what) => failures.push(`${where}: ${what}`);
const pass = (where, what) => passes.push(`${where}: ${what}`);
const note = (where, what) => notes.push(`${where}: ${what}`);
const strays = new Set();

async function context(browser, w, h, touch) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    strays.add(u);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page, errors };
}

const open = async (page, path) => {
  await page.goto("about:blank");
  await page.goto(`${base}${path}`);
  await page.waitForSelector("#main > *", { timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
};

/**
 * The box of the first element that matches and is drawn (width and height above 0), in the window, unscrolled;
 * null if none is drawn. An element hidden by display:none has a box of 0x0 and does not count.
 */
const boxOf = (page, sel) =>
  page.evaluate((s) => {
    for (const e of document.querySelectorAll(s)) {
      const r = e.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), text: (e.innerText ?? e.textContent ?? "").replace(/\s+/g, " ").trim() };
    }
    return null;
  }, sel);

const browser = await pw.chromium.launch();
try {
  // Goal, 390x844.
  {
    const where = "goal 390x844";
    const { ctx, page, errors } = await context(browser, 390, 844, true);
    await open(page, "/");
    const top = (await boxOf(page, "header.global"))?.bottom ?? 0;
    const tabs = (await boxOf(page, "nav.tabs"))?.top ?? 844;
    const scrollY = await page.evaluate(() => scrollY);
    if (scrollY !== 0) fail(where, `the page opens scrolled (${scrollY})`);
    const want = [
      ["the finding", "#finding", "This account can be liquidated before either stop triggers."],
      ["its line", "#findingline", "Stops watch one price. Breaker watches the whole account."],
      ["the levels card", ".levels", "As SOL and NVDA fall"],
      ['its last row "With Breaker"', ".levels .withbreaker", "With Breaker"],
      ['"How Breaker works"', ".howworks", "How Breaker works"],
      ["its last sentence", ".howworks .cannot", "It cannot withdraw or open positions."],
      ["the button to the rule page", ".torule", "Preview a rule"],
    ];
    for (const [name, sel, text] of want) {
      const b = await boxOf(page, sel);
      if (!b) fail(where, `${name} (${sel}) is not drawn on the page`);
      else if (!b.text.includes(text)) fail(where, `${name} does not say "${text}" (${b.text.slice(0, 80)})`);
      else if (b.top < top || b.bottom > tabs) fail(where, `${name} stands at ${b.top}-${b.bottom} px, outside ${top}-${tabs} (between the top bar and the bottom navigation)`);
      else pass(where, `${name} at ${b.top}-${b.bottom} px, within ${top}-${tabs}`);
    }
    // The three steps, each with its title and its line.
    const steps = await page.evaluate(() => [...document.querySelectorAll(".howworks ol > li")].map((li) => li.innerText.replace(/\s+/g, " ").trim()));
    if (steps.length !== 3) fail(where, `"How Breaker works" has ${steps.length} steps, not 3`);
    await page.screenshot({ path: join(screens, "goal-390x844.png") });
    if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }
  // Goal, 1440x900 and 1920x1080.
  for (const [w, h] of [[1440, 900], [1920, 1080]]) {
    const where = `goal ${w}x${h}`;
    const { ctx, page, errors } = await context(browser, w, h, false);
    await open(page, "/");
    const want = [
      ["the finding", "#finding", "This account can be liquidated before either stop triggers."],
      ["its line", "#findingline", "Stops watch one price. Breaker watches the whole account."],
      ["the button to the rule page", ".torule", "Preview a rule"],
      ["the chart card", ".chartcard", ""],
      ["the chart", "#chart svg", ""],
      ["its numbered legend", ".chartcard #events", "Liquidation level"],
      ['"How Breaker works"', ".howworks", "How Breaker works"],
      ["its last sentence", ".howworks .cannot", "It cannot withdraw or open positions."],
    ];
    for (const [name, sel, text] of want) {
      const b = await boxOf(page, sel);
      if (!b) fail(where, `${name} (${sel}) is not drawn on the page`);
      else if (text && !b.text.includes(text)) fail(where, `${name} does not say "${text}" (${b.text.slice(0, 80)})`);
      else if (b.top < 0 || b.bottom > h) fail(where, `${name} stands at ${b.top}-${b.bottom} px, below the window's ${h} px`);
      else pass(where, `${name} at ${b.top}-${b.bottom} px, within ${h}`);
    }
    // The chart card down to its numbered legend: the legend is inside the card, and the card's top too.
    await page.screenshot({ path: join(screens, `goal-${w}x${h}.png`) });
    if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }
  // H132, H134, H135, H136: the account indicator and the brand of the header.
  {
    const SIZES = [[320, 568], [344, 882], [360, 780], [375, 812], [390, 844], [400, 860], [414, 896], [1440, 900]];
    // The labels put in by the check, as the app's own markup (src/shell-text.ts, H136). A missing export is a
    // fault, then the label goes in as plain text, as the app before H136 drew it.
    const shellText = await import("../src/shell-text.ts").catch((e) => ({ loadError: String(e) }));
    if (shellText.loadError) fail("H136 markup", `src/shell-text.ts does not load: ${shellText.loadError}`);
    if (typeof shellText.MAINNET_INDICATOR !== "string") fail("H136 markup", "src/shell-text.ts exports no MAINNET_INDICATOR; the check puts in plain text");
    if (typeof shellText.walletIndicator !== "function") fail("H136 markup", "src/shell-text.ts exports no walletIndicator; the check puts in plain text");
    const mainnet = shellText.MAINNET_INDICATOR ?? "Mainnet, read-only";
    const walletMarkup = (a) => (typeof shellText.walletIndicator === "function" ? shellText.walletIndicator(a) : `Wallet ${a}`);
    const OTHERS = [
      ["Loading account", "Loading account"],
      ["Mainnet, read-only", mainnet],
      ["Wallet Cy2k…YETU", walletMarkup("Cy2k…YETU")],
      ["Wallet GMWm…QWMD", walletMarkup("GMWm…QWMD")],
      ["Wallet WWWW…WWWW", walletMarkup("WWWW…WWWW")],
    ];
    const judge = async (page, where, expected) => {
      const g = await readIndicator(page);
      const f = indicatorFaults(g, expected, indicatorLines(g.vw, expected));
      if (f.length) for (const x of f) fail(where, `H132-H136 indicator: ${x}`);
      else pass(where, `H132-H136 indicator ${indicatorSummary(g)}`);
    };
    const judgeBrand = async (page, where) => {
      const b = await readBrand(page);
      const f = brandFaults(b);
      if (f.length) for (const x of f) fail(where, `H135 brand: ${x}`);
      else pass(where, `H135 ${brandSummary(b)}`);
    };
    const put = (page, markup) => page.evaluate((m) => { document.getElementById("envlabel").innerHTML = m; }, markup);
    for (const [w, h] of SIZES) {
      const { ctx, page, errors } = await context(browser, w, h, w < 900);
      for (const [name, path] of [["account", "/"], ["compare", "/#compare"], ["rule", "/#rule"], ["activity", "/#activity"]]) {
        await open(page, path);
        await judge(page, `${w}x${h} ${name}`, sampleText(w));
        await judgeBrand(page, `${w}x${h} ${name}`);
      }
      if ([320, 344, 360, 400, 414].includes(w)) {
        await open(page, "/");
        await page.screenshot({ path: join(screens, `header-${w}x${h}.png`), clip: { x: 0, y: 0, width: w, height: 56 } });
      }
      for (const [label, markup] of OTHERS) {
        await put(page, markup);
        await judge(page, `${w}x${h} label "${label}" (put in by the check)`, label);
        // A wide address may run out of the 56 px bar (REPORT-H27): its picture shows 80 px.
        if ((w === 320 || w === 360) && label === "Wallet WWWW…WWWW")
          await page.screenshot({ path: join(screens, `header-wallet-WWWW-${w}x${h}.png`), clip: { x: 0, y: 0, width: w, height: 80 } });
      }
      if (errors.length) fail(`${w}x${h} indicator`, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }
    {
      const { ctx, page } = await context(browser, 414, 896, true);
      await open(page, "/");
      for (const [w, h] of [[360, 780], [344, 882], [320, 568], [414, 896]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(150);
        await judge(page, `resized to ${w}x${h}`, sampleText(w));
        await judgeBrand(page, `resized to ${w}x${h}`);
      }
      await ctx.close();
    }
  }

  // H133: the document title on every page and after every way between them.
  {
    const TITLES = { stress: "Breaker — Account", compare: "Breaker — With and without a rule", rule: "Breaker — Your rule", activity: "Breaker — Activity" };
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const where = `H133 ${w}x${h}`;
      const { ctx, page, errors } = await context(browser, w, h, w < 900);
      const title = () => page.title();
      const expect = async (step, want) => {
        const t = await title();
        if (t !== want) fail(where, `${step}: the title is "${t}", expected "${want}"`);
        else pass(where, `${step}: "${t}"`);
      };
      for (const [hash, key] of [["/", "stress"], ["/#compare", "compare"], ["/#rule", "rule"], ["/#activity", "activity"]]) {
        await open(page, hash);
        await expect(`opened at ${hash}`, TITLES[key]);
      }
      // The raw index.html, before the script runs.
      const raw = await page.evaluate(async () => (await (await fetch("/index.html")).text()).match(/<title>([^<]*)<\/title>/)?.[1]);
      if (raw !== TITLES.stress) fail(where, `index.html's <title> is "${raw}"`);
      else pass(where, `index.html's <title>: "${raw}"`);
      await open(page, "/");
      const click = async (step, sel, want) => {
        const n = await page.locator(`${sel} >> visible=true`).count();
        if (!n) { fail(where, `${step}: ${sel} is not drawn`); return false; }
        await page.locator(`${sel} >> visible=true`).first().click();
        await page.waitForTimeout(150);
        await expect(step, want);
        return true;
      };
      await click("tab Rule", "nav.tabs .tab[data-nav=rule]", TITLES.rule);
      await click("tab Activity", "nav.tabs .tab[data-nav=activity]", TITLES.activity);
      await click("tab Account", "nav.tabs .tab[data-nav=stress]", TITLES.stress);
      await click("tab Rule again", "nav.tabs .tab[data-nav=rule]", TITLES.rule);
      await click("brand", "header.global .brand", TITLES.stress);
      for (const [name, sel] of [["Compare with and without Breaker", "#comparebtn"], ['the levels card\'s "With Breaker"', ".levels .withbreaker"]]) {
        if (!(await page.locator(`${sel} >> visible=true`).count())) { note(where, `${name} (${sel}) is not drawn at this width; not used`); continue; }
        await click(`to the comparison by ${name}`, sel, TITLES.compare);
        const back = w >= 900 ? ".cmphead .backlink" : ".cmptitle .backarrow";
        await click(`back by ${w >= 900 ? 'the link "Account"' : 'the arrow "Back to account"'}`, back, TITLES.stress);
      }
      await click("tab Activity from the account", "nav.tabs .tab[data-nav=activity]", TITLES.activity);
      if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }
  }

  // No sideways scroll, 360 to 1920 px.
  const pages = [
    ["account", "/"],
    ["compare", "/#compare"],
    ["rule", "/#rule"],
    ["activity", "/#activity"],
  ];
  if (existsSync(join(dist, "measure/stress-account.html"))) pages.push(["fixture account", "/measure/stress-account.html#owner"], ["fixture account long", "/measure/stress-account.html#long"]);
  if (existsSync(join(dist, "measure/rule-account.html"))) pages.push(["fixture rule", "/measure/rule-account.html"]);
  if (existsSync(join(dist, "measure/live-activity.html"))) for (const s of ["armed", "executed", "rearmed", "expired", "leftover"]) pages.push([`fixture live ${s}`, `/measure/live-activity.html#${s}`]);
  const widths = [360, 375, 390, 414, 600, 699, 700, 820, 899, 900, 1000, 1100, 1200, 1280, 1440, 1600, 1920];
  for (const w of widths) {
    const { ctx, page, errors } = await context(browser, w, 900, w < 900);
    let wide = 0;
    for (const [name, path] of pages) {
      await open(page, path);
      const sw = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      if (sw > w) {
        wide++;
        const culprit = await page.evaluate((vw) => {
          const out = [];
          for (const e of document.querySelectorAll("body *")) {
            const r = e.getBoundingClientRect();
            if (r.right > vw + 0.5 && r.width > 0 && !e.closest("svg")) out.push(`${e.tagName.toLowerCase()}.${[...e.classList].join(".")} ${Math.round(r.right)}`);
            if (out.length > 3) break;
          }
          return out.join(", ");
        }, w);
        fail(`${w}px ${name}`, `the page is ${sw} px wide (${culprit})`);
      }
    }
    if (!wide) pass(`${w}px`, `no sideways scroll on ${pages.length} pages`);
    if (errors.length) fail(`${w}px`, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }
  // Pictures.
  for (const [w, h] of [[390, 844], [1440, 900], [1920, 1080]]) {
    const { ctx, page } = await context(browser, w, h, w < 900);
    for (const [name, path] of pages.slice(0, 4)) {
      await open(page, path);
      await page.screenshot({ path: join(screens, `${name}-${w}x${h}-top.png`) });
      await page.screenshot({ path: join(screens, `${name}-${w}x${h}-full.png`), fullPage: true });
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
for (const u of strays) fail("outside", `a request left the page for ${u}`);
for (const p of passes) console.log(`ok   ${p}`);
for (const n of notes) console.log(`NOTE ${n}`);
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `FAIL ${failures.length} app layout checks` : "PASS app layout checks");
process.exit(failures.length ? 1 : 0);
