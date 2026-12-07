// What this checks: the sample account's first screen and the "How it works" window at five widths, in a browser. Nothing leaves the machine.
//
// H34 (Auftrag H34 Teil 0a): the sample account's first screen as SPEC 8b (draft 46) asks, with the rules of section 8
// "First visit" that 8b keeps. Before H34 this check measured the layout of section 8 "First screen" (H108), which 8b
// replaces; its asks that 8b overrules are listed in REPORT-H34 with the sentence of SPEC that overrules each.
// Serves a built app/dist (measurement config, see measure-layout.mjs), nothing leaves the machine, and measures the
// opening state of the sample account, unscrolled:
//   - 8b "Goal", 390x844 (touch): the finding, the line "Stops watch one price. Breaker watches the whole account.",
//     the levels card with its last row "With Breaker", "How Breaker works" with its three steps and its last
//     sentence, and the button to the rule page stand between the top bar and the bottom navigation.
//   - 8b "Goal", 1440x900 and 1920x1080: the finding, its line, the button, the chart card down to its numbered legend,
//     and "How Breaker works" stand within the window.
//   - 8b "Goal": no sideways scrolling at any width measured here (390, 899, 900, 1440, 1920).
//   - 8 "First visit" (kept by 8b): the line directly below the finding, 20 px (18 px below 700 px), in the main text
//     colour; no introduction band, no sample note, no sentence on places, no note beside "Load your account".
//   - 8b "Account page": from 900 px the chip "Sample account, simulated" above the heading and the way to the rule
//     page at the right of the head ("Preview a rule" on the sample, section 8's wording rule); below 900 px the
//     button to the rule page and "Load your account" in the first screen; "Load your account" from 900 px at the
//     sidebar's foot (8b "Navigation").
//   - 8b "Account page", from 900 px: "Buffer now" and its value at the right of the chart card's title with the
//     visible line "collateral value ÷ maintenance margin"; the chart draws both lines (the line with the proposed
//     rule always shown, no checkbox "Show the effect of the proposed rule"); the chart's height is 0.40 of the
//     card's width. Below 900 px "Buffer now" is a dark card with the value, its sentence and a scale with the
//     trigger labelled "Proposed trigger" (on the sample) and the buffer now as a dot.
//   - 8b "Navigation": "How it works" from 900 px at the sidebar's foot, below 900 px a 44x44 button in the top bar
//     labelled "How it works"; no link "How it works" in the page's content.
//   - 8 "First visit" (the window itself stays, 8b "Navigation"): the window opens from that control, is titled
//     "How it works", opens at its start with the focus on its title (no ring on the title, H112), reaches Close with
//     Tab, fits the window without sideways scrolling (below 700 px without the line from the rule row to the
//     program, scrolling inside), shows its links of app/src/links.ts, closes with Close, Escape and a click or tap
//     outside that began outside (not by a press inside released outside, nor outside released inside, nor a click
//     inside), and gives the focus back to the control that opened it, also after main was redrawn while it was
//     open; the control's focus ring is 2 px (8 "Controls answer").
// Screenshots: <screens>/H34-start-<w>x<h>.png, H34-howitworks-<w>-top.png, H34-howitworks-<w>-end.png. A table goes
// to stdout and <screens>/H34-first-screen.json.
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
const strays = new Set();
const MOTTO = "Stops watch one price. Breaker watches the whole account.";
const FINDING = "This account can be liquidated before either stop triggers.";

// goal: which list of 8b "Goal" applies; null: only the controls, the line and the widths.
const WINDOWS = [
  { w: 390, h: 844, touch: true, goal: "phone" },
  { w: 899, h: 1000, touch: false, goal: null },
  { w: 900, h: 1000, touch: false, goal: null },
  { w: 1440, h: 900, touch: false, goal: "wide" },
  { w: 1920, h: 1080, touch: false, goal: "wide" },
];

