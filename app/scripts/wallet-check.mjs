// What this checks: connecting a wallet in a browser with a test wallet, the lines shown without a wallet (Open in Phantom, Open in Solflare), focus and late answers. Local build; a request leaving the machine fails the run unless outside.mjs lists it.
//
// Auftrag H20, points 1-4 (SPEC 8 "Controls answer", line 143, draft 34): the wallet connection on the activity
// page in a browser, with a test wallet. Serves a built app/dist and checks, at 390x844 and 1440x900:
//   H104 a newer attempt makes an older one's answer and failure change nothing on the page;
//   H105 a wallet that declines with undefined or a string is said as such, with no unhandled error;
//   H106 the line stands directly below "Connect wallet", within the window and above the bottom navigation,
//        not in the error colour; after "Try again" the page says it waits for the wallet;
//   H107 keyboard focus on "Try again" survives a redraw of the page; its focus ring is 2 px.
// Auftrag H24, H131 (SPEC 8 "Controls answer", draft 38): no wallet in the browser. At 390x844 with a touch screen
//   (pointer: coarse) the line says "No Solana wallet was found in this browser. On a phone, open Breaker in your
//   wallet app's browser." with a plain link "Open in Phantom" to https://phantom.app/ul/browse/<url>?ref=<origin>,
//   and the page does not go there by itself; at 1440x900 with a mouse the sentence stays as it was, without link.
//
// What is put in to reach the state (none of it checks program behaviour, none makes such a check pass):
//   - the test wallet app/scripts/fixtures/fakewallet.js (Wallet Standard, holds no key, refuses every
//     signAndSend; copied from Documents/Breaker/wallet-test-2026-12-05, owner's browser test of 5 December);
//   - stubbed answers: Phoenix API trader/state (an account with no position) and markets ([]); RPC
//     getAccountInfo (one armed rule at the account's rule address, null for any other address),
//     getSignaturesForAddress ([]); every other RPC method answers an error; every other outside request
//     is aborted; the known Phoenix snapshot request is listed, any other fails the run (H113, outside.mjs).
//   - the page's clock is Playwright's fake clock, so the eight seconds pass without waiting.
//
// Usage: node app/scripts/wallet-check.mjs <dist dir> <screens dir>
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

import { LISTED_OUTSIDE, outsideVerdict } from "./outside.mjs";
const [dist, screens] = process.argv.slice(2);
if (!dist || !screens) {
  console.error("usage: node wallet-check.mjs <dist dir> <screens dir>");
  process.exit(2);
}
const here = dirname(fileURLToPath(import.meta.url));
const pw = await import(process.env.PLAYWRIGHT_CORE ?? join(homedir(), "breaker-tools/node_modules/playwright-core/index.mjs"));
const kit = await import(pathToFileURL(process.env.SOLANA_KIT ?? join(homedir(), "breaker/app/node_modules/@solana/kit/dist/index.node.mjs")).href);
const FAKE = await readFile(join(here, "fixtures/fakewallet.js"), "utf8");
await mkdir(screens, { recursive: true });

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
const base = `http://127.0.0.1:${server.address().port}/`;

// Addresses with no key behind them, as in the owner's test (sha256 of a seed).
const { createHash } = await import("node:crypto");
const enc = kit.getBase58Decoder();
const addr = (seed) => enc.decode(createHash("sha256").update(seed).digest());
const AUTH = addr("h18c-authority");
const OTHER = addr("h18c-other-wallet");
const PHOENIX = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
const BREAKER = "FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro";
const addrBytes = (a) => kit.getAddressEncoder().encode(a);
const [TRADER] = await kit.getProgramDerivedAddress({ programAddress: PHOENIX, seeds: ["trader", addrBytes(AUTH), new Uint8Array([0, 0])] });
const [RULE] = await kit.getProgramDerivedAddress({ programAddress: BREAKER, seeds: ["rule", addrBytes(TRADER)] });

