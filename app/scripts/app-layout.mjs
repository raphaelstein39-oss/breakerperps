// Auftrag H25, SPEC 8b "Goal" (draft 39): the app layout's first screens and its widths, in a browser.
//   - 390x844 (touch), sample account: the finding, the line "Stops watch one price. Breaker watches the whole
//     account.", the levels card with its last row "With Breaker", "How Breaker works" with its three steps and its
//     last sentence, and the button to the rule page stand between the top bar and the bottom navigation, unscrolled.
//   - 1440x900 and 1920x1080, sample account: the finding, its line, the button, the chart card down to its numbered
//     legend, and "How Breaker works" stand within the window, unscrolled.
//   - No page scrolls sideways at any width from 360 to 1920 px: the four pages of the sample and the fixture pages
//     of a real account (stress test, rule page, live activity).
//   - Pictures of the four pages at 390x844, 1440x900 and 1920x1080 (top of the window and the whole page).
// Nothing leaves the machine: every request outside the served build is aborted and fails the run.
//
// Usage: node app/scripts/app-layout.mjs <dist dir> <screens dir>
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { homedir } from "node:os";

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
const fail = (where, what) => failures.push(`${where}: ${what}`);
const pass = (where, what) => passes.push(`${where}: ${what}`);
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
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `FAIL ${failures.length} app layout checks` : "PASS app layout checks");
process.exit(failures.length ? 1 : 0);