/** The first drawn element for a selector (width and height above 0), unscrolled; null if none is drawn. */
const boxOf = (page, sel) =>
  page.evaluate((s) => {
    for (const e of document.querySelectorAll(s)) {
      const r = e.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0) || getComputedStyle(e).visibility === "hidden") continue;
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height), text: (e.innerText ?? e.textContent ?? "").replace(/\s+/g, " ").trim() };
    }
    return null;
  }, sel);

async function measure(page) {
  return page.evaluate(() => {
    const line = document.querySelector("#findingline");
    const ls = line ? getComputedStyle(line) : null;
    const card = document.querySelector(".chartcard");
    const svg = document.querySelector("#chart svg");
    return {
      gone: [".intro", ".samplenote", "#places", ".readonly", "#ruleeffect", ".howbelow", "#main [data-howitworks]", ".findactions"].filter((s) => document.querySelector(s)),
      lineText: line?.textContent.trim() ?? null,
      lineFont: ls ? ls.fontSize : null,
      lineColorIsText: ls ? ls.color === getComputedStyle(document.body).color : null,
      lineFollowsFinding: !!line && line.previousElementSibling?.id === "finding",
      chartWidth: svg ? Math.round(svg.getBoundingClientRect().width) : null,
      chartHeight: svg ? Math.round(svg.getBoundingClientRect().height) : null,
      cardWidth: card ? Math.round(card.getBoundingClientRect().width) : null,
      withLine: !!document.querySelector("#chart svg .l-with"),
      withoutLine: !!document.querySelector("#chart svg .l-without, #chart svg .l-base"),
      scrollWidth: document.documentElement.scrollWidth,
      scrollY: Math.round(scrollY),
    };
  });
}

// H32 (Auftrag H32 point 5): the owner set the execution link in app/src/links.ts to the recorded execution.
// B23 (Auftrag Stufe C 5): the owner set the demo video. B4 (Auftrag Stufe D): and the source code.
const WINDOW_LINKS = [["Watch the demo", "https://youtu.be/a7jau7mSpRQ"], ["Source code", "https://github.com/raphaelstein39-oss/breakerperps"], ["A real execution on mainnet", "https://explorer.solana.com/tx/5USM3MDtfdpJtJg2K4YJFjS8o6QFjw3YxZizVJ5ydvxCcJkkR91fsjnjrfW9rK4AbjXNFpv2bzA47RfQr68a27ye"]];
const focusIs = (page, sel) => page.evaluate((s) => document.activeElement?.matches(s) ?? false, sel);

/** 8b "Navigation": the control that opens "How it works" at this width. */
const openerFor = (w) => (w >= 900 ? "header .navfoot .howhead" : "header .howtop");

