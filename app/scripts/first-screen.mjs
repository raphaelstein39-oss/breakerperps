// H108 (SPEC 8 "First visit" and "First screen", lines 147-156, draft 34; replaces the H90 version of the band).
// Serves a built app/dist (measurement config, see measure-layout.mjs) and measures the opening state of
// the sample account, per window:
//   - 1920x945, 1800x880 and 1440x780: the finding, its line, the buttons and the chart down to its axis
//     labels without scrolling (fails otherwise; 1440x780 was reported only before draft 34);
//   - 390x844: the finding, its line, the buttons and "How it works" above the bottom navigation, and the
//     chart begins within the first screen (fails otherwise);
//   - from 1200 px: the chart's height is min(drawn, max(320, window height - 440));
//   - no band, no sample line, no sentence on places, no note beside the button; the line
//     "Stops watch one price. ..." directly below the finding, 20 px (18 px below 700 px), main text colour;
//   - the spacing of SPEC: 64/14/40/40 px from 1200 px; below 700 px 32/12/24 px and 20 px from the link's
//     44 px touch target to the chart (its text about 32 px above the chart, as in the prototype) (3 px tolerance);
//   - "How it works": in the header from 1200 px, as a link below the buttons below 1200 px; the window
//     opens from it, closes with Close, Escape and a click outside, and gives the focus back to the
//     control that opened it (also after main was redrawn while it was open); at 390 px it fits the window
//     and scrolls inside, without sideways scrolling.
// Screenshots: <screens>/H21-start-<w>x<h>.png, H21-howitworks-<w>-top.png, H21-howitworks-<w>-end.png,
// H21-start-ruleeffect-1920.png. A table goes to stdout and <screens>/H21-first-screen.json.
//
// Usage: node app/scripts/first-screen.mjs <dist dir> <screens dir>

import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { homedir } from "node:os";

