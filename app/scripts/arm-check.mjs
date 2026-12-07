// What this checks: the arm dialog in a browser with a test wallet that signs nothing. Reads mainnet (Solana's public RPC, Phoenix API); refuses any sending request.
//
// The arm dialog in a browser, read only (Auftrag H20 point 7; H115 and H114 of Auftrag H21).
//
// Serves a measurement build and lets the page do its own reads against mainnet: its RPC requests (the build's
// RPC http://127.0.0.1:9) are forwarded to Solana's public RPC, its Phoenix API requests to the Phoenix API
// (paced, one at a time, 1.1 s apart). Only reading RPC methods are forwarded; any other method (sendTransaction)
// is refused and fails the run, and so does any request to anywhere else. Every request and its raw answer,
// unshortened, is one line of <out>/arm-check.jsonl; an answer other than HTTP 200 fails the run.
//
// Put in (stubs): the owner's test wallet (fixtures/fakewallet.js, unchanged), which holds no key and refuses
// every sign; it answers connect with the demo wallet's public address (Cy2k...METU) so that the page treats it
// as the account's owner. An init script beside it records which wallet each sign request went to. For H115
// part 3 the forwarding of getLatestBlockhash is held while the test answers an older connect late.
// Nothing is signed or sent; no key; no env file.
//
// H131 (Auftrag H24, SPEC 8 "Controls answer", draft 38), scenario "nowallet": the arm dialog without any wallet in the
// browser. At 390x844 with a touch screen (pointer: coarse): the phone sentence and a link "Open in Phantom" to
// https://phantom.app/ul/browse/<url>?ref=<origin>, at least 44 px high, nothing wider than the window, the page
// stays where it is. At 390x844 touch with the test wallet: no link to Phantom. At 1440x900 with a mouse and no
// wallet: the sentence as before, no link.
//
// H132 (Auftrag H26, SPEC 8b draft 40), scenario "indicator": the account indicator of a loaded account at 360x780 with a
// touch screen is never cut: "Mainnet, read-only" once the account is loaded, then "Wallet Cy2k…METU" once the test
// wallet answers connect (as in H115: the dialog is closed before the answer, so nothing is armed). Same measurements
// as app-layout.mjs (scripts/indicator.mjs).
// H134 (Auftrag H27, SPEC 8b draft 41): the same at 320x568, where both labels wrap onto two lines inside the top bar
// (at 360 they stay on one line).
// H136 (Auftrag H28, SPEC 8b draft 42): the app draws both labels with the markup of src/shell-text.ts ("read-only"
// and the shortened address unbreakable). Below 360 px the brand shows only its mark, so at 320 px both take one
// line (H28 ledger: H27 expected two there); at 360 px one line, as before.
//
// Usage: node arm-check.mjs <dist> <out dir> [scenarios, comma-separated: line,late,reopen,signer,nowallet,indicator]
import { createServer } from "node:http";
import { readFile, mkdir, appendFile, writeFile } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { indicatorFaults, indicatorLines, indicatorSummary, readIndicator } from "./indicator.mjs";