function ruleBytes(expiresAt) {
  const d = new Uint8Array(152);
  d.set([98, 236, 213, 107, 125, 39, 14, 211], 0);
  d.set(addrBytes(TRADER), 8);
  d.set(addrBytes(AUTH), 40);
  d.set(addrBytes(AUTH), 72);
  const v = new DataView(d.buffer);
  v.setBigUint64(104, 7n, true); // nonce
  v.setUint32(112, 0, true); // asset 0
  d[116] = 0; // long
  d[117] = 1; // armed
  v.setUint32(120, 11000, true);
  v.setUint16(124, 100, true);
  v.setBigUint64(128, 1000n, true);
  v.setBigUint64(136, 900n, true);
  v.setBigInt64(144, BigInt(expiresAt), true);
  return Buffer.from(d).toString("base64");
}

const failures = [];
// H113: requests that left for anywhere but the known snapshot URL, over the whole run.
const strays = new Set();
const passes = [];
const fail = (where, what) => failures.push(`${where}: ${what}`);
const pass = (where, what) => passes.push(`${where}: ${what}`);

// wallets null: no test wallet at all (H131); touch: a phone's context, whose main pointer is coarse.
async function setup(browser, w, h, wallets = ["Testwallet"], touch = false) {
  const outside = [];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  if (wallets) await ctx.addInitScript(`window.__twNames=${JSON.stringify(wallets)};window.__twSkipInitial=false;` + FAKE);
  await ctx.route("**/*", async (route) => {
    const req = route.request();
    const u = req.url();
    if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, GET" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (u.startsWith("https://perp-api.phoenix.trade/v1/trader/state/")) {
      const a = u.split("/").pop();
      const body = { slot: 1, authority: a, traderPdaIndex: 0, snapshot: { subaccounts: [{ subaccountIndex: 0, positions: [], margin: { positions: {} } }] } };
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
    }
    if (u.startsWith("https://perp-api.phoenix.trade/v1/view/exchange/markets")) return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: "[]" });
    if (u.startsWith("http://127.0.0.1:9")) {
      const msg = JSON.parse(req.postData() || "{}");
      const p = msg.params || [];
      let result, error;
      if (msg.method === "getAccountInfo")
        result = { context: { slot: 1 }, value: p[0] === RULE ? { data: [ruleBytes(Math.floor(Date.now() / 1000) + 3 * 86400), "base64"], owner: BREAKER, executable: false, lamports: 1, rentEpoch: 0 } : null };
      else if (msg.method === "getSignaturesForAddress") result = [];
      else error = { code: -32601, message: `stubbed: ${msg.method} not served` };
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...(error ? { error } : { result }) }) });
    }
    // Aborted: nothing leaves the machine. H113: only the known snapshot request is listed; any other fails.
    outside.push(u);
    if (outsideVerdict(u) === "fail") strays.add(u);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install();
  await page.goto(`${base}?account=${AUTH}#activity`);
  await page.waitForSelector("#connect", { timeout: 15000 });
  return { ctx, page, outside, errors };
}
const ff = async (page, ms) => {
  await page.clock.fastForward(ms);
  await page.waitForTimeout(80);
};
// On builds before H106 the line was written into #error; read it there too, so such a build fails the checks.
const LINE = "#main .waitline:not([hidden])";
const lineText = (page) => page.evaluate((sel) => (document.querySelector(sel) ?? document.querySelector("#main #error"))?.innerText || null, LINE);
const TRY = "#main .tryagain, #main #tryagain";
const env = (page) => page.evaluate(() => document.getElementById("envlabel")?.textContent);
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const SLOW = "has not answered yet. Unlock it or answer in its window, or try again.";

