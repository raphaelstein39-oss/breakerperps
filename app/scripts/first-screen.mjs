// H90 (SPEC 8 "First screen", draft 31): the opening state of the sample account in the first screen.
// Serves a built app/dist (measurement config, see measure-layout.mjs) and measures, per window:
//   - 1920x945 and 1800x880: band, sample line, finding, the sentence below it, the buttons and the chart
//     down to its axis labels without scrolling (fails otherwise);
//   - 1440x780: the chart down to the 1.00x line (reported, not failed: SPEC names it a target);
//   - 390x844: the finding ends above the bottom navigation (fails otherwise);
//   - from 1200 px: the chart's height is min(drawn, max(320, window height - 560)); the sentence below the
//     finding has at most 75 characters per rendered line (fails otherwise).
// Each window is measured twice: as built (links from app/src/links.ts, empty until the owner sets them)
// and with three placeholder links added to the band, as the production page may carry them.
// Screenshots: <screens>/H17-stress-<w>x<h>.png, H17-stress-howitworks-open-1920.png,
// H17-stress-ruleeffect-1920.png. A table goes to stdout (tab separated) and <screens>/H17-first-screen.json.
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

const WINDOWS = [
  { w: 1920, h: 945, need: "axis" },
  { w: 1800, h: 880, need: "axis" },
  { w: 1440, h: 780, need: "liq", reportOnly: true },
  { w: 390, h: 844, need: "finding" },
];