const [dist, outDir, only] = process.argv.slice(2);
if (!dist || !outDir) {
  console.error("usage: node arm-check.mjs <dist> <out dir> [scenarios]");
  process.exit(2);
}
const want = new Set((only ?? "line,late,reopen,signer,nowallet,indicator").split(","));
await mkdir(outDir, { recursive: true });
const LOG = join(outDir, "arm-check.jsonl");
await writeFile(LOG, "");
const log = (o) => appendFile(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n");
const here = dirname(fileURLToPath(import.meta.url));
const pw = await import(process.env.PLAYWRIGHT_CORE ?? join(homedir(), "breaker-tools/node_modules/playwright-core/index.mjs"));
const FAKE = await readFile(join(here, "fixtures/fakewallet.js"), "utf8");
// Records the wallet's name with each sign request, from outside the unchanged fixture.
const SIGNED_BY = `(() => { window.__signedBy = []; const wrap = () => { for (const w of window.__tw.wallets) { const f = w.features["solana:signAndSendTransaction"]; if (f.__wrapped) continue; const orig = f.signAndSendTransaction; f.signAndSendTransaction = (...a) => { window.__signedBy.push({ wallet: w.name, address: a[0]?.account?.address ?? null }); return orig(...a); }; f.__wrapped = true; } }; wrap(); setInterval(wrap, 200); })();`;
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
const RPC = "https://api.mainnet-beta.solana.com";
const PHOENIX = "https://perp-api.phoenix.trade/";
const READS = new Set(["getAccountInfo", "getMultipleAccounts", "getSignaturesForAddress", "getTransaction", "getLatestBlockhash", "simulateTransaction", "getBalance", "getSlot", "getMinimumBalanceForRentExemption", "getFeeForMessage", "getBlockHeight", "getSignatureStatuses"]);
const WALLET = "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU";
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const failures = [];
const passes = [];
const notRun = [];
const fail = (where, what) => failures.push(`${where}: ${what}`);
const pass = (where, what) => passes.push(`${where}: ${what}`);
const out = {};

let phoenixChain = Promise.resolve();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// wallets null: no test wallet in the browser (H131); touch: a phone's context, main pointer coarse.
async function setup(browser, where, w, h, { wallets = ["Testwallet"], clock = false, touch = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  if (wallets) await ctx.addInitScript(`window.__twNames=${JSON.stringify(wallets)};window.__twSkipInitial=false;` + FAKE + SIGNED_BY);
  const rpcLog = [];
  const gate = { hold: false, release: null, waiting: null };
  await ctx.route("**/*", async (route) => {
    const req = route.request();
    const u = req.url();
    if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, GET" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (u.startsWith("http://127.0.0.1:9")) {
      const body = req.postData() || "";
      const msgs = [].concat(JSON.parse(body));
      const methods = msgs.map((m) => m.method);
      if (methods.some((m) => !READS.has(m))) {
        fail(where, `refused a request that does not read: ${methods.join(",")}`);
        await log({ where, refused: methods, request: JSON.parse(body) });
        return route.abort();
      }
      rpcLog.push({ t: Date.now(), methods });
      if (gate.hold && methods.includes("getLatestBlockhash")) {
        await new Promise((r) => { gate.release = r; gate.waiting?.(); });
      }
      const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body });
      const text = await r.text();
      await log({ where, rpc: methods, request: JSON.parse(body), status: r.status, answer: text });
      if (r.status !== 200) fail(where, `RPC answered ${r.status} to ${methods.join(",")}`);
      return route.fulfill({ status: r.status, contentType: "application/json", headers: cors, body: text });
    }
    if (u.startsWith(PHOENIX)) {
      const mine = phoenixChain.then(async () => {
        const r = await fetch(u);
        const text = await r.text();
        await sleep(1100);
        return { status: r.status, text };
      });
      phoenixChain = mine.catch(() => {});
      const { status, text } = await mine;
      await log({ where, phoenix: u, status, answer: text });
      if (status !== 200) fail(where, `Phoenix API answered ${status} to ${u}`);
      return route.fulfill({ status, contentType: "application/json", headers: cors, body: text });
    }
    fail(where, `a request left for ${u}`);
    await log({ where, aborted: u });
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  if (clock) await page.clock.install();
  await page.goto(`${base}?account=${WALLET}#rule`);
  await page.waitForSelector("#arm", { timeout: 60000 });
  let form;
  for (let i = 0; i < 90; i++) {
    form = await page.evaluate(() => ({ disabled: document.querySelector("#arm")?.disabled, reason: document.querySelector("#reason")?.textContent?.trim() ?? null }));
    if (form.disabled === false) break;
    await page.waitForTimeout(1000);
  }
  return { ctx, page, errors, rpcLog, gate, form };
}

const openDialog = async (page) => {
  await page.click("#arm");
  await page.waitForSelector("#dialog[open] [data-sign]", { timeout: 10000 });
};
const dialogOpen = (page) => page.evaluate(() => document.querySelector("#dialog")?.open ?? false);
const signButtons = (page) => page.evaluate(() => [...document.querySelectorAll("#dialog [data-sign]")].map((b) => b.textContent.trim()));
const envLabel = (page) => page.evaluate(() => document.getElementById("envlabel")?.textContent?.trim());
const busyText = (page) => page.evaluate(() => document.querySelector("#main")?.innerText.match(/Preparing the transaction…|Checking the transaction…|Waiting for the wallet…|Waiting for confirmation…/)?.[0] ?? null);

const browser = await pw.chromium.launch();
try {
  // H106/H114/H107 in the dialog: the line in view, Try again flush when it wraps, focus on Try again.
  if (want.has("line"))
    for (const [w, h] of [[390, 844], [1440, 900]]) {
      const where = `line ${w}x${h}`;
      const { ctx, page, errors, form } = await setup(browser, where, w, h, { clock: true });
      out[`${where} form`] = form;
      if (form.disabled !== false) { notRun.push(`${where}: the form could not be armed (${form.reason})`); await ctx.close(); continue; }
      await openDialog(page);
      // H25 (SPEC 8b): the confirm step is "What you sign"; below 900 px a sheet at the bottom that opens at its top.
      const sheet = await page.evaluate(() => {
        const d = document.querySelector("#dialog"), r = d.getBoundingClientRect(), t = d.querySelector("h2").getBoundingClientRect();
        return { title: d.querySelector("h2").textContent.trim(), sheet: d.classList.contains("signsheet"), scrollTop: d.scrollTop, bottom: Math.round(r.bottom), titleTop: Math.round(t.top), top: Math.round(r.top) };
      });
      if (sheet.title !== "What you sign" || !sheet.sheet) fail(where, `the confirm step is ${JSON.stringify(sheet)}, expected "What you sign" as the sign sheet`);
      else if (w < 900 && !(sheet.scrollTop === 0 && Math.abs(sheet.bottom - h) <= 1 && sheet.titleTop >= sheet.top)) fail(where, `the sheet does not open at its top at the bottom of the window: ${JSON.stringify(sheet)}`);
      else pass(where, `H25: "What you sign" before the wallet${w < 900 ? `, a sheet ${sheet.top}-${sheet.bottom} opened at its top` : ""}`);
      await page.click("#dialog [data-sign]");
      await page.clock.fastForward(8200);
      await page.waitForTimeout(150);
      const g = await page.evaluate(() => {
        const d = document.querySelector("#dialog");
        const line = d.querySelector("[data-waitline]");
        const b = line?.querySelector(".tryagain");
        const r = (e) => e && (({ top, bottom, left }) => ({ top: Math.round(top), bottom: Math.round(bottom), left: Math.round(left) }))(e.getBoundingClientRect());
        let lastText = null;
        if (line?.firstChild?.nodeType === 3) {
          const range = document.createRange();
          range.selectNodeContents(line.firstChild);
          const rs = [...range.getClientRects()];
          lastText = r({ getBoundingClientRect: () => rs[rs.length - 1] });
          lastText.right = Math.round(rs[rs.length - 1].right);
        }
        return { text: line?.innerText, line: r(line), tryAgain: r(b), lastText, dialog: r(d) };
      });
      out[`${where} line`] = g;
      if (!g.line || !g.text?.includes("has not answered yet")) fail(where, `no wait line in the dialog (${g.text})`);
      else {
        if (g.line.top < Math.max(0, g.dialog.top) || g.line.bottom > Math.min(h, g.dialog.bottom)) fail(where, `the line (${g.line.top}-${g.line.bottom}) is not in view in the dialog (${g.dialog.top}-${g.dialog.bottom})`);
        else pass(where, `line in view (${g.line.top}-${g.line.bottom}, dialog ${g.dialog.top}-${g.dialog.bottom})`);
        if (g.tryAgain && g.lastText && g.tryAgain.top >= g.lastText.bottom - 2) {
          if (Math.abs(g.tryAgain.left - g.line.left) > 1) fail(where, `H114: Try again wraps but starts ${g.tryAgain.left - g.line.left} px in from the line`);
          else pass(where, "H114: Try again wraps flush with the line");
        } else if (g.tryAgain && g.lastText) {
          if (g.tryAgain.left - g.lastText.right < 4) fail(where, `H114: Try again stands ${g.tryAgain.left - g.lastText.right} px after the text`);
          else pass(where, "H114: Try again beside the text");
        }
      }
      await page.focus("#dialog [data-sign]");
      for (let k = 0; k < 6 && !(await page.evaluate(() => document.activeElement?.matches("#dialog .tryagain"))); k++) await page.keyboard.press("Tab");
      if (!(await page.evaluate(() => document.activeElement?.matches("#dialog .tryagain") ?? false))) fail(where, "Try again not reached with Tab");
      else pass(where, "Try again reached with Tab");
      await page.screenshot({ path: join(outDir, `H22-waitline-armdialog-${w}x${h}.png`) });
      const signs = await page.evaluate(() => window.__tw.signCalls.length);
      if (signs) fail(where, `${signs} sign requests`);
      if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }

  // H115.1: a late answer after the dialog was closed connects the wallet, but does not arm.
  if (want.has("late")) {
    const where = "H115 late answer after close";
    const { ctx, page, errors, rpcLog, form } = await setup(browser, where, 1440, 900);
    out[`${where} form`] = form;
    if (form.disabled !== false) notRun.push(`${where}: the form could not be armed (${form.reason})`);
    else {
      await openDialog(page);
      await page.click("#dialog [data-sign]");
      await page.click("#cancelDialog");
      const closed = !(await dialogOpen(page));
      const before = await envLabel(page);
      const t0 = Date.now();
      await page.evaluate((a) => window.__tw.resolve(0, a), WALLET);
      await page.waitForTimeout(4000);
      const after = await envLabel(page);
      const armReads = rpcLog.filter((r) => r.t >= t0 && r.methods.some((m) => m === "getLatestBlockhash" || m === "simulateTransaction"));
      const busy = await busyText(page);
      const signs = await page.evaluate(() => window.__tw.signCalls.length);
      await openDialog(page);
      const buttons = await signButtons(page);
      out[where] = { closed, before, after, armReadsAfterAnswer: armReads.length, busy, signs, buttonsWhenOpenedAgain: buttons };
      if (!closed) fail(where, "Back did not close the dialog");
      if (after !== `Wallet ${short(WALLET)}`) fail(where, `the late answer did not connect (header: ${before} -> ${after})`);
      else pass(where, `the late answer connects (header: ${after})`);
      if (armReads.length || busy || signs) fail(where, `arming started (reads ${armReads.length}, busy ${busy}, sign requests ${signs})`);
      else pass(where, "no arming: no blockhash or simulation read, no busy state, no sign request");
      if (JSON.stringify(buttons) !== JSON.stringify(["Sign in Testwallet"])) fail(where, `opened again, the dialog offers ${JSON.stringify(buttons)}`);
      else pass(where, 'opened again, the dialog offers "Sign in Testwallet"');
    }
    if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }

  // H132, H134, H136: a loaded account's indicator at 360 and 320 px, before and after the wallet connects. H136:
  // the app draws the markup of src/shell-text.ts ("read-only" and the shortened address unbreakable), the same the
  // app-layout check puts in.
  if (want.has("indicator")) {
    const shellText = await import("../src/shell-text.ts").catch((e) => ({ loadError: String(e) }));
    const want136 = {
      "Mainnet, read-only": typeof shellText.MAINNET_INDICATOR === "string" ? shellText.MAINNET_INDICATOR : null,
      [`Wallet ${short(WALLET)}`]: typeof shellText.walletIndicator === "function" ? shellText.walletIndicator(short(WALLET)) : null,
    };
    for (const [w, h] of [[360, 780], [320, 568]]) {
      const where = `H132-H136 indicator ${w}x${h} loaded account`;
      const { ctx, page, errors, form } = await setup(browser, where, w, h, { touch: true });
      out[`${where} form`] = form;
      if (form.disabled !== false) notRun.push(`${where}: the account did not load to an armable form (${form.reason})`);
      else {
        const judge = async (step, expected) => {
          const g = await readIndicator(page);
          out[`${where} ${step}`] = g;
          const f = indicatorFaults(g, expected, indicatorLines(w, expected));
          const markup = want136[expected];
          if (!markup) f.push(`src/shell-text.ts gives no markup for "${expected}" (${shellText.loadError ?? "export missing"})`);
          else if (g.html !== markup) f.push(`the app draws ${JSON.stringify(g.html)}, not ${JSON.stringify(markup)}`);
          if (f.length) for (const x of f) fail(where, `${step}: ${x}`);
          else pass(where, `${step}: ${indicatorSummary(g)}`);
        };
        await page.evaluate(() => window.scrollTo(0, 0));
        await judge("loaded", "Mainnet, read-only");
        await page.screenshot({ path: join(outDir, `header-loaded-${w}x${h}.png`), clip: { x: 0, y: 0, width: w, height: 56 } });
        await openDialog(page);
        await page.click("#dialog [data-sign]");
        await page.click("#cancelDialog");
        await page.evaluate((a) => window.__tw.resolve(0, a), WALLET);
        await page.waitForTimeout(4000);
        const signs = await page.evaluate(() => window.__tw.signCalls.length);
        if (signs) fail(where, `${signs} sign requests`);
        await page.evaluate(() => window.scrollTo(0, 0));
        await judge("wallet connected", `Wallet ${short(WALLET)}`);
        await page.screenshot({ path: join(outDir, `header-wallet-${w}x${h}.png`), clip: { x: 0, y: 0, width: w, height: 56 } });
      }
      if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }
  }

  // H115.2: opening the dialog again ends the older attempts; their answer changes nothing.
  if (want.has("reopen")) {
    const where = "H115 reopen ends older attempts";
    const { ctx, page, errors, rpcLog, form } = await setup(browser, where, 1440, 900);
    out[`${where} form`] = form;
    if (form.disabled !== false) notRun.push(`${where}: the form could not be armed (${form.reason})`);
    else {
      await openDialog(page);
      await page.click("#dialog [data-sign]");
      await page.click("#cancelDialog");
      await openDialog(page);
      const before = await envLabel(page);
      const t0 = Date.now();
      await page.evaluate((a) => window.__tw.resolve(0, a), WALLET);
      await page.waitForTimeout(4000);
      const stillOpen = await dialogOpen(page);
      const after = await envLabel(page);
      const buttons = await signButtons(page);
      const armReads = rpcLog.filter((r) => r.t >= t0 && r.methods.some((m) => m === "getLatestBlockhash" || m === "simulateTransaction"));
      const signs = await page.evaluate(() => window.__tw.signCalls.length);
      await page.click("#cancelDialog");
      await openDialog(page);
      const buttonsLater = await signButtons(page);
      out[where] = { before, after, stillOpen, buttons, armReadsAfterAnswer: armReads.length, signs, buttonsWhenOpenedAgain: buttonsLater };
      if (after !== before) fail(where, `the old attempt's answer connected (header: ${before} -> ${after})`);
      else pass(where, `the old attempt's answer changes nothing (header stays ${after})`);
      if (!stillOpen || armReads.length || signs) fail(where, `the old answer started arming (dialog open ${stillOpen}, reads ${armReads.length}, sign requests ${signs})`);
      else pass(where, "no arming from the old answer; the dialog stays open");
      if (JSON.stringify(buttonsLater) !== JSON.stringify(["Connect Testwallet and sign"])) fail(where, `opened once more, the dialog offers ${JSON.stringify(buttonsLater)}`);
      else pass(where, 'opened once more, the dialog still offers "Connect Testwallet and sign"');
    }
    if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }

  // H115.3: arming signs with the wallet fixed before the transaction is built. Two wallets; Otherwallet's
  // connect hangs, Testwallet's answers and starts arming; while arming reads (getLatestBlockhash held),
  // Otherwallet answers late. Expected: exactly one sign request, to Testwallet; none to Otherwallet.
  if (want.has("signer")) {
    const where = "H115 signer fixed";
    const { ctx, page, errors, gate, form } = await setup(browser, where, 1440, 900, { wallets: ["Testwallet", "Otherwallet"] });
    out[`${where} form`] = form;
    if (form.disabled !== false) notRun.push(`${where}: the form could not be armed (${form.reason})`);
    else {
      await openDialog(page);
      const labels = await signButtons(page);
      const iOther = labels.indexOf("Connect Otherwallet and sign");
      const iTest = labels.indexOf("Connect Testwallet and sign");
      await page.click(`#dialog [data-sign="${iOther}"]`);
      gate.hold = true;
      const held = new Promise((r) => (gate.waiting = r));
      await page.click(`#dialog [data-sign="${iTest}"]`);
      await page.evaluate((a) => window.__tw.resolve(1, a), WALLET);
      const reached = await Promise.race([held.then(() => true), sleep(30000).then(() => false)]);
      if (!reached) {
        notRun.push(`${where}: arming never asked for a blockhash (the page did not start arming)`);
      } else {
        await page.evaluate((a) => window.__tw.resolve(0, a), WALLET);
        await page.waitForTimeout(500);
        gate.hold = false;
        gate.release?.();
        let state;
        for (let i = 0; i < 60; i++) {
          state = await page.evaluate(() => ({ signedBy: window.__signedBy, signCalls: window.__tw.signCalls.length, error: document.querySelector("#error")?.textContent?.trim() || null, busy: document.querySelector("#main")?.innerText.match(/Preparing the transaction…|Checking the transaction…|Waiting for the wallet…|Waiting for confirmation…/)?.[0] ?? null }));
          if (state.signCalls || (state.error && !state.busy)) break;
          await page.waitForTimeout(1000);
        }
        await page.waitForTimeout(1000);
        state = await page.evaluate(() => ({ signedBy: window.__signedBy, signCalls: window.__tw.signCalls.length, error: document.querySelector("#error")?.textContent?.trim() || null }));
        out[where] = { labels, ...state };
        if (state.signCalls === 0) notRun.push(`${where}: the wallet was not asked; the page says ${JSON.stringify(state.error)} (see the simulateTransaction answer in arm-check.jsonl)`);
        else if (state.signCalls !== 1 || state.signedBy.length !== 1 || state.signedBy[0].wallet !== "Testwallet") fail(where, `sign requests ${JSON.stringify(state.signedBy)} (wanted one, to Testwallet)`);
        else pass(where, `one sign request, to Testwallet (${short(state.signedBy[0].address)}); Otherwallet none; the test wallet refused it: ${JSON.stringify(state.error)}`);
        await page.screenshot({ path: join(outDir, "H22-armcheck-signer-1440x900.png") });
      }
    }
    if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }
  // H131: the arm dialog without a wallet in the browser.
  if (want.has("nowallet")) {
    const SENT = "No Solana wallet was found in this browser. On a phone, open Breaker in your wallet app's browser.";
    const OLD = "No Solana wallet that supports the Wallet Standard was found in this browser.";
    const read = (page) =>
      page.evaluate(() => {
        const d = document.querySelector("#dialog");
        const a = d?.querySelector("a.openphantom");
        const r = a?.getBoundingClientRect();
        return {
          open: d?.open ?? false,
          text: d?.innerText ?? "",
          coarse: matchMedia("(pointer: coarse)").matches,
          link: a ? { text: a.textContent, href: a.getAttribute("href"), target: a.getAttribute("target"), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right) } : null,
          phantomLinks: document.querySelectorAll('a[href*="phantom.app"]').length,
          signButtons: [...document.querySelectorAll("#dialog [data-sign]")].map((b) => b.textContent.trim()),
          wide: Math.max(document.documentElement.scrollWidth, d ? d.scrollWidth + d.getBoundingClientRect().left : 0),
          vw: innerWidth,
        };
      });
    {
      const where = "nowallet 390x844 touch";
      const { ctx, page, errors, form } = await setup(browser, where, 390, 844, { wallets: null, touch: true });
      if (form.disabled !== false) notRun.push(`${where}: the form did not become armable (${form.reason})`);
      else {
        const url = page.url();
        await page.click("#arm");
        await page.waitForSelector("#dialog[open]", { timeout: 10000 });
        await page.waitForTimeout(200);
        const g = await read(page);
        await page.waitForTimeout(1000);
        const after = page.url();
        const want = `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}`;
        out[where] = { url, g, after, want };
        if (!g.coarse) fail(where, "the context's main pointer is not coarse");
        if (!g.text.includes(SENT)) fail(where, `the dialog does not say "${SENT}"`);
        else pass(where, `the dialog says "${SENT}"`);
        if (g.text.includes(OLD)) fail(where, "the dialog still says the sentence for a computer");
        if (!g.link || g.link.text !== "Open in Phantom") fail(where, `no link "Open in Phantom" (${JSON.stringify(g.link)})`);
        else {
          if (g.link.href !== want) fail(where, `the link goes to ${g.link.href}, expected ${want}`);
          else pass(where, `the link goes to ${g.link.href}`);
          if (g.link.target) fail(where, `the link opens a window (${g.link.target})`);
          if (g.link.h < 44) fail(where, `the link is ${g.link.h} px high`);
          else pass(where, `the link is ${g.link.h} px high`);
          if (g.link.left < 0 || g.link.right > g.vw) fail(where, `the link stands outside the window (${g.link.left}-${g.link.right})`);
        }

        // H165 (SPEC 8c "Open in a wallet app"): "Open in Solflare" beside "Open in Phantom", the same url and ref.
        {
          const s = await page.evaluate((sel) => {
            const a = document.querySelector(`${sel} a.opensolflare`);
            const p = document.querySelector(`${sel} a.openphantom`);
            if (!a) return null;
            const r = a.getBoundingClientRect();
            const q = p ? p.getBoundingClientRect() : null;
            return { text: a.textContent, href: a.getAttribute("href"), target: a.getAttribute("target"), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right), besidePhantom: q ? Math.abs(q.top - r.top) < 2 || r.top >= q.bottom : null, vw: innerWidth };
          }, "#dialog");
          const wantS = `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(new URL(url).origin)}`;
          out[`${where} H165`] = { s, wantS };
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
        if (g.wide > g.vw + 1) fail(where, `something is ${g.wide} px wide in a ${g.vw} px window`);
        else pass(where, `nothing wider than the window (${g.wide} of ${g.vw} px)`);
        if (after !== url) fail(where, `the page went to ${after} by itself`);
        else pass(where, "the page stays where it is until the link is tapped");
        await page.screenshot({ path: join(outDir, "H24-armdialog-nowallet-390x844.png") });
      }
      if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }
    {
      const where = "wallet 390x844 touch";
      const { ctx, page, errors, form } = await setup(browser, where, 390, 844, { touch: true });
      if (form.disabled !== false) notRun.push(`${where}: the form did not become armable (${form.reason})`);
      else {
        await openDialog(page);
        const g = await read(page);
        out[where] = g;
        if (g.phantomLinks || g.text.includes("Open in Phantom")) fail(where, "a link to Phantom is shown although a wallet was found");
        else pass(where, `no link to Phantom; the dialog offers ${JSON.stringify(g.signButtons)}`);
      }
      if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }
    {
      const where = "nowallet 1440x900 mouse";
      const { ctx, page, errors, form } = await setup(browser, where, 1440, 900, { wallets: null });
      if (form.disabled !== false) notRun.push(`${where}: the form did not become armable (${form.reason})`);
      else {
        await page.click("#arm");
        await page.waitForSelector("#dialog[open]", { timeout: 10000 });
        const g = await read(page);
        out[where] = g;
        if (g.coarse) fail(where, "the context's main pointer is coarse");
        if (!g.text.includes(OLD) || g.phantomLinks) fail(where, `the dialog does not keep the sentence without a link (${g.phantomLinks} links)`);
        else pass(where, "the sentence as before, no link");
      }
      if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out, null, 1));
for (const p of passes) console.log(`ok   ${p}`);
for (const n of notRun) console.log(`NOT RUN ${n}`);
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `FAIL ${failures.length} arm checks` : notRun.length ? `PASS with ${notRun.length} not run` : "PASS arm checks");
process.exit(failures.length ? 1 : notRun.length ? 3 : 0);