async function geometry(page) {
  return page.evaluate(() => {
    const btn = document.getElementById("connect")?.getBoundingClientRect();
    const el = document.querySelector("#main .waitline:not([hidden])") ?? document.querySelector("#main #error");
    const line = el?.getBoundingClientRect();
    const nav = [...document.querySelectorAll("nav")].map((n) => n.getBoundingClientRect()).find((r) => r.top > innerHeight / 2 && r.height > 0);
    const err = getComputedStyle(document.documentElement).getPropertyValue("--critical").trim();
    const toRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
    return {
      btn: btn && { top: Math.round(btn.top), bottom: Math.round(btn.bottom), left: Math.round(btn.left) },
      line: line && { top: Math.round(line.top), bottom: Math.round(line.bottom), left: Math.round(line.left) },
      navTop: nav ? Math.round(nav.top) : null,
      innerHeight,
      color: el ? getComputedStyle(el).color : null,
      errorColor: toRgb(err),
      hscroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

const browser = await pw.chromium.launch();
const out = {};
try {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const where = `${w}x${h}`;
    // H114: the empty slot takes no space.
    {
      const { ctx, page } = await setup(browser, w, h);
      const slot = await page.evaluate(() => { const e = document.querySelector("#connectwait"); return e ? { hidden: e.hidden, height: e.getBoundingClientRect().height, display: getComputedStyle(e).display } : null; });
      out[`${where} empty slot`] = slot;
      if (!slot) fail(where, "no slot below Connect wallet");
      else if (slot.height !== 0 || slot.display !== "none") fail(where, `the empty slot is ${slot.height} px high (display ${slot.display})`);
      else pass(where, "the empty slot takes no space");
      await ctx.close();
    }
    // H106 (Auftrag H20, on review): a shown line is brought into view when it is painted; a redraw of the page
    // repaints it. The page must not jump back to the line when the reader has scrolled away and the page redraws.
    {
      const { ctx, page } = await setup(browser, w, h);
      await page.click("#connect");
      await ff(page, 8200);
      await page.evaluate(() => document.activeElement?.blur?.());
      const before = await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); return Math.round(scrollY); });
      await ff(page, 125000);
      const after = await page.evaluate(() => ({ y: Math.round(scrollY), stale: !!document.querySelector(".snapshot.warn"), line: !!document.querySelector("#main .waitline:not([hidden])") }));
      out[`${where} scroll across a redraw`] = { before, ...after };
      if (before <= 0) pass(where, "page not scrollable, nothing to move");
      else if (!after.stale || !after.line) fail(where, `no redraw with the line standing (stale ${after.stale}, line ${after.line})`);
      else if (Math.abs(after.y - before) > 2) fail(where, `a redraw moved the page from y ${before} to ${after.y}`);
      else pass(where, `a redraw leaves the page where it was (y ${before})`);
      await ctx.close();
    }
    // H106, H107: the line, its place, its colour, the wait after Try again, focus across a redraw.
    {
      const { ctx, page, outside, errors } = await setup(browser, w, h);
      await page.click("#connect");
      await ff(page, 7500);
      if (await lineText(page)) fail(where, "a line shows before eight seconds");
      await ff(page, 700);
      const t = await lineText(page);
      if (!t?.includes(`Testwallet ${SLOW}`)) fail(where, `no wait line after eight seconds (${t})`);
      const g = await geometry(page);
      out[`${where} geometry`] = g;
      if (!g.btn || !g.line) fail(where, "no button or no line");
      else {
        const gap = g.line.top - g.btn.bottom;
        if (gap < 0 || gap > 24) fail(where, `the line stands ${gap} px below "Connect wallet" (wanted 0 to 24)`);
        else pass(where, `line ${gap} px below the button`);
        if (Math.abs(g.line.left - g.btn.left) > 4) fail(where, `the line starts at x ${g.line.left}, the button at x ${g.btn.left}`);
        else pass(where, "line starts under the button");
        const limit = g.navTop ?? g.innerHeight;
        if (g.line.top < 0 || g.line.bottom > limit) fail(where, `the line (${g.line.top}-${g.line.bottom}) is not within the window above ${limit}`);
        else pass(where, `line within the window (${g.line.top}-${g.line.bottom}, limit ${limit})`);
      }
      if (g.color === g.errorColor) fail(where, `the line uses the error colour ${g.color}`);
      // H114 (Auftrag H21): when "Try again" wraps below the sentence it starts flush with the line, no indent;
      // when it stays on the sentence's last line it keeps a gap to the text.
      const ta = await page.evaluate((sel) => {
        const line = document.querySelector(sel);
        const b = line?.querySelector(".tryagain");
        if (!line || !b) return null;
        const lr = line.getBoundingClientRect(), br = b.getBoundingClientRect();
        const range = document.createRange();
        range.setStart(line.firstChild, 0);
        range.setEnd(line.firstChild, line.firstChild.textContent.length);
        const rects = [...range.getClientRects()];
        const last = rects[rects.length - 1];
        return { lineLeft: Math.round(lr.left), btnLeft: Math.round(br.left), btnTop: Math.round(br.top), textLastRight: Math.round(last.right), textLastTop: Math.round(last.top), textLastBottom: Math.round(last.bottom) };
      }, LINE);
      out[`${where} try again`] = ta;
      if (!ta) fail(where, "no Try again in the line");
      else if (ta.btnTop >= ta.textLastBottom - 2) {
        if (Math.abs(ta.btnLeft - ta.lineLeft) > 1) fail(where, `Try again wraps but starts ${ta.btnLeft - ta.lineLeft} px in from the line`);
        else pass(where, "Try again wraps flush with the line");
      } else if (ta.btnLeft - ta.textLastRight < 4) fail(where, `Try again stands ${ta.btnLeft - ta.textLastRight} px after the text`);
      else pass(where, `Try again beside the text, ${ta.btnLeft - ta.textLastRight} px after it`);
      if (g.hscroll > 0) fail(where, `horizontal scroll ${g.hscroll} px`);
      // H107: keyboard focus on Try again, then a redraw (the snapshot becomes stale after 120 s).
      await page.focus("#connect");
      for (let k = 0; k < 10 && !(await page.evaluate((s) => document.activeElement?.matches(s), TRY)); k++) await page.keyboard.press("Tab");
      const ring = await page.evaluate((s) => {
        const e = document.activeElement;
        const c = getComputedStyle(e);
        return { tryagain: e.matches(s), visible: e.matches(":focus-visible"), width: c.outlineWidth, style: c.outlineStyle };
      }, TRY);
      out[`${where} ring`] = ring;
      if (!ring.tryagain) fail(where, "Try again cannot be reached with Tab from Connect wallet");
      if (ring.width !== "2px" || ring.style === "none") fail(where, `focus ring on Try again ${ring.style} ${ring.width}`);
      await page.screenshot({ path: join(screens, `H20-waitline-activity-${w}x${h}.png`) });
      await page.evaluate((s) => { const b = document.querySelector(s); if (b) b.__old = true; }, TRY);
      await ff(page, 125000);
      const after = await page.evaluate((s) => ({
        redrawn: !!document.querySelector(s) && !document.querySelector(s).__old,
        focus: document.activeElement?.matches(s) ?? false,
        stale: !!document.querySelector(".snapshot.warn"),
      }), TRY);
      out[`${where} redraw`] = after;
      if (!after.redrawn) fail(where, "no Try again after the redraw, or no redraw in 125 s");
      else if (!after.focus) fail(where, "focus on Try again is lost after the redraw");
      else pass(where, "focus on Try again kept across a redraw");
      // H106: after Try again the page says it waits.
      if (await page.$(TRY)) await page.click(TRY);
      const waiting = await lineText(page);
      if (waiting !== "Waiting for Testwallet…") fail(where, `after Try again the line says ${JSON.stringify(waiting)}`);
      else pass(where, "Waiting for Testwallet… after Try again");
      await ff(page, 8200);
      if (!(await lineText(page))?.includes(SLOW)) fail(where, "no wait line eight seconds after Try again");
      const calls = await page.evaluate(() => window.__tw.calls.length);
      if (calls !== 2) fail(where, `${calls} connect calls after one Try again (wanted 2; the first is never cancelled)`);
      out[`${where} aborted`] = [...new Set(outside)];
      if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }
  }
  // H104 and H105 at 1440x900 (the logic does not depend on the width).
  const where = "1440x900";
  {
    // Answer: two wallets, two attempts; the first wallet answers late and must not replace the second.
    const { ctx, page, errors } = await setup(browser, 1440, 900, ["Testwallet", "Otherwallet"]);
    await page.click("#connect");
    await page.click('[data-wallet="0"]');
    await page.click("#connect");
    await page.click('[data-wallet="1"]');
    await page.evaluate((a) => window.__tw.resolve(1, a), AUTH);
    await page.waitForTimeout(150);
    const second = await env(page);
    await page.evaluate((a) => window.__tw.resolve(0, a), OTHER);
    await page.waitForTimeout(150);
    const after = await env(page);
    out["H104 answer"] = { second, after };
    if (after !== `Wallet ${short(AUTH)}`) fail(where, `H104: the older attempt's late answer replaced the wallet (${second} -> ${after})`);
    else pass(where, "H104: the older attempt's late answer changes nothing");
    if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }
  {
    // Failure: the older attempt fails while the newer one shows its line.
    const { ctx, page } = await setup(browser, 1440, 900);
    await page.click("#connect");
    await page.click("#connect");
    await ff(page, 8200);
    const before = await lineText(page);
    await page.evaluate(() => window.__tw.reject(0, "Closed by the first popup"));
    await page.waitForTimeout(150);
    const after = await lineText(page);
    out["H104 failure"] = { before, after };
    if (!before?.includes(SLOW) || after !== before) fail(where, `H104: the older attempt's failure changed the line (${before} -> ${after})`);
    else pass(where, "H104: the older attempt's failure changes nothing");
    await ctx.close();
  }
  for (const raw of [undefined, "declined"]) {
    const { ctx, page, errors } = await setup(browser, 1440, 900);
    await page.click("#connect");
    await page.evaluate((r) => window.__tw.reject(0, { raw: r === null ? undefined : r }), raw ?? null);
    await page.waitForTimeout(150);
    const t = await lineText(page);
    const unhandled = await page.evaluate(() => window.__tw.unhandled);
    out[`H105 ${raw}`] = { line: t, unhandled };
    if (t !== "Testwallet did not connect. Nothing was signed.") fail(where, `H105 (${raw}): the page says ${JSON.stringify(t)}`);
    else pass(where, `H105 (${raw}): "Testwallet did not connect. Nothing was signed."`);
    if (unhandled.length || errors.length) fail(where, `H105 (${raw}): unhandled ${JSON.stringify(unhandled)} ${errors.join(" | ")}`);
    await ctx.close();
  }
  // H131: no wallet in the browser.
  {
    const where = "390x844 touch, no wallet";
    const { ctx, page, outside, errors } = await setup(browser, 390, 844, null, true);
    const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
    if (!coarse) fail(where, "the context's main pointer is not coarse; the check would prove nothing");
    const url = page.url();
    await page.click("#connect");
    await page.waitForTimeout(150);
    const got = await page.evaluate((sel) => {
      const l = document.querySelector(sel);
      const a = l?.querySelector("a");
      const b = document.querySelector("#connect");
      return {
        text: l?.innerText ?? null, cls: l?.className ?? null, color: l ? getComputedStyle(l).color : null,
        link: a ? { text: a.textContent, href: a.getAttribute("href"), target: a.getAttribute("target"), onclick: a.getAttribute("onclick"), h: Math.round(a.getBoundingClientRect().height), below: Math.round(a.getBoundingClientRect().top - (l.firstChild ? (() => { const r = document.createRange(); r.selectNodeContents(l); r.setEndBefore(a); return r.getBoundingClientRect().bottom; })() : 0)), left: Math.round(a.getBoundingClientRect().left - l.getBoundingClientRect().left) } : null,
        lineBelowButton: b && l ? Math.round(l.getBoundingClientRect().top - b.getBoundingClientRect().bottom) : null,
      };
    }, LINE);
    await page.waitForTimeout(1000);
    const after = page.url();
    const want = `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}`;
    out["H131 touch"] = { url, got, after, want };

    // H165 (SPEC 8c "Open in a wallet app"): "Open in Solflare" beside "Open in Phantom", the same url and ref.
    {
      const s = await page.evaluate((sel) => {
        const a = document.querySelector(`${sel} a.opensolflare`);
        const p = document.querySelector(`${sel} a.openphantom`);
        if (!a) return null;
        const r = a.getBoundingClientRect();
        const q = p ? p.getBoundingClientRect() : null;
        return { text: a.textContent, href: a.getAttribute("href"), target: a.getAttribute("target"), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right), besidePhantom: q ? Math.abs(q.top - r.top) < 2 || r.top >= q.bottom : null, vw: innerWidth };
      }, LINE);
      const wantS = `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}`;
      out["H165 touch"] = { s, wantS };
      if (!s || s.text !== "Open in Solflare") fail(where, `H165: no link "Open in Solflare" (${JSON.stringify(s)})`);
      else {
        if (s.href !== wantS) fail(where, `H165: the Solflare link goes to ${s.href}, expected ${wantS}`);
        else pass(where, `H165: the Solflare link goes to ${s.href}`);
        if (s.target) fail(where, `H165: the Solflare link opens a window (${s.target})`);
        if (s.h < 44) fail(where, `H165: the Solflare link is ${s.h} px high`);
        else pass(where, `H165: the Solflare link is ${s.h} px high`);
        if (s.left < 0 || s.right > s.vw) fail(where, `H165: the Solflare link stands outside the window (${s.left}-${s.right})`);
        if (!s.besidePhantom) fail(where, "H165: the Solflare link does not follow the Phantom link");
      }
    }
    const SENT = "No Solana wallet was found in this browser. On a phone, open Breaker in your wallet app's browser.";
    if (!got.text?.startsWith(SENT)) fail(where, `the line says ${JSON.stringify(got.text)}`);
    else pass(where, `the line says "${SENT}"`);
    if (!got.link || got.link.text !== "Open in Phantom") fail(where, `no link "Open in Phantom" (${JSON.stringify(got.link)})`);
    else {
      pass(where, 'a link "Open in Phantom"');
      if (got.link.href !== want) fail(where, `the link goes to ${got.link.href}, expected ${want}`);
      else pass(where, `the link goes to ${got.link.href}`);
      if (got.link.target || got.link.onclick) fail(where, `the link opens a window or runs a script (${got.link.target} ${got.link.onclick})`);
      else pass(where, "a plain link, no target, no script");
      if (got.link.h < 44) fail(where, `the link is ${got.link.h} px high, a button is at least 44`);
      else pass(where, `the link is ${got.link.h} px high, like a button`);
      if (got.link.below < 0 || Math.abs(got.link.left) > 1) fail(where, `the link is not below the sentence, flush (${got.link.below} px below, ${got.link.left} px in)`);
      else pass(where, `the link stands below the sentence, flush (${got.link.below} px, ${got.link.left} px)`);
    }
    if (/error/.test(got.cls ?? "")) fail(where, `the line is styled as an error (${got.cls})`);
    else pass(where, `the line is a hint (${got.cls})`);
    if (after !== url) fail(where, `the page went to ${after} by itself`);
    else pass(where, "the page stays where it is until the link is tapped");
    if (outside.some((u) => u.includes("phantom.app"))) fail(where, "the page asked phantom.app by itself");
    await page.screenshot({ path: join(screens, "H24-nowallet-390x844.png") });
    if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }
  {
    const where = "1440x900 mouse, no wallet";
    const { ctx, page, errors } = await setup(browser, 1440, 900, null, false);
    const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
    if (coarse) fail(where, "the context's main pointer is coarse; the check would prove nothing");
    await page.click("#connect");
    await page.waitForTimeout(150);
    const got = await page.evaluate((sel) => ({ text: document.querySelector(sel)?.innerText ?? null, links: document.querySelector(sel)?.querySelectorAll("a").length ?? 0, phantom: document.body.innerHTML.includes("phantom.app") }), LINE);
    out["H131 mouse"] = got;
    if (got.text !== "No Solana wallet that supports the Wallet Standard was found in this browser.") fail(where, `the line says ${JSON.stringify(got.text)}`);
    else pass(where, "the sentence stays as it was");
    if (got.links || got.phantom) fail(where, "a link to Phantom is shown with a mouse");
    else pass(where, "no link to Phantom");
    if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
for (const u of strays) fail("outside", `a request left the page for ${u} (only ${LISTED_OUTSIDE.join(", ")} is listed)`);
if (!strays.size) pass("outside", `no request outside but the listed ${LISTED_OUTSIDE.join(", ")}`);
console.log(JSON.stringify(out, null, 1));
for (const p of passes) console.log(`ok   ${p}`);
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `FAIL ${failures.length} wallet checks` : "PASS wallet checks");
process.exit(failures.length ? 1 : 0);
