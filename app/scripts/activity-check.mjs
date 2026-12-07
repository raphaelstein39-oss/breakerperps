// What this checks: the Activity page of the demo account in a browser, every value against the program's logs on chain. Reads mainnet (Solana's public RPC, Phoenix API); sends nothing.
//
// H110 (Auftrag H21, Nachtrag 27): the activity page of the demo wallet with its two real executions of
// 5 December 2026, checked value by value against the program's logs. Read only: Solana's public RPC and the
// Phoenix API; nothing is sent, no key, no env file.
//
// 1. Expectations, computed here from raw answers, not with the app's functions: getSignaturesForAddress on the
//    rule address, getTransaction for each signature (program logs "breaker: armed ... nonce=", the trip's
//    "breaker: trip before ec= mm= base_lots=" and "breaker: tripped after ec= mm= base_lots=", blockTime, err), the delegate address of
//    each arming (seeds "delegate", trader account, nonce u64 LE) found among the trip's accounts, and the SOL
//    market's baseLotsDecimals from the Phoenix API.
// 2. The page: a measurement build served locally; its RPC requests (http://127.0.0.1:9) forwarded to the
//    public RPC (reading methods only), its Phoenix API requests to the Phoenix API (one at a time, 1.1 s apart);
//    any other request fails the run. Pictures at 1800x880 and 390x844, first screen and whole page.
// Every raw answer, unshortened, goes to <out>/expect.jsonl and <out>/page-<w>x<h>.jsonl. A status other than
// 200 means "not run", not a deviation.
//
// H22 (Nachtrag 28, SPEC 8.3 draft 35): the titles from the logs are checks, no longer deviations: every
// execution's log row carries its title (H118), one receipt stands for the newest execution with the same title
// (H117); dollar values below $100 show cents (H119); the snapshot says "Phoenix risk tier: <word>" as the
// page's own trader/state answer gives it, underscores as spaces (H120); the Rule line says "Executed once"
// and beside it "The rule is used up. To stay protected, arm a new rule." (H121).
//
// H23 (Nachtrag 29, SPEC 8.3 draft 36): the receipt carries its log row's tag (H124); "Position (recorded)" (H127);
// both values of a dollar row with the same precision (H126); tags flush with their entry's title (H128).
//
// H32 (Auftrag H32 point 3, Nachtrag 42): the demo wallet's third execution, 6 December 2026, 20:52:40 UTC, of a rule
// on ETH (asset 2). Three executions instead of two; the newest, which the receipt stands for, is now 5USM…27ye, so
// 4UKf…KoyJ is an earlier arming's and carries its tag. Each execution's market (symbol, lot decimals) and side come
// from its own arming's log (asset_id, side) and the Phoenix API's markets, no longer from SOL for all. The new
// execution's title and buffers below are the ones its logs give (read from chain, not from the order); the page's
// receipt and log row are checked against them. The RPC reads of the expectations are 1.1 s apart (were 0.3 s), and
// so are the page's RPC requests, one at a time (the public RPC answered 429 to the page's burst of getTransaction).
//
// H32, Nachtrag 43 (state read from the page on 6 December 22:19 UTC): a rule armed from the phone at 21:49 UTC was
// disarmed and its permission revoked at 21:53 UTC; the rule account is closed. So the account has no rule and no
// permission: "Rule" reads "None" and "Trading permission" "Revoked" (H36, SPEC 8c H154; were "Executed once", "Used up", then "None"); the panel says "No rule
// armed" with its way to the rule page, and the sentence on the used-up rule stands nowhere (was once, beside the
// receipt); the receipt of 5USM…27ye is headed "Execution receipt, earlier rule" and carries the tag of its arming.
//
// Usage: node activity-check.mjs <dist> <out dir> <screens dir>   (EXPECT_WRONG=1: one expected value made
// wrong on purpose, to show the check can fail; EXPECT_UNBOUND=1: every arming dropped before binding, to show that
// an execution bound to no arming fails the run)
import { createServer } from "node:http";
import { readFile, mkdir, appendFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";

const [dist, outDir, screens] = process.argv.slice(2);
if (!dist || !outDir || !screens) {
  console.error("usage: node activity-check.mjs <dist> <out dir> <screens dir>");
  process.exit(2);
}
await mkdir(outDir, { recursive: true });
await mkdir(screens, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT_CORE ?? join(homedir(), "breaker-tools/node_modules/playwright-core/index.mjs"));
const kit = await import(pathToFileURL(process.env.SOLANA_KIT ?? join(homedir(), "breaker/app/node_modules/@solana/kit/dist/index.node.mjs")).href);

const RPC = "https://api.mainnet-beta.solana.com";
const API = "https://perp-api.phoenix.trade";
const WALLET = "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU";
const PHOENIX = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
const BREAKER = "FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro";
// The executions named in the orders: two of Nachtrag 27; the third (H32) with the title and buffers of its logs.
const TRIPS = [
  { sig: "4rhx2UXKBXVcbnUykJBzG9TauC9pph9mhMTQ5m9a9htmHARwnipVWZMn7Ph5eP3KZe4vraKxeWSiMcs3fNH1xUVK", title: "Sold 0.04 of 0.26 SOL", buffers: "2.20× → 2.53×" },
  { sig: "4UKfRp7MgAeWyzyB8hFW5M1WAC1Su1qbPHj611pAa24iX6fDf9Ck4rhr4ydRm82he4FUrsE7M3dNHJuxPjMqKoyJ", title: "Sold 0.11 of 0.22 SOL", buffers: "2.13× → 3.64×" },
  { sig: "5USM3MDtfdpJtJg2K4YJFjS8o6QFjw3YxZizVJ5ydvxCcJkkR91fsjnjrfW9rK4AbjXNFpv2bzA47RfQr68a27ye", title: "Sold 0.005 of 0.011 ETH", buffers: "2.27× → 4.14×" },
];
const failures = [];
const passes = [];
const notRun = [];
const fail = (w, x) => failures.push(`${w}: ${x}`);
const pass = (w, x) => passes.push(`${w}: ${x}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 1. expectations from raw answers ------------------------------------------------------------------
const EXPECT = join(outDir, "expect.jsonl");
await writeFile(EXPECT, "");
let rpcId = 0;
async function rpc(method, params) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params });
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body });
  const text = await r.text();
  await appendFile(EXPECT, JSON.stringify({ at: new Date().toISOString(), rpc: method, request: JSON.parse(body), status: r.status, answer: text }) + "\n");
  if (r.status !== 200) throw new Error(`not run: RPC ${method} answered ${r.status}`);
  const j = JSON.parse(text);
  if (j.error) throw new Error(`not run: RPC ${method} error ${JSON.stringify(j.error)}`);
  // H32: 1.1 s apart (was 0.3 s): with the third execution the public RPC answered 429 to the rule's transactions.
  await sleep(1100);
  return j.result;
}
async function api(path) {
  const r = await fetch(API + path);
  const text = await r.text();
  await appendFile(EXPECT, JSON.stringify({ at: new Date().toISOString(), phoenix: API + path, status: r.status, answer: text }) + "\n");
  if (r.status !== 200) throw new Error(`not run: Phoenix API ${path} answered ${r.status}`);
  await sleep(1100);
  return JSON.parse(text);
}
const enc = kit.getAddressEncoder();
const [TRADER] = await kit.getProgramDerivedAddress({ programAddress: PHOENIX, seeds: ["trader", enc.encode(WALLET), new Uint8Array([0, 0])] });
const [RULE] = await kit.getProgramDerivedAddress({ programAddress: BREAKER, seeds: ["rule", enc.encode(TRADER)] });
const le8 = (n) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; };
const delegateOf = async (nonce) => (await kit.getProgramDerivedAddress({ programAddress: BREAKER, seeds: ["delegate", enc.encode(TRADER), le8(nonce)] }))[0];

const kv = (line) => Object.fromEntries([...line.matchAll(/(\w+)=(-?\w+)/g)].map((m) => [m[1], m[2]]));
// Round ec/mm to two decimals, half up, in integers.
const ratio2 = (ec, mm) => { const q = (BigInt(ec) * 1000n) / BigInt(mm); const r = (q + 5n) / 10n; return `${r / 100n}.${String(r % 100n).padStart(2, "0")}×`; };
const utcMin = (t) => new Date(t * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";

let expected;
try {
  const markets = await api("/v1/view/exchange/markets");
  // H32: each execution in its own arming's market (asset_id in the arming's log), not SOL for all.
  const marketOf = (assetId) => markets.find((m) => m.assetId === Number(assetId));
  const unitsIn = (dec) => (lots) => (Number(lots) / 10 ** dec).toFixed(dec).replace(/\.?0+$/, "");
  const sigs = await rpc("getSignaturesForAddress", [RULE, { limit: 25 }]);
  // SPEC 8d "Activity window" (draft 56): the page reads the rule account's 12 newest transactions (chain.ts
  // activity, limit 12). An execution whose arming is not among them is shown in lots, labelled as lots, without the
  // arming's nonce; an execution that is itself not among them is not shown. The checks expect only that window.
  const WINDOW = new Set(sigs.slice(0, 12).map((s) => s.signature));
  const txs = [];
  for (const s of sigs) {
    const tx = await rpc("getTransaction", [s.signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
    const logs = tx?.meta?.logMessages ?? [];
    const keys = [...(tx?.transaction?.message?.accountKeys ?? []), ...(tx?.meta?.loadedAddresses?.writable ?? []), ...(tx?.meta?.loadedAddresses?.readonly ?? [])];
    txs.push({ sig: s.signature, slot: s.slot, blockTime: tx?.blockTime ?? s.blockTime, err: tx?.meta?.err ?? s.err, logs, keys });
  }
  const arms = [];
  for (const t of txs) {
    const a = t.logs.find((l) => l.includes("breaker: armed"));
    if (a && t.err === null) arms.push({ sig: t.sig, blockTime: t.blockTime, ...kv(a), delegate: await delegateOf(kv(a).nonce) });
  }
  const trips = [];
  for (const T of TRIPS) {
    const t = txs.find((x) => x.sig === T.sig);
    if (!t) throw new Error(`not run: ${T.sig} is not among the rule's last ${sigs.length} transactions`);
    const beforeLine = t.logs.find((l) => /ec=\d+ mm=\d+ base_lots=-?\d+ mark_ticks=/.test(l));
    const afterLine = t.logs.find((l) => /breaker: tripped (after )?ec=\d+ mm=\d+ base_lots=/.test(l));
    if (!beforeLine || !afterLine) throw new Error(`not run: ${T.sig.slice(0, 8)}… has no before/after log line`);
    const b = kv(beforeLine), a = kv(afterLine.replace(/.*tripped (after )?/, ""));
    // H34 (Auftrag H34 Teil 0b, Nachtrag 44 point 5): the page binds every execution to one arming (market, "Earlier
    // arming"); an execution this check binds to none or to several is a deviation (FAIL), not a run that did not
    // happen. Its page rows are then not checked; the run fails. EXPECT_UNBOUND=1 drops every arming before binding,
    // to show this failure.
    const bound = process.env.EXPECT_UNBOUND === "1" ? [] : arms.filter((x) => t.keys.includes(x.delegate));
    if (bound.length !== 1) {
      fail(`order ${T.sig}`, `the execution ${T.sig} is bound by its delegate to ${bound.length} armings, not to exactly one${bound.length ? ` (${bound.map((x) => `nonce ${x.nonce}`).join(", ")})` : ""}`);
      continue;
    }
    const mk = marketOf(bound[0].asset_id);
    if (!mk) throw new Error(`not run: the Phoenix API names no market with asset id ${bound[0].asset_id}`);
    const armingInWindow = WINDOW.has(bound[0].sig);
    const sym0 = mk.symbol, side = String(bound[0].side).toLowerCase(), units0 = unitsIn(mk.baseLotsDecimals);
    // 8d: without the arming in the window the page has no market for the execution: raw lots, labelled as lots.
    const absLots = (x) => { const v = BigInt(x); return String(v < 0n ? -v : v); };
    const sym = armingInWindow ? sym0 : "lots", units = armingInWindow ? units0 : absLots;
    trips.push({
      inWindow: WINDOW.has(t.sig), armingInWindow,
      // The order's numbers are in the market's units; compared in those units whatever the page shows (8d window).
      unitTitle: `Sold ${units0(BigInt(b.base_lots) - BigInt(a.base_lots))} of ${units0(b.base_lots)} ${sym0}`,
      sig: t.sig, err: t.err, blockTime: t.blockTime, slot: t.slot, market: `${sym} (asset ${bound[0].asset_id}, ${mk.baseLotsDecimals} lot decimals), ${side}`,
      before: { ec: b.ec, mm: b.mm, lots: b.base_lots }, after: { ec: a.ec, mm: a.mm, lots: a.base_lots },
      title: `Sold ${units(BigInt(b.base_lots) - BigInt(a.base_lots))} of ${units(b.base_lots)} ${sym}`,
      // H162 (SPEC 8c "Equal bounds"): equal signed bounds are one number.
      fill: !armingInWindow ? null : `${units(BigInt(b.base_lots) - BigInt(a.base_lots))} ${sym} / ${String(bound[0].min_base_lots) === String(bound[0].max_base_lots) ? units(bound[0].max_base_lots) : `${units(bound[0].min_base_lots)}–${units(bound[0].max_base_lots)}`} ${sym}`,
      position: `${units(b.base_lots)} ${sym} ${side} → ${units(a.base_lots)} ${sym} ${side}`,
      dollars: { ec: [Number(b.ec) / 1e6, Number(a.ec) / 1e6], mm: [Number(b.mm) / 1e6, Number(a.mm) / 1e6], buf: [(Number(b.ec) - Number(b.mm)) / 1e6, (Number(a.ec) - Number(a.mm)) / 1e6] },
      buffers: `${ratio2(b.ec, b.mm)} → ${ratio2(a.ec, a.mm)}`,
      detail: `${units(b.base_lots)} ${sym} ${side} → ${units(a.base_lots)} ${sym} ${side}. Buffer ${ratio2(b.ec, b.mm)} → ${ratio2(a.ec, a.mm)}, recorded at execution.`,
      time: utcMin(t.blockTime),
      href: `https://explorer.solana.com/tx/${t.sig}`,
      text: `${t.sig.slice(0, 4)}…${t.sig.slice(-4)}`,
      arming: bound.map((x) => ({ sig: x.sig, nonce: x.nonce, blockTime: x.blockTime })),
      orderTitle: T.title, orderBuffers: T.buffers,
    });
  }
  const latestArm = arms.sort((x, y) => y.blockTime - x.blockTime)[0];
  expected = { trader: TRADER, rule: RULE, trips, latestArmNonce: latestArm?.nonce, order: txs.filter((t) => t.err === null).sort((x, y) => y.slot - x.slot).map((t) => t.sig) };
  if (process.env.EXPECT_WRONG === "1") {
    // H32: on the newest execution (was the first, 4rhx…xUVK), whose receipt the page shows.
    const t = expected.trips.find((x) => x.sig.startsWith("5USM"));
    t.buffers = "2.28× → 4.14×";
    t.detail = t.detail.replace("2.27×", "2.28×");
  }
} catch (e) {
  notRun.push(`expectations: ${e.message}`);
}
await writeFile(join(outDir, "expected.json"), JSON.stringify(expected ?? null, null, 1));