const [dist, screens] = process.argv.slice(2);
if (!dist || !screens) {
  console.error("usage: node first-screen.mjs <dist dir> <screens dir>");
  process.exit(2);
}
const pw = await import(process.env.PLAYWRIGHT_CORE ?? join(homedir(), "breaker-tools/node_modules/playwright-core/index.mjs"));
await mkdir(screens, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain" };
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
const browser = await pw.chromium.launch();
const failures = [];
const rows = [];
const MOTTO = "Stops watch one price. Breaker watches the whole account.";

const WINDOWS = [
  { w: 1920, h: 945, need: "axis" },
  { w: 1800, h: 880, need: "axis" },
  { w: 1440, h: 780, need: "axis" },
  { w: 390, h: 844, need: "phone" },
];

async function measure(page) {
  return page.evaluate(() => {
    const vis = (e) => !!e && e.getBoundingClientRect().height > 0 && getComputedStyle(e).visibility !== "hidden";
    const box = (sel) => {
      const e = document.querySelector(sel);
      if (!vis(e)) return null;
      const b = e.getBoundingClientRect();
      return { top: Math.round(b.top), bottom: Math.round(b.bottom) };
    };
    const texts = [...document.querySelectorAll("#chart svg text")].map((t) => t.getBoundingClientRect()).filter((b) => b.width > 0);
    const svg = document.querySelector("#chart svg");
    const h1 = document.querySelector("#finding");
    const tops = new Set();
    if (h1) {
      const walk = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) {
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const b of range.getClientRects()) if (b.width > 0) tops.add(Math.round(b.top));
      }
    }
    const line = document.querySelector("#findingline");
    const ls = line ? getComputedStyle(line) : null;
    const textColor = getComputedStyle(document.body).color;
    const nav = document.querySelector(".tabs");
    const nowtext = document.querySelector(".buffernow .nowtext");
    return {
      gone: [".intro", ".samplenote", "#places", ".readonly"].filter((s) => document.querySelector(s)),
      header: Math.round(document.querySelector("header.global").getBoundingClientRect().bottom),
      finding: box("#finding"),
      findingLines: tops.size,
      line: box("#findingline"),
      lineText: line?.textContent.trim() ?? null,
      lineFont: ls ? ls.fontSize : null,
      lineColorIsText: ls ? ls.color === textColor : null,
      buttons: box(".findactions"),
      buttonLabels: [...document.querySelectorAll(".findactions button")].map((b) => b.textContent.trim()),
      howbelow: box(".howbelow"),
      howhead: box("header .howhead"),
      panel: box(".stresspanel"),
      chartTop: svg ? Math.round(svg.getBoundingClientRect().top) : null,
      chartHeight: svg ? Math.round(svg.getBoundingClientRect().height) : null,
      axisLabels: texts.length ? Math.round(Math.max(...texts.map((b) => b.bottom))) : null,
      nav: nav && getComputedStyle(nav).position === "fixed" ? Math.round(nav.getBoundingClientRect().top) : null,
      nowtext: nowtext ? nowtext.innerText.trim() : null,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
}

const near = (a, b, tol = 2) => a !== null && b !== null && Math.abs(a - b) <= tol;
// H116 (Auftrag H21): the owner set the execution link in app/src/links.ts.
const WINDOW_LINKS = [["A real execution on mainnet", "https://explorer.solana.com/tx/4rhx2UXKBXVcbnUykJBzG9TauC9pph9mhMTQ5m9a9htmHARwnipVWZMn7Ph5eP3KZe4vraKxeWSiMcs3fNH1xUVK"]];
const focusIs = (page, sel) => page.evaluate((s) => document.activeElement?.matches(s) ?? false, sel);

async function howWindow(page, win, where) {
  const opener = win.w >= 1200 ? "header .howhead" : "#main .howlink";
  const d = "#howdialog";
  const open = async () => {
    await page.focus(opener);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(80);
    return page.evaluate((s) => document.querySelector(s).open, d);
  };
  if (!(await page.$(opener)) || !(await page.$(d))) return failures.push(`${where}: no "How it works" control or no window`);
  if (!(await open())) return failures.push(`${where}: "How it works" does not open the window`);
  const state = await page.evaluate(() => {
    const d = document.querySelector("#howdialog");
    const r = d.getBoundingClientRect();
    return {
      title: d.querySelector("h2")?.textContent,
      // H112: the focus at the top (the title or the window itself), the window showing its start.
      focusTop: document.activeElement?.id === "howtitle" || document.activeElement === d,
      scrollTop: Math.round(d.scrollTop),
      titleInView: (() => { const t = d.querySelector("h2").getBoundingClientRect(); return t.top >= Math.max(0, r.top) && t.bottom <= Math.min(innerHeight, r.bottom); })(),
      // H116: the links at the window's foot.
      windowLinks: [...d.querySelectorAll(".hw-links a")].map((a) => [a.textContent, a.getAttribute("href")]),
      top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height),
      scrolls: d.scrollHeight > d.clientHeight + 1,
      sideways: d.scrollWidth - d.clientWidth,
      downShown: getComputedStyle(d.querySelector(".hw-down")).display !== "none",
    };
  });
  rows.push({ window: where, links: "How it works window", ...state });
  if (state.title !== "How it works") failures.push(`${where}: the window is titled ${JSON.stringify(state.title)}`);
  if (!state.focusTop) failures.push(`${where}: when the window opens the focus is not at its top (title or window)`);
  if (state.scrollTop !== 0 || !state.titleInView) failures.push(`${where}: the window does not show its start when it opens (scrollTop ${state.scrollTop}, title in view ${state.titleInView})`);
  if (JSON.stringify(state.windowLinks) !== JSON.stringify(WINDOW_LINKS)) failures.push(`${where}: the window's links are ${JSON.stringify(state.windowLinks)}`);
  // The picture of the window as it opens (H112: its start, the focus on the title), before Tab moves on.
  if (win.w === 1800 || win.w === 390) {
    const ring = await page.evaluate(() => getComputedStyle(document.querySelector("#howtitle")).outlineStyle);
    rows.push({ window: where, links: "title focus ring", ring });
    if (ring !== "none") failures.push(`${where}: the focused title shows a ring (${ring})`);
    await page.screenshot({ path: join(screens, `H21-howitworks-${win.w}-top.png`) });
  }
  // H112: Close is reached with Tab from there.
  let tabs = 0;
  while (tabs < 12 && !(await focusIs(page, "#howclose"))) { await page.keyboard.press("Tab"); tabs++; }
  const closeSeen = await page.evaluate(() => { const c = document.querySelector("#howclose").getBoundingClientRect(); const r = document.querySelector("#howdialog").getBoundingClientRect(); return c.top >= r.top && c.bottom <= r.bottom; });
  rows.push({ window: where, links: "Tab to Close", tabs, closeSeen });
  if (!(await focusIs(page, "#howclose"))) failures.push(`${where}: Close is not reached with Tab from the top of the window`);
  else if (!closeSeen) failures.push(`${where}: Close has the focus but is not in view`);
  if (state.top < 0 || state.bottom > win.h) failures.push(`${where}: the window (${state.top}-${state.bottom}) does not fit the screen`);
  if (state.sideways > 0) failures.push(`${where}: the window scrolls sideways (${state.sideways}px)`);
  if (win.w < 700 && state.downShown) failures.push(`${where}: below 700 px the line from the rule row to the program is shown`);
  if (win.w < 700 && !state.scrolls) failures.push(`${where}: below 700 px the window is expected to scroll inside`);
  if (win.w === 1800 || win.w === 390) {
    await page.evaluate((s) => { const e = document.querySelector(s); e.scrollTop = e.scrollHeight; }, d);
    await page.waitForTimeout(80);
    await page.screenshot({ path: join(screens, `H21-howitworks-${win.w}-end.png`) });
  }
  // H112: opened again after it was scrolled to its end, it shows its start again.
  await page.evaluate((s) => { const e = document.querySelector(s); e.scrollTop = e.scrollHeight; }, d);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(80);
  await open();
  const again = await page.evaluate(() => ({ scrollTop: Math.round(document.querySelector("#howdialog").scrollTop), focusTop: document.activeElement?.id === "howtitle" || document.activeElement === document.querySelector("#howdialog") }));
  if (again.scrollTop !== 0 || !again.focusTop) failures.push(`${where}: opened again after scrolling, the window shows scrollTop ${again.scrollTop}, focus at the top ${again.focusTop}`);
  // H111: pressing inside (selecting text) and releasing outside does not close it.
  {
    const lead = await page.evaluate(() => { const b = document.querySelector("#howdialog .hw-lead").getBoundingClientRect(); return { x: b.left + 20, y: b.top + 8 }; });
    await page.mouse.move(lead.x, lead.y);
    await page.mouse.down();
    await page.mouse.move(4, Math.round(win.h / 2), { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(80);
    const stillOpen = await page.evaluate((s) => document.querySelector(s).open, d);
    rows.push({ window: where, links: "press inside, release outside", stillOpen });
    if (!stillOpen) failures.push(`${where}: pressing inside the window and releasing outside closes it`);
    await page.evaluate(() => getSelection()?.removeAllRanges());
  }
  // Escape
  await page.keyboard.press("Escape");
  await page.waitForTimeout(80);
  if (await page.evaluate((s) => document.querySelector(s).open, d)) failures.push(`${where}: Escape does not close the window`);
  else if (!(await focusIs(page, opener))) failures.push(`${where}: after Escape the focus is not back on "How it works"`);
  // Close
  await open();
  await page.click("#howclose");
  await page.waitForTimeout(80);
  if (await page.evaluate((s) => document.querySelector(s).open, d)) failures.push(`${where}: Close does not close the window`);
  else if (!(await focusIs(page, opener))) failures.push(`${where}: after Close the focus is not back on "How it works"`);
  // A click outside
  await open();
  await page.mouse.click(4, Math.round(win.h / 2));
  await page.waitForTimeout(80);
  if (await page.evaluate((s) => document.querySelector(s).open, d)) failures.push(`${where}: a click outside does not close the window`);
  else if (!(await focusIs(page, opener))) failures.push(`${where}: after a click outside the focus is not back on "How it works"`);
  // H111: pressing outside and releasing inside does not close it either.
  await open();
  {
    const lead = await page.evaluate(() => { const b = document.querySelector("#howdialog .hw-lead").getBoundingClientRect(); return { x: b.left + 20, y: b.top + 8 }; });
    await page.mouse.move(4, Math.round(win.h / 2));
    await page.mouse.down();
    await page.mouse.move(lead.x, lead.y, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(80);
    if (!(await page.evaluate((s) => document.querySelector(s).open, d))) failures.push(`${where}: pressing outside the window and releasing inside closes it`);
    await page.evaluate(() => getSelection()?.removeAllRanges());
    await page.keyboard.press("Escape");
    await page.waitForTimeout(80);
  }
  // A click inside does not close it.
  await open();
  await page.click("#howdialog .hw-lead");
  await page.waitForTimeout(80);
  if (!(await page.evaluate((s) => document.querySelector(s).open, d))) failures.push(`${where}: a click inside the window closes it`);
  // Below 1200 px the opener is in main: main redrawn while the window is open (the page redraws on a stale
  // snapshot or a change of state); the focus goes to the new link. Put in here: main's markup set again.
  if (win.w < 1200) await page.evaluate(() => { const m = document.querySelector("#main"); m.innerHTML = m.innerHTML; });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(80);
  if (!(await focusIs(page, opener))) failures.push(`${where}: after a redraw of main the focus is not back on "How it works"`);
  if (win.w >= 1200) {
    // The header button's focus ring: 2 px, visible on the dark green.
    const ring = await page.evaluate((s) => {
      const c = getComputedStyle(document.querySelector(s));
      return { w: c.outlineWidth, style: c.outlineStyle, color: c.outlineColor };
    }, opener);
    rows.push({ window: where, links: "header button focus ring", ...ring });
    if (ring.w !== "2px" || ring.style === "none") failures.push(`${where}: focus ring of the header button ${ring.style} ${ring.w}`);
  }
}

for (const win of WINDOWS) {
  const ctx = await browser.newContext({ viewport: { width: win.w, height: win.h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(base + "/");
  await page.waitForSelector("#chart svg");
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  const m = await measure(page);
  const where = `${win.w}x${win.h}`;
  const wide = win.w >= 1200;
  const phone = win.w < 700;
  const expectH = wide ? Math.min(await page.evaluate(() => {
    const w = document.querySelector("#chart").clientWidth;
    return w < 520 ? 300 : Math.round(Math.min(420, Math.max(320, w * 0.36)));
  }), Math.max(320, win.h - 440)) : null;
  let lastNeeded, limit, ok;
  if (win.need === "axis") {
    lastNeeded = m.axisLabels;
    limit = win.h;
    ok = lastNeeded !== null && lastNeeded <= limit;
    if (!ok) failures.push(`${where}: the chart's axis labels end at ${lastNeeded}px, the first screen at ${limit}px`);
  } else {
    lastNeeded = Math.max(m.finding?.bottom ?? Infinity, m.line?.bottom ?? Infinity, m.buttons?.bottom ?? Infinity, m.howbelow?.bottom ?? Infinity);
    limit = m.nav ?? win.h;
    ok = lastNeeded <= limit && m.chartTop !== null && m.chartTop < limit;
    if (lastNeeded > limit) failures.push(`${where}: the finding, its line, the buttons and "How it works" end at ${lastNeeded}px, the bottom navigation starts at ${limit}px`);
    if (!(m.chartTop < limit)) failures.push(`${where}: the chart begins at ${m.chartTop}px, below the first screen (${limit}px)`);
  }
  rows.push({ window: where, links: "as built", ...m, expectChartHeight: expectH, need: win.need, lastNeeded, limit, ok });
  if (m.gone.length) failures.push(`${where}: still on the page: ${m.gone.join(", ")}`);
  if (m.lineText !== MOTTO) failures.push(`${where}: the line below the finding reads ${JSON.stringify(m.lineText)}`);
  if (m.lineFont !== (phone ? "18px" : "20px")) failures.push(`${where}: the line is ${m.lineFont}, wanted ${phone ? 18 : 20}px`);
  if (m.lineColorIsText !== true) failures.push(`${where}: the line is not in the main text colour`);
  if (JSON.stringify(m.buttonLabels) !== JSON.stringify(["Compare with and without Breaker", "Load your account"])) failures.push(`${where}: buttons ${JSON.stringify(m.buttonLabels)}`);
  if (wide ? !m.howhead || m.howbelow : m.howhead || !m.howbelow) failures.push(`${where}: "How it works" header ${!!m.howhead}, below the buttons ${!!m.howbelow}`);
  const [g1, g2, g3, g4] = phone ? [32, 12, 24, 20] : wide ? [64, 14, 40, 40] : [null, null, null, null];
  const lower = phone ? m.howbelow : m.buttons;
  if (g1 !== null && !(m.finding && m.line && m.buttons && m.panel && lower)) failures.push(`${where}: no gaps measured: finding ${!!m.finding}, line ${!!m.line}, buttons ${!!m.buttons}, link ${!!m.howbelow}, chart ${!!m.panel}`);
  else if (g1 !== null) {
    const got = [m.finding.top - m.header, m.line.top - m.finding.bottom, m.buttons.top - m.line.bottom, m.panel.top - lower.bottom];
    rows.push({ window: where, links: "gaps", gaps: got.join("/"), want: [g1, g2, g3, g4].join("/") });
    // The line's own leading adds to the visible gap; the box gaps are what the CSS sets.
    if (!near(got[0], g1, 3) || !near(got[1], g2, 3) || !near(got[2], g3, 3) || !near(got[3], g4, 3)) failures.push(`${where}: gaps header/line/buttons/chart ${got.join("/")} px, wanted ${g1}/${g2}/${g3}/${g4}`);
  }
  if (wide && m.nowtext !== "The collateral value is 3.11 times the maintenance margin.") failures.push(`${where}: Buffer now says ${JSON.stringify(m.nowtext)}`);
  if (!wide && !m.nowtext?.endsWith("At 1.00× the account can be liquidated.")) failures.push(`${where}: below 1200 px Buffer now lost its second sentence: ${JSON.stringify(m.nowtext)}`);
  if (expectH !== null && Math.abs(m.chartHeight - expectH) > 1) failures.push(`${where}: chart ${m.chartHeight}px high, expected ${expectH}px`);
  if (m.scrollWidth > win.w) failures.push(`${where}: scrolls sideways (${m.scrollWidth}px)`);
  await page.screenshot({ path: join(screens, `H21-start-${win.w}x${win.h}.png`) });
  if (win.w === 1920) {
    await page.locator("#ruleeffect").check();
    await page.waitForTimeout(150);
    const eff = await measure(page);
    if (Math.abs(eff.chartHeight - m.chartHeight) > 1) failures.push(`${where}: the chart changes height with the rule's effect (${m.chartHeight} to ${eff.chartHeight})`);
    if (!(eff.axisLabels <= win.h)) failures.push(`${where}: with the rule's effect the axis labels end at ${eff.axisLabels}px`);
    rows.push({ window: where, links: "rule effect on", ...eff, expectChartHeight: expectH, need: "axis", lastNeeded: eff.axisLabels, limit: win.h, ok: eff.axisLabels <= win.h });
    await page.screenshot({ path: join(screens, "H21-start-ruleeffect-1920.png") });
    await page.locator("#ruleeffect").uncheck();
  }
  await howWindow(page, win, where);
  if (errors.length) failures.push(`${where}: page errors ${errors.join(" | ")}`);
  await ctx.close();
}

// H111 on a phone: a tap outside the window closes it, a tap inside does not.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(base + "/");
  await page.waitForSelector("#chart svg");
  const isOpen = () => page.evaluate(() => document.querySelector("#howdialog").open);
  const tapOn = async (sel) => { const b = await page.locator(sel).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(120); };
  await tapOn("#main .howlink");
  if (!(await isOpen())) failures.push("390x844 touch: a tap on How it works does not open the window");
  else {
    await tapOn("#howdialog .hw-lead");
    const afterInside = await isOpen();
    await page.touchscreen.tap(4, 422);
    await page.waitForTimeout(120);
    const afterOutside = await isOpen();
    rows.push({ window: "390x844 touch", links: "tap inside, then outside", afterInside, afterOutside });
    if (!afterInside) failures.push("390x844 touch: a tap inside the window closes it");
    if (afterOutside) failures.push("390x844 touch: a tap outside the window does not close it");
  }
  await ctx.close();
}

const cols = ["window", "links", "header", "finding", "findingLines", "line", "buttons", "howbelow", "chartTop", "chartHeight", "expectChartHeight", "axisLabels", "nav", "need", "lastNeeded", "limit", "ok", "gaps", "want"];
const cell = (v) => (v && typeof v === "object" ? `${v.top}-${v.bottom}` : v ?? "");
console.log(cols.join("\t"));
for (const r of rows) console.log(cols.map((c) => cell(r[c])).join("\t"));
await writeFile(join(screens, "H21-first-screen.json"), JSON.stringify(rows, null, 2));
await browser.close();
server.close();
if (failures.length) {
  console.log(`FAIL ${failures.length}`);
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
console.log("PASS first screen");