async function measure(page) {
  return page.evaluate(() => {
    const r = (sel) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
    const bottom = (sel) => {
      const x = r(sel);
      return x && x.height > 0 ? Math.round(x.bottom) : null;
    };
    const texts = [...document.querySelectorAll("#chart svg text")].map((t) => t.getBoundingClientRect()).filter((b) => b.width > 0);
    const svg = document.querySelector("#chart svg");
    const liq = document.querySelector("#chart path.l-liq");
    // Characters per rendered line of the sentence below the finding.
    const places = document.querySelector("#places");
    let maxChars = null;
    if (places) {
      const lines = new Map();
      const walk = document.createTreeWalker(places, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) {
        for (let i = 0; i < n.data.length; i++) {
          const range = document.createRange();
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const b = range.getClientRects()[0];
          if (!b) continue;
          const top = Math.round(b.top);
          lines.set(top, (lines.get(top) ?? 0) + 1);
        }
      }
      // A space at a line end is not drawn on that line; count what each line holds.
      maxChars = Math.max(...lines.values());
    }
    const h1 = document.querySelector("#finding");
    const h1Lines = h1 ? new Set([...h1.getClientRects()].length ? (() => {
      const tops = new Set();
      const walk = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) {
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const b of range.getClientRects()) if (b.width > 0) tops.add(Math.round(b.top));
      }
      return [...tops];
    })() : []).size : null;
    return {
      band: bottom(".intro.band"),
      sample: bottom(".samplenote"),
      finding: bottom("#finding"),
      findingLines: h1Lines,
      places: bottom("#places"),
      placesMaxChars: maxChars,
      buttons: bottom(".findactions"),
      chartTop: svg ? Math.round(svg.getBoundingClientRect().top) : null,
      chartHeight: svg ? Math.round(svg.getBoundingClientRect().height) : null,
      liqLine: liq ? Math.round(liq.getBoundingClientRect().top) : null,
      axisLabels: texts.length ? Math.round(Math.max(...texts.map((b) => b.bottom))) : null,
      nav: (() => {
        const n = document.querySelector(".tabs");
        return n && getComputedStyle(n).position === "fixed" ? Math.round(n.getBoundingClientRect().top) : null;
      })(),
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
}

async function addLinks(page) {
  await page.evaluate(() => {
    const side = document.querySelector(".introside");
    if (!side || side.querySelector(".introlinks")) return;
    const ul = document.createElement("ul");
    ul.className = "introlinks";
    ul.innerHTML = ["Watch the demo", "Source code", "A real execution on mainnet"].map((t) => `<li><a href="#" target="_blank" rel="noopener">${t}</a></li>`).join("");
    side.appendChild(ul);
  });
  // The band changed height; let the page lay out and the chart keep its window-only height.
  await page.waitForTimeout(100);
}

for (const win of WINDOWS) {
  for (const links of ["as built", "three links"]) {
    const ctx = await browser.newContext({ viewport: { width: win.w, height: win.h }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(base + "/");
    await page.waitForSelector("#chart svg");
    await page.evaluate(() => document.fonts.ready);
    if (links === "three links") await addLinks(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const m = await measure(page);
    const where = `${win.w}x${win.h} ${links}`;
    const expectH = win.w >= 1200 ? Math.min(await page.evaluate(() => {
      const w = document.querySelector("#chart").clientWidth;
      return w < 520 ? 300 : Math.round(Math.min(420, Math.max(320, w * 0.36)));
    }), Math.max(320, win.h - 560)) : null;
    const lastNeeded = win.need === "axis" ? m.axisLabels : win.need === "liq" ? m.liqLine : m.finding;
    const limit = win.need === "finding" ? m.nav ?? win.h : win.h;
    const ok = lastNeeded !== null && lastNeeded <= limit;
    rows.push({ window: `${win.w}x${win.h}`, links, ...m, expectChartHeight: expectH, need: win.need, lastNeeded, limit, ok });
    if (!ok) (win.reportOnly ? console.log : (s) => failures.push(s))(`${where}: ${win.need} ends at ${lastNeeded}px, the first screen at ${limit}px${win.reportOnly ? " (reported, not failed)" : ""}`);
    if (expectH !== null && Math.abs(m.chartHeight - expectH) > 1) failures.push(`${where}: chart ${m.chartHeight}px high, expected ${expectH}px`);
    if (win.w >= 1200 && m.placesMaxChars > 75) failures.push(`${where}: the sentence below the finding holds ${m.placesMaxChars} characters in a line, more than 75`);
    if (m.scrollWidth > win.w) failures.push(`${where}: scrolls sideways (${m.scrollWidth}px)`);
    if (links === "as built") {
      await page.screenshot({ path: join(screens, `H17-stress-${win.w}x${win.h}.png`) });
      if (win.w === 1920) {
        await page.evaluate(() => (document.querySelector("details.howitworks").open = true));
        await page.waitForTimeout(100);
        const open = await measure(page);
        if (Math.abs(open.chartHeight - m.chartHeight) > 1) failures.push(`${where}: the chart changes height when "How it works" opens (${m.chartHeight} to ${open.chartHeight})`);
        rows.push({ window: `${win.w}x${win.h}`, links: "How it works open", ...open, expectChartHeight: expectH, need: "", lastNeeded: null, limit: null, ok: null });
        await page.screenshot({ path: join(screens, "H17-stress-howitworks-open-1920.png") });
        await page.evaluate(() => (document.querySelector("details.howitworks").open = false));
        await page.locator("#ruleeffect").check();
        await page.waitForTimeout(150);
        const eff = await measure(page);
        if (Math.abs(eff.chartHeight - m.chartHeight) > 1) failures.push(`${where}: the chart changes height with the rule's effect (${m.chartHeight} to ${eff.chartHeight})`);
        rows.push({ window: `${win.w}x${win.h}`, links: "rule effect on", ...eff, expectChartHeight: expectH, need: "axis", lastNeeded: eff.axisLabels, limit: win.h, ok: eff.axisLabels <= win.h });
        await page.screenshot({ path: join(screens, "H17-stress-ruleeffect-1920.png") });
      }
    }
    await ctx.close();
  }
}

const cols = ["window", "links", "band", "sample", "finding", "findingLines", "places", "placesMaxChars", "buttons", "chartTop", "chartHeight", "expectChartHeight", "liqLine", "axisLabels", "nav", "need", "lastNeeded", "limit", "ok"];
console.log(cols.join("\t"));
for (const r of rows) console.log(cols.map((c) => r[c] ?? "").join("\t"));
await writeFile(join(screens, "H17-first-screen.json"), JSON.stringify(rows, null, 2));
await browser.close();
server.close();
if (failures.length) {
  console.log(`FAIL ${failures.length}`);
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
console.log("PASS first screen");