// Sanity of the expectations against the order's own numbers (Nachtrag 27).
if (expected)
  for (const t of expected.trips) {
    const w = `order ${t.text}`;
    if (t.err !== null) fail(w, `the transaction failed: ${JSON.stringify(t.err)}`);
    if (t.unitTitle !== t.orderTitle) fail(w, `from the logs the title is "${t.unitTitle}", the order says "${t.orderTitle}"`);
    else pass(w, `logs give "${t.unitTitle}" as the order says${t.unitTitle === t.title ? "" : ` (the page shows "${t.title}", its arming is outside the window)`}`);
    if (t.buffers !== t.orderBuffers) fail(w, `from the logs the buffers are ${t.buffers}, the order says ${t.orderBuffers}`);
    else pass(w, `logs give ${t.buffers} as the order says`);
    if (t.arming.length !== 1) fail(w, `the trip names ${t.arming.length} armings' delegates`);
    else pass(w, `bound by its delegate to the arming ${t.arming[0].sig.slice(0, 8)}… (nonce ${t.arming[0].nonce}, ${utcMin(t.arming[0].blockTime)})`);
  }

// ---- 2. the page ----------------------------------------------------------------------------------------
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  for (const p of [path === "/" ? "/index.html" : path, "/index.html"]) {
    try { const body = await readFile(join(dist, p)); res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" }); return res.end(body); } catch {}
  }
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const READS = new Set(["getAccountInfo", "getMultipleAccounts", "getSignaturesForAddress", "getTransaction", "getLatestBlockhash", "simulateTransaction", "getBalance", "getSlot"]);
const out = {};
const browser = await pw.chromium.launch();
let chainP = Promise.resolve();
let rpcP = Promise.resolve();
try {
  // H34: without one execution bound to its arming there is nothing of the page to compare.
  if (expected && expected.trips.length)
    // Auftrag H26: ACTIVITY_SIZES (e.g. "390x844" or "1800x880") runs only those sizes, so that 1800x880 can run
    // once on its own at the end, after a pause (a 429 there means "not run", no retry).
    for (const [w, h] of (process.env.ACTIVITY_SIZES ?? "1800x880,390x844").split(",").map((s) => s.split("x").map(Number))) {
      const where = `${w}x${h}`;
      const LOG = join(outDir, `page-${where}.jsonl`);
      await writeFile(LOG, "");
      const statuses = [];
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      await ctx.route("**/*", async (route) => {
        const req = route.request(); const u = req.url();
        if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, GET" };
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        if (u.startsWith("http://127.0.0.1:9")) {
          const body = req.postData() || "";
          const methods = [].concat(JSON.parse(body)).map((m) => m.method);
          if (methods.some((m) => !READS.has(m))) { fail(where, `refused ${methods.join(",")}`); await appendFile(LOG, JSON.stringify({ refused: methods }) + "\n"); return route.abort(); }
          // H32: one at a time, 1.1 s apart, as the Phoenix API requests: the page asks for every transaction of the
          // rule at once, and the public RPC answered 429 from the 7th getTransaction on (0.35 s apart: from the 14th).
          const mine = rpcP.then(async () => { const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body }); const text = await r.text(); await sleep(1100); return { status: r.status, text }; });
          rpcP = mine.catch(() => {});
          const { status, text } = await mine;
          const r = { status };
          statuses.push(r.status);
          await appendFile(LOG, JSON.stringify({ at: new Date().toISOString(), rpc: methods, request: JSON.parse(body), status: r.status, answer: text }) + "\n");
          return route.fulfill({ status: r.status, contentType: "application/json", headers: cors, body: text });
        }
        if (u.startsWith(API + "/")) {
          const mine = chainP.then(async () => { const r = await fetch(u); const text = await r.text(); await sleep(1100); return { status: r.status, text }; });
          chainP = mine.catch(() => {});
          const { status, text } = await mine;
          statuses.push(status);
          await appendFile(LOG, JSON.stringify({ at: new Date().toISOString(), phoenix: u, status, answer: text }) + "\n");
          return route.fulfill({ status, contentType: "application/json", headers: cors, body: text });
        }
        fail(where, `a request left for ${u}`);
        return route.abort();
      });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(`${base}?account=${WALLET}#activity`);
      // Wait for the log (the page reads the rule's transactions after the account).
      await page.waitForFunction(() => document.querySelectorAll("#main .event").length >= 2, null, { timeout: 90000 }).catch(() => {});
      await page.waitForTimeout(1500);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: join(screens, `H23-activity-demo-${where}-top.png`) });
      await page.screenshot({ path: join(screens, `H23-activity-demo-${where}-full.png`), fullPage: true });
      const got = await page.evaluate(() => {
        const t = (e) => e?.innerText.trim().replace(/\s+/g, " ") ?? null;
        const pairs = Object.fromEntries([...document.querySelectorAll("#main .pair, #main .statusline, #main .row")].map((r) => [t(r.firstElementChild), t(r.lastElementChild)]));
        const events = [...document.querySelectorAll("#main .event")].map((e) => ({
          title: t(e.querySelector("b")), tag: t(e.querySelector(".tag")), detail: t(e.querySelector("small:not(.tag):not(.mono)")),
          href: e.querySelector("a.txlink")?.getAttribute("href") ?? null, text: t(e.querySelector("a.txlink")), time: t(e.querySelector(".txtime")),
        }));
        const receipts = [...document.querySelectorAll("#main .receipt")].map((r) => ({ title: t(r.querySelector("h2")), vals: [...r.querySelectorAll(".receiptvals b")].map(t), pairs: Object.fromEntries([...r.querySelectorAll(".pair")].map((p) => [t(p.querySelector("span")), t(p.querySelector("b"))])), href: r.querySelector("a.txlink")?.getAttribute("href") ?? null, time: t(r.querySelector(".txtime")), tag: t(r.querySelector(".tag")), caption: t(r.querySelector(".caption")), text: t(r) }));
        // H128: each tag's left edge against its entry's title (the receipt's against its h2).
        const tagOffsets = [...document.querySelectorAll("#main .event, #main .receipt")].filter((e) => e.querySelector(".tag")).map((e) => ({ tag: t(e.querySelector(".tag")), dx: Math.round(e.querySelector(".tag").getBoundingClientRect().left - e.querySelector("b, h2").getBoundingClientRect().left) }));
        const statuslines = [...document.querySelectorAll("#main .statusline")].map((l) => ({ label: t(l.querySelector("span")), value: t(l.querySelector("b")), hint: t(l.querySelector(".hint")) }));
        const snapshot = t(document.querySelector("#main .snapshot .note"));
        // H25 (SPEC 8b "Activity page"): the sentence on the used-up rule stands beside the receipt, with its button.
        const usedUp = { text: t(document.querySelector("#main .usedup p")), button: t(document.querySelector("#main .usedup button")), state: t(document.querySelector("#main .lastreceipt .statechip")) };
        // H32, Nachtrag 43: the rule panel when the account has no rule.
        const np = [...document.querySelectorAll("#main section.panel")].find((s) => s.querySelector(".phead h2"));
        const noRule = { title: t(np?.querySelector(".phead h2")), text: t(np?.querySelector("p.bodycopy")), button: t(np?.querySelector('button[data-nav="rule"]')) };
        return { main: document.querySelector("#main").innerText, events, receipts, statuslines, snapshot, tagOffsets, usedUp, noRule };
      });
      out[where] = { events: got.events, receipts: got.receipts.map(({ text, ...r }) => r), statuslines: got.statuslines, snapshot: got.snapshot };
      await writeFile(join(outDir, `page-text-${where}.txt`), got.main);
      if (statuses.some((s) => s !== 200)) { notRun.push(`${where}: an answer was not 200 (${[...new Set(statuses)].join(",")}); the page's values are not checked`); await ctx.close(); continue; }
      const main = got.main;
      // Rule and permission state.
      // H32, Nachtrag 43: no rule (was "Executed once"). H36 (SPEC 8c "Permission without a rule", H154): the
      // permission row shows the newest arming's permission, revoked at 21:53 UTC: "Revoked" (was "None", accepted on
      // 6 December; 8c says that expectation was wrong).
      for (const [label, value] of [["Rule", "None"], ["Trading permission", "Revoked"]]) {
        if (!new RegExp(`${label}\\s*\\n\\s*${value}`).test(main)) fail(where, `"${label}" is not "${value}"`);
        else pass(where, `${label}: ${value}`);
      }
      // Each execution: detail with both buffers, time, link, arming.
      // H117/H118 (SPEC 8.3 draft 35): one receipt, for the newest execution; every execution's log row
      // carries the title from its log ("Sold 0.04 of 0.26 SOL"). The rows are found by their link.
      const newest = [...expected.trips].filter((x) => x.inWindow).sort((x, y) => y.slot - x.slot)[0];
      if (got.receipts.length !== 1) fail(where, `${got.receipts.length} receipts, expected one, for the newest execution`);
      else if (got.receipts[0].href !== newest.href) fail(where, `the receipt links ${got.receipts[0].href}, expected the newest execution ${newest.href}`);
      else pass(where, `one receipt, for the newest execution ${newest.text}`);
      for (const t of expected.trips) {
        const row = got.events.find((e) => e.href === t.href);
        const w2 = `${where} ${t.text}`;
        // SPEC 8d "Activity window": an execution outside the 12 newest transactions is not shown.
        if (!t.inWindow) {
          if (row) fail(w2, "a log row links this execution, which is not among the rule's 12 newest transactions");
          else pass(w2, "not shown: not among the rule's 12 newest transactions (SPEC 8d, Activity window)");
          continue;
        }
        if (!row) { fail(w2, "no log row links this execution"); continue; }
        if (row.title !== t.title) fail(w2, `log row title ${JSON.stringify(row.title)}, expected ${JSON.stringify(t.title)} (from its log)`);
        else pass(w2, `log row title "${row.title}"`);
        if (row.detail !== t.detail) fail(w2, `detail ${JSON.stringify(row.detail)}, expected ${JSON.stringify(t.detail)}`);
        else pass(w2, `detail ${JSON.stringify(row.detail)}`);
        if (row.text !== t.text) fail(w2, `link text ${row.text}, expected ${t.text}`);
        if (row.time !== t.time) fail(w2, `time ${row.time}, expected ${t.time} (blockTime ${t.blockTime})`);
        else pass(w2, `time ${row.time}, link ${row.href}`);
        const nonce = t.arming[0]?.nonce;
        const isCurrent = nonce === expected.latestArmNonce;
        // SPEC 8d "Activity window": without its arming in the window, "Earlier arming" without the nonce.
        const wantTag = !t.armingInWindow ? "Earlier arming" : isCurrent ? null : `Earlier arming (nonce ${nonce})`;
        if (row.tag !== wantTag) fail(w2, `arming tag ${JSON.stringify(row.tag)}, expected ${JSON.stringify(wantTag)} (its delegate belongs to nonce ${nonce})`);
        else pass(w2, `bound to the arming of nonce ${nonce}${isCurrent ? " (the current rule)" : ""}`);
        // The receipt, for the newest execution only (SPEC 8.3 draft 35), with the same title.
        const titled = got.receipts.find((r) => r.href === t.href);
        if (!titled) { if (t === newest) fail(w2, `no receipt for the newest execution; expected the title "${t.title}"`); }
        else {
          if (titled.title !== t.title) fail(w2, `receipt title "${titled.title}", expected "${t.title}" (from its log)`);
          else pass(w2, `receipt title "${titled.title}"`);
          const [b, a] = t.buffers.split(" → ");
          if (titled.vals[0] !== b || titled.vals[1] !== a) fail(w2, `receipt buffers ${titled.vals.join(" → ")}, expected ${t.buffers}`);
          else pass(w2, `receipt buffers ${titled.vals.join(" → ")}`);
          if (titled.time !== t.time || titled.href !== t.href) fail(w2, `receipt link/time ${titled.href} ${titled.time}`);
          else pass(w2, `receipt link and time ${titled.time}`);
          const pr = titled.pairs;
          // H127 (SPEC 8.3 draft 36), H23 ledger: the row is "Position (recorded)" (was "Position"); the expected value is the same.
          if (titled.tag !== row.tag) fail(w2, `receipt tag ${JSON.stringify(titled.tag)}, its log row's ${JSON.stringify(row.tag)} (H124)`);
          else pass(w2, `receipt tag ${JSON.stringify(titled.tag)}, as its log row`);
          for (const [k, want] of [["Actual fill / signed range", t.fill], ["Position (recorded)", t.position]]) {
            if (want === null) { notRun.push(`${w2}: receipt "${k}" not checked, the arming is outside the window (${JSON.stringify(pr[k])})`); continue; }
            if (pr[k] !== want) fail(w2, `receipt "${k}" ${JSON.stringify(pr[k])}, expected ${JSON.stringify(want)}`);
            else pass(w2, `receipt "${k}" ${pr[k]}`);
          }
          // Dollar rows: the shown values must be the logged values at the precision shown (whole dollars or cents).
          for (const [k, key] of [["Effective collateral (recorded)", "ec"], ["Maintenance margin (recorded)", "mm"], ["Dollar buffer (recorded)", "buf"]]) {
            const shown = (pr[k] ?? "").split(" → ").map((x) => x.replace(/[$,]/g, "").replace("−", "-"));
            const vals = t.dollars[key];
            const ok = shown.length === 2 && shown.every((x, i) => { const dp = (x.split(".")[1] ?? "").length; return x !== "" && Math.abs(Number(x) - vals[i]) <= 0.5 * 10 ** -dp + 1e-9; });
            const logged = vals.map((v) => `$${v.toFixed(6)}`).join(" → ");
            if (!ok) fail(w2, `receipt "${k}" ${JSON.stringify(pr[k])}, logged ${logged}`);
            else pass(w2, `receipt "${k}" ${pr[k]} (logged ${logged})`);
          }
        }
      }
      // H119: every dollar value on the page below $100 shows cents (exactly two decimals).
      const dollars = [...main.matchAll(/(−|-)?\$([\d,]+(?:\.\d+)?)/g)].map((x) => ({ s: x[0], v: Number(x[2].replace(/,/g, "")), dp: (x[2].split(".")[1] ?? "").length }));
      const wrong = dollars.filter((d) => Math.round(d.v * 100) < 10000 && d.dp !== 2);
      if (wrong.length) fail(where, `dollar values below $100 without cents: ${wrong.map((d) => d.s).join(", ")}`);
      else pass(where, `${dollars.length} dollar values, those below $100 with cents: ${dollars.filter((d) => d.dp === 2).map((d) => d.s).join(", ") || "none"}`);
      // H126: a row comparing two dollar values shows both with the same number of decimals.
      for (const r of got.receipts) for (const [k, v] of Object.entries(r.pairs)) {
        const sides = (v ?? "").split(" → ");
        if (sides.length !== 2 || !sides.every((x) => x.includes("$"))) continue;
        const dp = sides.map((x) => (x.split(".")[1] ?? "").length);
        if (dp[0] !== dp[1]) fail(where, `"${k}" ${v}: the two values have ${dp[0]} and ${dp[1]} decimals`);
        else pass(where, `"${k}" ${v}: same precision`);
      }
      // H128: tags flush with the lines of their entry.
      for (const o of got.tagOffsets) {
        if (Math.abs(o.dx) > 1) fail(where, `tag "${o.tag}" starts ${o.dx} px from its title`);
        else pass(where, `tag "${o.tag}" flush with its title (${o.dx} px)`);
      }
      // H120: Phoenix's risk tier as words with its source, against the raw trader/state answer the page itself read.
      const stateAnswers = (await readFile(LOG, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((o) => o.phoenix?.includes("/v1/trader/state/"));
      // The trader account of subaccount 0 (the page's account): snapshot.subaccounts[0].margin.riskTier.
      const apiTier = stateAnswers.length ? JSON.parse(stateAnswers.at(-1).answer)?.snapshot?.subaccounts?.[0]?.margin?.riskTier ?? null : null;
      if (!apiTier) notRun.push(`${where}: no riskTier in the page's trader/state answer; H120 not checked`);
      else {
        // The API spells the tier in camelCase ("atRisk"), Hawkeye, the page's source, in snake_case ("at_risk").
        const words = apiTier.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
        const want = `Phoenix risk tier: ${words}.`;
        if (!got.snapshot?.includes(want)) fail(where, `snapshot ${JSON.stringify(got.snapshot)}, expected it to contain ${JSON.stringify(want)} (API riskTier "${apiTier}")`);
        else pass(where, `"${want}" (API riskTier "${apiTier}")`);
        if (/Risk tier|_/.test(got.snapshot ?? "")) fail(where, `the snapshot still shows the raw form: ${JSON.stringify(got.snapshot)}`);
      }
      // H32, Nachtrag 43 (was H121/H25: "Executed once" and, beside the receipt, the sentence on the used-up rule):
      // the rule account is closed, so the Rule line reads "None", the panel "No rule armed" with its way to the rule
      // page ("Protect with a rule": the program is deployed, the account can be armed), the used-up sentence stands
      // nowhere, and the receipt is the one of an earlier rule.
      const USED_UP = "The rule is used up. To stay protected, arm a new rule.";
      const ruleLineGot = got.statuslines.find((l) => l.label === "Rule");
      if (ruleLineGot?.value !== "None" || ruleLineGot?.hint) fail(where, `the Rule line is ${JSON.stringify(ruleLineGot)}, expected "None" without a hint`);
      else pass(where, "Rule line: None");
      if (got.noRule.title !== "No rule armed" || got.noRule.text !== "There is no Breaker rule for this account on chain." || got.noRule.button !== "Protect with a rule")
        fail(where, `the rule panel is ${JSON.stringify(got.noRule)}, expected "No rule armed", "There is no Breaker rule for this account on chain." and "Protect with a rule"`);
      else pass(where, `"No rule armed" with "${got.noRule.button}"`);
      if (main.includes(USED_UP) || got.usedUp.text) fail(where, `"${USED_UP}" stands on the page; the account has no rule`);
      else pass(where, "no sentence on a used-up rule");
      const caption = got.receipts[0]?.caption;
      if (caption !== "Execution receipt, earlier rule") fail(where, `the receipt is headed ${JSON.stringify(caption)}, expected "Execution receipt, earlier rule"`);
      else pass(where, `the receipt is headed "${caption}"`);
      // Newest first: the page's linked rows in the order of the chain (by slot, newest first).
      const pageOrder = got.events.map((e) => e.href?.split("/").pop()).filter(Boolean);
      const chainOrder = expected.order.filter((s) => pageOrder.includes(s));
      if (JSON.stringify(pageOrder) !== JSON.stringify(chainOrder)) fail(where, `the log is not newest first: ${pageOrder.map((s) => s.slice(0, 4)).join(",")} vs ${chainOrder.map((s) => s.slice(0, 4)).join(",")}`);
      else pass(where, `newest first (${pageOrder.length} rows, by slot)`);
      if (errors.length) fail(where, `page errors: ${errors.join(" | ")}`);
      await ctx.close();
    }
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out, null, 1));
for (const p of passes) console.log(`ok   ${p}`);
for (const n of notRun) console.log(`NOT RUN ${n}`);
for (const f of failures) console.log(`FAIL ${f}`);
const bad = failures.length;
console.log(bad ? `FAIL ${failures.length} checks` : notRun.length ? `PASS with ${notRun.length} not run` : "PASS activity checks");
process.exit(bad ? 1 : notRun.length ? 3 : 0);