async function howWindow(page, win, where) {
  const opener = openerFor(win.w);
  const d = "#howdialog";
  const open = async () => {
    await page.focus(opener);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(80);
    return page.evaluate((s) => document.querySelector(s).open, d);
  };
  if (!(await boxOf(page, opener)) || !(await page.$(d))) return failures.push(`${where}: no visible "How it works" control (${opener}) or no window`);
  if (!(await open())) return failures.push(`${where}: "How it works" does not open the window`);
  const state = await page.evaluate(() => {
    const d = document.querySelector("#howdialog");
    const r = d.getBoundingClientRect();
    const ref = d.getAttribute("aria-labelledby");
    const title = ref ? document.getElementById(ref) : null;
    return {
      title: title?.textContent ?? null,
      // H112: the focus on the title, the window showing its start.
      focusTop: !!title && document.activeElement === title,
      scrollTop: Math.round(d.scrollTop),
      titleInView: !!title && (() => { const t = title.getBoundingClientRect(); return t.top >= Math.max(0, r.top) && t.bottom <= Math.min(innerHeight, r.bottom); })(),
      windowLinks: [...d.querySelectorAll(".hw-links a")].map((a) => [a.textContent, a.getAttribute("href")]),
      top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height),
      scrolls: d.scrollHeight > d.clientHeight + 1,
      sideways: d.scrollWidth - d.clientWidth,
      downShown: getComputedStyle(d.querySelector(".hw-down")).display !== "none",
      ring: title ? getComputedStyle(title).outlineStyle : null,
    };
  });
  rows.push({ window: where, what: "How it works window", ...state });
  if (state.title !== "How it works") failures.push(`${where}: the window is titled ${JSON.stringify(state.title)}`);
  if (!state.focusTop) failures.push(`${where}: when the window opens the focus is not on its title`);
  if (state.scrollTop !== 0 || !state.titleInView) failures.push(`${where}: the window does not show its start when it opens (scrollTop ${state.scrollTop}, title in view ${state.titleInView})`);
  if (JSON.stringify(state.windowLinks) !== JSON.stringify(WINDOW_LINKS)) failures.push(`${where}: the window's links are ${JSON.stringify(state.windowLinks)}`);
  if (state.ring !== "none") failures.push(`${where}: the focused title shows a ring (${state.ring})`);
  if (win.w === 1440 || win.w === 390) await page.screenshot({ path: join(screens, `H34-howitworks-${win.w}-top.png`) });
  // H112: Close is reached with Tab from there.
  let tabs = 0;
  while (tabs < 12 && !(await focusIs(page, "#howclose"))) { await page.keyboard.press("Tab"); tabs++; }
  const closeSeen = await page.evaluate(() => { const c = document.querySelector("#howclose").getBoundingClientRect(); const r = document.querySelector("#howdialog").getBoundingClientRect(); return c.top >= r.top && c.bottom <= r.bottom; });
  rows.push({ window: where, what: "Tab to Close", tabs, closeSeen });
  if (!(await focusIs(page, "#howclose"))) failures.push(`${where}: Close is not reached with Tab from the top of the window`);
  else if (!closeSeen) failures.push(`${where}: Close has the focus but is not in view`);
  if (state.top < 0 || state.bottom > win.h) failures.push(`${where}: the window (${state.top}-${state.bottom}) does not fit the screen`);
  if (state.sideways > 0) failures.push(`${where}: the window scrolls sideways (${state.sideways}px)`);
  if (win.w < 700 && state.downShown) failures.push(`${where}: below 700 px the line from the rule row to the program is shown`);
  if (win.w < 700 && !state.scrolls) failures.push(`${where}: below 700 px the window is expected to scroll inside`);
  if (win.w === 1440 || win.w === 390) {
    await page.evaluate((s) => { const e = document.querySelector(s); e.scrollTop = e.scrollHeight; }, d);
    await page.waitForTimeout(80);
    await page.screenshot({ path: join(screens, `H34-howitworks-${win.w}-end.png`) });
  }
  // H112: opened again after it was scrolled to its end, it shows its start again.
  await page.evaluate((s) => { const e = document.querySelector(s); e.scrollTop = e.scrollHeight; }, d);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(80);
  await open();
  const again = await page.evaluate(() => { const d = document.querySelector("#howdialog"); return { scrollTop: Math.round(d.scrollTop), focusTop: document.activeElement?.id === d.getAttribute("aria-labelledby") }; });
  if (again.scrollTop !== 0 || !again.focusTop) failures.push(`${where}: opened again after scrolling, the window shows scrollTop ${again.scrollTop}, focus on the title ${again.focusTop}`);
  // H111: pressing inside (selecting text) and releasing outside does not close it.
  {
    const lead = await page.evaluate(() => { const b = document.querySelector("#howdialog .hw-lead").getBoundingClientRect(); return { x: b.left + 20, y: b.top + 8 }; });
    await page.mouse.move(lead.x, lead.y);
    await page.mouse.down();
    await page.mouse.move(win.w - 4, Math.round(win.h / 2), { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(80);
    const stillOpen = await page.evaluate((s) => document.querySelector(s).open, d);
    rows.push({ window: where, what: "press inside, release outside", stillOpen });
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
  // A click outside (at the right edge: from 900 px the sidebar is at the left, outside the window as well).
  await open();
  await page.mouse.click(win.w - 4, Math.round(win.h / 2));
  await page.waitForTimeout(80);
  if (await page.evaluate((s) => document.querySelector(s).open, d)) failures.push(`${where}: a click outside does not close the window`);
  else if (!(await focusIs(page, opener))) failures.push(`${where}: after a click outside the focus is not back on "How it works"`);
  // H111: pressing outside and releasing inside does not close it either.
  await open();
  {
    const lead = await page.evaluate(() => { const b = document.querySelector("#howdialog .hw-lead").getBoundingClientRect(); return { x: b.left + 20, y: b.top + 8 }; });
    await page.mouse.move(win.w - 4, Math.round(win.h / 2));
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
  // main redrawn while the window is open (the page redraws on a stale snapshot or a change of state): the focus still
  // goes back to the control that opened it. Put in here: main's markup set again.
  await page.evaluate(() => { const m = document.querySelector("#main"); m.innerHTML = m.innerHTML; });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(80);
  if (!(await focusIs(page, opener))) failures.push(`${where}: after a redraw of main the focus is not back on "How it works"`);
  // The control's focus ring: 2 px (8 "Controls answer").
  const ring = await page.evaluate((s) => {
    const c = getComputedStyle(document.querySelector(s));
    return { w: c.outlineWidth, style: c.outlineStyle, color: c.outlineColor };
  }, opener);
  rows.push({ window: where, what: "opener focus ring", ...ring });
  if (ring.w !== "2px" || ring.style === "none") failures.push(`${where}: focus ring of "How it works" ${ring.style} ${ring.w}`);
}

for (const win of WINDOWS) {
  const ctx = await browser.newContext({ viewport: { width: win.w, height: win.h }, deviceScaleFactor: 1, ...(win.touch ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    strays.add(u);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(base + "/");
  await page.waitForSelector("#chart svg");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  const where = `${win.w}x${win.h}`;
  const wide = win.w >= 900;
  const phone = win.w < 700;
  const m = await measure(page);
  rows.push({ window: where, what: "as built", ...m });
  if (m.scrollY !== 0) failures.push(`${where}: the page opens scrolled (${m.scrollY})`);
  if (m.gone.length) failures.push(`${where}: still on the page: ${m.gone.join(", ")}`);
  if (m.lineText !== MOTTO) failures.push(`${where}: the line below the finding reads ${JSON.stringify(m.lineText)}`);
  if (!m.lineFollowsFinding) failures.push(`${where}: the line does not follow the finding directly`);
  if (m.lineFont !== (phone ? "18px" : "20px")) failures.push(`${where}: the line is ${m.lineFont}, wanted ${phone ? 18 : 20}px`);
  if (m.lineColorIsText !== true) failures.push(`${where}: the line is not in the main text colour`);
  if (m.scrollWidth > win.w) failures.push(`${where}: scrolls sideways (${m.scrollWidth}px)`);

  // 8b "Goal".
  const top = (await boxOf(page, "header.global"))?.bottom ?? 0;
  const tabs = (await boxOf(page, "nav.tabs"))?.top ?? win.h;
  const within = async (name, sel, text, lo, hi) => {
    const b = await boxOf(page, sel);
    if (!b) return failures.push(`${where}: ${name} (${sel}) is not drawn`);
    if (text && !b.text.includes(text)) return failures.push(`${where}: ${name} does not say "${text}" (${b.text.slice(0, 80)})`);
    rows.push({ window: where, what: name, top: b.top, bottom: b.bottom, lo, hi });
    if (b.top < lo || b.bottom > hi) failures.push(`${where}: ${name} stands at ${b.top}-${b.bottom} px, outside ${lo}-${hi}`);
  };
  if (win.goal === "phone") {
    for (const [name, sel, text] of [
      ["the finding", "#finding", FINDING],
      ["its line", "#findingline", MOTTO],
      ["the levels card", ".levels", "As SOL and NVDA fall"],
      ['its last row "With Breaker"', ".levels .withbreaker", "With Breaker"],
      ['"How Breaker works"', ".howworks", "How Breaker works"],
      ["its last sentence", ".howworks .cannot", "It cannot withdraw or open positions."],
      ["the button to the rule page", ".phoneacts .torule", "Preview a rule"],
    ])
      await within(name, sel, text, top, tabs);
    const steps = await page.evaluate(() => [...document.querySelectorAll(".howworks ol > li")].filter((li) => li.getBoundingClientRect().height > 0).length);
    if (steps !== 3) failures.push(`${where}: "How Breaker works" shows ${steps} steps, not 3`);
    // The last row of the levels card is "With Breaker".
    const lastRow = await page.evaluate(() => document.querySelector(".levels")?.lastElementChild?.classList.contains("withbreaker") ?? false);
    if (!lastRow) failures.push(`${where}: the levels card does not end with "With Breaker"`);
  }
  if (win.goal === "wide") {
    for (const [name, sel, text] of [
      ["the finding", "#finding", FINDING],
      ["its line", "#findingline", MOTTO],
      ["the button to the rule page", ".accthead .headrule", "Preview a rule"],
      ["the chart card", ".chartcard", ""],
      ["its numbered legend", ".chartcard #events", "Liquidation level"],
      ['"How Breaker works"', ".howworks", "How Breaker works"],
      ["its last sentence", ".howworks .cannot", "It cannot withdraw or open positions."],
    ])
      await within(name, sel, text, 0, win.h);
  }
  // 8b "Account page": the head, the ways, "Buffer now", the chart.
  if (wide) {
    const chip = await boxOf(page, ".accthead .samplechip");
    const finding = await boxOf(page, "#finding");
    if (!chip || chip.text !== "Sample account, simulated") failures.push(`${where}: no chip "Sample account, simulated" above the heading (${chip?.text ?? "none"})`);
    else if (finding && chip.bottom > finding.top) failures.push(`${where}: the chip (${chip.top}-${chip.bottom}) is not above the heading (${finding.top})`);
    const rule = await boxOf(page, ".accthead .headrule");
    if (!rule || rule.text !== "Preview a rule") failures.push(`${where}: no "Preview a rule" at the head (${rule?.text ?? "none"})`);
    else if (finding && rule.left < finding.right - 2) failures.push(`${where}: the way to the rule page (${rule.left}) is not at the right of the head (finding ends at ${finding.right})`);
    const load = await boxOf(page, "header .navfoot #navopenaccount");
    if (!load || load.text !== "Load your account") failures.push(`${where}: no "Load your account" at the sidebar's foot`);
    const now = await boxOf(page, ".chartcard .chartnow");
    if (!now || !/^Buffer now 3\.11× collateral value ÷ maintenance margin$/.test(now.text)) failures.push(`${where}: the chart card's head says ${JSON.stringify(now?.text ?? null)} for "Buffer now"`);
    if (!m.withLine || !m.withoutLine) failures.push(`${where}: the chart draws the line without a rule ${m.withoutLine} and the line with the proposed rule ${m.withLine}`);
    const expectH = m.cardWidth === null ? null : Math.round(0.4 * m.cardWidth);
    rows.push({ window: where, what: "chart height", chartHeight: m.chartHeight, cardWidth: m.cardWidth, expectH });
    if (expectH === null || Math.abs(m.chartHeight - expectH) > 2) failures.push(`${where}: the chart is ${m.chartHeight}px high, 0.40 of the card's ${m.cardWidth}px is ${expectH}px`);
  } else {
    const acts = await page.evaluate(() => [...document.querySelectorAll(".phoneacts button")].filter((b) => b.getBoundingClientRect().height > 0).map((b) => b.textContent.trim()));
    if (JSON.stringify(acts) !== JSON.stringify(["Preview a rule", "Load your account"])) failures.push(`${where}: the buttons below the head are ${JSON.stringify(acts)}`);
    const nowCard = await boxOf(page, ".buffernow");
    if (!nowCard) failures.push(`${where}: no card "Buffer now"`);
    else {
      if (!nowCard.text.startsWith("Buffer now 3.11×")) failures.push(`${where}: "Buffer now" reads ${JSON.stringify(nowCard.text.slice(0, 40))}`);
      if (!nowCard.text.includes("The collateral value is 3.11 times the maintenance margin. At 1.00× the account can be liquidated.")) failures.push(`${where}: "Buffer now" lost its sentence: ${JSON.stringify(nowCard.text)}`);
      if (!/Proposed trigger 2\.20×/.test(nowCard.text)) failures.push(`${where}: the scale does not label the trigger "Proposed trigger 2.20×"`);
      const dot = await boxOf(page, ".buffernow .scaledot");
      if (!dot) failures.push(`${where}: the scale shows no dot for the buffer now`);
    }
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector(".buffernow")).backgroundColor);
    rows.push({ window: where, what: "Buffer now card", background: bg });
  }
  // 8b "Navigation": "How it works" at the sidebar's foot from 900 px, else a 44x44 button in the top bar.
  {
    const ctl = await boxOf(page, openerFor(win.w));
    const other = await boxOf(page, openerFor(win.w >= 900 ? 0 : 900));
    const name = await page.evaluate((s) => { const e = document.querySelector(s); return e ? (e.getAttribute("aria-label") ?? e.textContent.trim()) : null; }, openerFor(win.w));
    rows.push({ window: where, what: "How it works control", ...ctl, name, otherShown: !!other });
    if (!ctl) failures.push(`${where}: no "How it works" control drawn`);
    else {
      if (name !== "How it works") failures.push(`${where}: the control is named ${JSON.stringify(name)}`);
      if (!wide && (ctl.width < 44 || ctl.height < 44)) failures.push(`${where}: the top bar's button is ${ctl.width}x${ctl.height}, wanted 44x44`);
    }
    if (other) failures.push(`${where}: the ${win.w >= 900 ? "top bar's" : "sidebar's"} "How it works" is drawn as well`);
  }
  await page.screenshot({ path: join(screens, `H34-start-${win.w}x${win.h}.png`) });
  await howWindow(page, win, where);
  if (errors.length) failures.push(`${where}: page errors ${errors.join(" | ")}`);
  await ctx.close();
}

// H111 on a phone: a tap outside the window closes it, a tap inside does not.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await ctx.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    strays.add(u);
    return route.abort();
  });
  const page = await ctx.newPage();
  await page.goto(base + "/");
  await page.waitForSelector("#chart svg");
  const isOpen = () => page.evaluate(() => document.querySelector("#howdialog").open);
  const tapOn = async (sel) => { const b = await page.locator(sel).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(120); };
  await tapOn("header .howtop");
  if (!(await isOpen())) failures.push("390x844 touch: a tap on How it works does not open the window");
  else {
    await tapOn("#howdialog .hw-lead");
    const afterInside = await isOpen();
    await page.touchscreen.tap(4, 422);
    await page.waitForTimeout(120);
    const afterOutside = await isOpen();
    rows.push({ window: "390x844 touch", what: "tap inside, then outside", afterInside, afterOutside });
    if (!afterInside) failures.push("390x844 touch: a tap inside the window closes it");
    if (afterOutside) failures.push("390x844 touch: a tap outside the window does not close it");
  }
  await ctx.close();
}

if (strays.size) failures.push(`requests outside the served build: ${[...strays].join(", ")}`);
for (const r of rows) console.log(JSON.stringify(r));
await writeFile(join(screens, "H34-first-screen.json"), JSON.stringify(rows, null, 2));
await browser.close();
server.close();
if (failures.length) {
  console.log(`FAIL ${failures.length}`);
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
console.log("PASS first screen");
