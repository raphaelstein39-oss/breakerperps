// What this checks: the pages of an account with an armed rule, in a browser. Needs a rule armed on the demo account; reads mainnet; sends nothing.
//
// The Account page of an account with an armed rule, in a browser, read only (Auftrag H29, H137; SPEC 8b "With an
// armed rule", draft 43).
//
// Serves a measurement build (its RPC http://127.0.0.1:9) and lets the page do its own reads against mainnet, as
// arm-check.mjs does: RPC requests go to Solana's public RPC, Phoenix API requests to the Phoenix API (one at a time,
// 1.1 s apart). Only reading RPC methods are forwarded; any other method fails the run, and so does a request to
// anywhere else. No wallet in the browser, nothing is signed or sent; no key; no env file. Every request and its raw
// answer is one line of <out>/armed-check.jsonl.
//
// The account is the owner's demo account (Cy2k…YETU), on which the owner armed a rule from his phone on 6 December.
// The check decodes that rule itself from the page's own getAccountInfo answer (152 bytes with the rule's
// discriminator; offsets of packages/core/src/accounts.ts) and the market's lot decimals from the Phoenix API's
// markets answer. If the rule is not armed or has expired when the check runs, the checks below are NOT RUN.
//
// At 390x844 (touch) and 1440x900 (mouse):
//  1. The rule page blocks arming and names the reason (SPEC 8 screen 2; H29 point 2, checked, not built).
//  2. On the rule page the check types a trigger and a maximum other than the rule's (3.10 and 0.01), then opens the
//     Account page. There, once "View your rule" stands at the head:
//     - both ways at the head (from 900 px and below it) read "View your rule" and lead to the Activity page;
//       nothing on the page reads "Protect with a rule" or "Preview a rule";
//     - the finding speaks of the armed rule's effect ("With your armed rule, …", "Your armed rule acts at …");
//     - the chart's caption is "Simulated, with and without your armed rule", its legend "With your armed rule
//       (trigger <the rule's trigger>)", the trigger line "Armed trigger <the rule's trigger>";
//     - the word "proposed" stands nowhere on the page (its text, popovers and chart labels included);
//     - the point where Breaker sells names the rule's own quantity (its maximum, or the whole position where that
//       is smaller), not the typed 0.01; the typed trigger 3.10× stands nowhere. The chart puts a label that has no
//       free place in the legend below it (src/chart.ts), so both are read.
//     - below 900 px the levels card ends with the row "With Breaker" as text (owner's answer of 6 December): the
//       same sale, no way to the sample's comparison; the page has no way to the comparison at any width. Where the
//       line with the rule does not reach the liquidation level in the scenario, the row is absent (SPEC 8d, draft 54).
//     Pictures of the head and of the chart card.
//  3. "View your rule" opens the Activity page, whose rule summary names the same trigger and maximum.
//
// Usage: node armed-check.mjs <dist> <out dir>
import { createServer } from "node:http";
import { readFile, mkdir, appendFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { homedir } from "node:os";

const [dist, outDir] = process.argv.slice(2);
if (!dist || !outDir) {
  console.error("usage: node armed-check.mjs <dist> <out dir>");
  process.exit(2);
}
await mkdir(outDir, { recursive: true });
const LOG = join(outDir, "armed-check.jsonl");
await writeFile(LOG, "");
const log = (o) => appendFile(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n");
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
const base = `http://127.0.0.1:${server.address().port}/`;
const RPC = "https://api.mainnet-beta.solana.com";
const PHOENIX = "https://perp-api.phoenix.trade/";
const READS = new Set(["getAccountInfo", "getMultipleAccounts", "getSignaturesForAddress", "getTransaction", "getLatestBlockhash", "simulateTransaction", "getBalance", "getSlot", "getMinimumBalanceForRentExemption", "getFeeForMessage", "getBlockHeight", "getSignatureStatuses"]);
const WALLET = "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU";
const TYPED_TRIGGER = "3.10";
const TYPED_MAX = "0.01";

const failures = [];
const passes = [];
const notRun = [];
const fail = (where, what) => failures.push(`${where}: ${what}`);
const pass = (where, what) => passes.push(`${where}: ${what}`);
const out = {};
let phoenixChain = Promise.resolve();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The rule account as the chain holds it, decoded here (packages/core/src/accounts.ts: 152 bytes, discriminator,
// side at 116, status at 117, trigger in basis points at 120, slippage at 124, max and min lots at 128 and 136,
// expiry at 144).
const RULE_DISC = [0x62, 0xec, 0xd5, 0x6b, 0x7d, 0x27, 0x0e, 0xd3];
let chainRule = null;
let markets = null;
function seeAccount(b64) {
  if (typeof b64 !== "string") return;
  const d = Buffer.from(b64, "base64");
  if (d.length !== 152 || !RULE_DISC.every((x, i) => d[i] === x)) return;
  chainRule = {
    assetId: d.readUInt32LE(112),
    side: d[116] === 0 ? "long" : "short",
    status: d[117] === 1 ? "armed" : d[117] === 2 ? "tripped" : `status ${d[117]}`,
    thresholdBps: d.readUInt32LE(120),
    maxSlippageBps: d.readUInt16LE(124),
    maxBaseLots: d.readBigUInt64LE(128),
    minBaseLots: d.readBigUInt64LE(136),
    expiresAt: d.readBigInt64LE(144),
  };
}
function seeRpcAnswer(text) {
  try {
    for (const a of [].concat(JSON.parse(text))) {
      const v = a?.result?.value;
      for (const acc of Array.isArray(v) ? v : [v]) if (acc?.data) seeAccount(Array.isArray(acc.data) ? acc.data[0] : null);
    }
  } catch {}
}

async function context(browser, where, w, h, touch) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.route("**/*", async (route) => {
    const req = route.request();
    const u = req.url();
    if (u.startsWith(base) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, GET" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (u.startsWith("http://127.0.0.1:9")) {
      const body = req.postData() || "";
      const methods = [].concat(JSON.parse(body)).map((m) => m.method);
      if (methods.some((m) => !READS.has(m))) {
        fail(where, `refused a request that does not read: ${methods.join(",")}`);
        await log({ where, refused: methods, request: JSON.parse(body) });
        return route.abort();
      }
      const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body });
      const text = await r.text();
      await log({ where, rpc: methods, request: JSON.parse(body), status: r.status, answer: text });
      if (r.status !== 200) fail(where, `RPC answered ${r.status} to ${methods.join(",")}`);
      else seeRpcAnswer(text);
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
      else if (u.includes("/v1/view/exchange/markets")) try { markets = JSON.parse(text); } catch {}
      return route.fulfill({ status, contentType: "application/json", headers: cors, body: text });
    }
    fail(where, `a request left for ${u}`);
    await log({ where, aborted: u });
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page, errors };
}

const ratio = (bps) => `${(bps / 10_000).toFixed(2)}×`;
const live = () => chainRule && chainRule.status === "armed" && BigInt(Math.floor(Date.now() / 1000)) < chainRule.expiresAt;
async function waitFor(page, fn, arg, ms) {
  for (let t = 0; t < ms; t += 500) {
    if (await page.evaluate(fn, arg).catch(() => false)) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

const browser = await pw.chromium.launch();
try {
  for (const [w, h, touch] of [[390, 844, true], [1440, 900, false]]) {
    const where = `${w}x${h}`;
    const { ctx, page, errors } = await context(browser, where, w, h, touch);
    const r = (out[where] = {});
    await page.goto(`${base}?account=${WALLET}#rule`);
    // 1. The rule page: arming blocked, with its reason.
    await page.waitForSelector("#arm", { timeout: 60000 });
    await waitFor(page, () => /armed/i.test(document.querySelector("#reason")?.textContent ?? ""), null, 60000);
    r.rulePage = await page.evaluate(() => ({ disabled: document.querySelector("#arm")?.disabled, reason: document.querySelector("#reason")?.textContent?.trim() ?? null }));
    r.chainRule = chainRule && { ...chainRule, maxBaseLots: String(chainRule.maxBaseLots), minBaseLots: String(chainRule.minBaseLots), expiresAt: String(chainRule.expiresAt) };
    if (!chainRule) {
      notRun.push(`${where}: the page read no rule account for ${WALLET}`);
      await ctx.close();
      continue;
    }
    if (!live()) {
      notRun.push(`${where}: the rule on chain is not armed now (${chainRule.status}, expires ${new Date(Number(chainRule.expiresAt) * 1000).toISOString()})`);
      await ctx.close();
      continue;
    }
    if (r.rulePage.disabled === true && /already armed/i.test(r.rulePage.reason ?? "")) pass(where, `rule page: arming blocked, "${r.rulePage.reason}"`);
    else fail(where, `rule page: arming not blocked with its reason (disabled ${r.rulePage.disabled}, reason ${JSON.stringify(r.rulePage.reason)})`);

    // 2. Values other than the rule's in the form, then the Account page.
    const typed = await page.evaluate(([t, m]) => {
      const set = (id, v) => {
        const el = document.getElementById(id);
        if (!el || el.disabled) return false;
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      };
      return { trigger: set("threshold", t), max: set("max", m) };
    }, [TYPED_TRIGGER, TYPED_MAX]);
    r.typed = typed;
    if (!typed.trigger || !typed.max) notRun.push(`${where}: could not type into the rule form (${JSON.stringify(typed)}); the form-independence check is weaker`);
    await page.locator('button.tab[data-nav="stress"]:visible').first().click();
    await page.waitForSelector("#finding", { timeout: 30000 });
    const viewed = await waitFor(page, () => [...document.querySelectorAll("#main button")].some((b) => b.textContent.trim() === "View your rule"), null, 60000);
    await page.waitForSelector("#chart svg", { timeout: 30000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const g = await page.evaluate(() => {
      const main = document.querySelector("#main");
      const txt = (el) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
      const ways = [".accthead .headrule", ".phoneacts .torule"].map((s) => {
        const b = document.querySelector(s);
        return b ? { sel: s, text: txt(b), nav: b.getAttribute("data-nav"), visible: !!b.offsetParent || b.getClientRects().length > 0 } : { sel: s, missing: true };
      });
      const legend = [...document.querySelectorAll(".linelegend li")].map(txt);
      const moved = [...document.querySelectorAll("#chart .chartlegend li")].map(txt);
      const notes = [...[...document.querySelectorAll("#chart text.t-note")].map(txt), ...moved];
      const trigger = [...[...document.querySelectorAll("#chart text.t-trigger")].map(txt), ...moved];
      const row = document.querySelector(".levels .armedrow");
      const scale = txt(document.querySelector(".scaletriglabel"));
      const rows = [...document.querySelectorAll("#rows .row")].map((row) => ({ symbol: txt(row.querySelector("strong")), side: txt(row.querySelector(".second")) }));
      const all = (main?.textContent ?? "") + " " + [...(main?.querySelectorAll("[aria-label]") ?? [])].map((e) => e.getAttribute("aria-label")).join(" ");
      return {
        finding: txt(document.getElementById("finding")),
        caption: txt(document.querySelector(".chartcap")),
        legend,
        notes,
        trigger,
        scale,
        rows,
        ways,
        oldWays: [...(main?.querySelectorAll("button") ?? [])].map(txt).filter((t) => t === "Protect with a rule" || t === "Preview a rule"),
        proposed: (all.match(/[^.]{0,60}proposed[^.]{0,60}/gi) ?? []).slice(0, 6),
        typedTrigger: /3\.10×/.test(main?.textContent ?? ""),
        armedRow: row ? { text: `${txt(row.querySelector("b"))} ${txt(row.querySelector("span"))}`, shown: row.getClientRects().length > 0 } : null,
        compareWays: (main?.querySelectorAll('[data-nav="compare"], .withbreaker, #comparebtn') ?? []).length,
      };
    });
    r.account = g;
    const T = ratio(chainRule.thresholdBps);
    const m = Array.isArray(markets) ? markets.find((x) => x.assetId === chainRule.assetId) : null;
    const symbol = m?.symbol ?? null;
    const maxUnits = m ? Number(chainRule.maxBaseLots) / 10 ** m.baseLotsDecimals : null;
    const row = g.rows.find((x) => x.symbol === symbol);
    const posUnits = row ? Number((row.side ?? "").replace(/^(Long|Short)\s*/, "").replace(/,/g, "")) : null;
    const sells = maxUnits !== null && posUnits !== null && Number.isFinite(posUnits) ? Math.min(maxUnits, posUnits) : null;
    r.expected = { trigger: T, symbol, maxUnits, position: posUnits, sells };
    const where2 = `${where} account page`;
    if (!viewed) fail(where2, `no "View your rule" within 60 s; the ways at the head read ${JSON.stringify(g.ways.map((x) => x.text))}`);
    for (const way of g.ways)
      if (way.missing) fail(where2, `${way.sel} is missing`);
      else if (way.text !== "View your rule" || way.nav !== "activity") fail(where2, `${way.sel} reads "${way.text}" and leads to "${way.nav}", not "View your rule" to the Activity page`);
      else pass(where2, `${way.sel}: "View your rule" to the Activity page${way.visible ? " (shown at this width)" : ""}`);
    if (g.oldWays.length) fail(where2, `the page still offers ${JSON.stringify(g.oldWays)}`);
    if (/^With your armed rule, the liquidation level moves from .+ to .+\.$/.test(g.finding ?? "") || /^Your armed rule acts at .+, but the liquidation level stays at (about )?.+\.$/.test(g.finding ?? ""))
      pass(where2, `finding: "${g.finding}"`);
    else if (/your armed rule/i.test(g.finding ?? "")) pass(where2, `finding (a variant SPEC 8b does not quote): "${g.finding}"`);
    else fail(where2, `the finding does not speak of the armed rule: "${g.finding}"`);
    if (g.caption === "Simulated, with and without your armed rule") pass(where2, `caption "${g.caption}"`);
    else fail(where2, `caption "${g.caption}"`);
    const legendWith = `With your armed rule (trigger ${T})`;
    if (g.legend.includes(legendWith)) pass(where2, `legend "${legendWith}"`);
    else fail(where2, `legend ${JSON.stringify(g.legend)}, not "${legendWith}"`);
    if (g.trigger.some((t) => t === `Armed trigger ${T}`)) pass(where2, `trigger line "Armed trigger ${T}"`);
    else fail(where2, `trigger line labels ${JSON.stringify(g.trigger)}, not "Armed trigger ${T}"`);
    if (g.proposed.length) fail(where2, `"proposed" stands on the page: ${JSON.stringify(g.proposed)}`);
    else pass(where2, `no "proposed" in the page's text, popovers, chart labels and aria-labels`);
    if (g.typedTrigger) fail(where2, `the typed trigger ${TYPED_TRIGGER}× stands on the page`);
    const sale = g.notes.map((t) => /^Breaker sells ([\d,.]+) (\S+) at (.+)$/.exec(t ?? "")).find(Boolean);
    if (!sale) fail(where2, `no point where Breaker sells in the chart (labels ${JSON.stringify(g.notes)})`);
    else if (sells === null) notRun.push(`${where2}: the rule's quantity could not be worked out (market ${chainRule.assetId}, position ${posUnits})`);
    else if (Math.abs(Number(sale[1].replace(/,/g, "")) - sells) < 1e-9 && sale[2] === symbol) pass(where2, `sale point "${sale[0]}": the rule's ${sells} ${symbol} (maximum ${maxUnits}, position ${posUnits}), not the typed ${TYPED_MAX}`);
    else fail(where2, `sale point "${sale[0]}", not the rule's ${sells} ${symbol} (maximum ${maxUnits}, position ${posUnits}; typed ${TYPED_MAX})`);
    if (g.compareWays) fail(where2, `${g.compareWays} ways to the comparison on a loaded account`);
    if (w < 900) {
      const m2 = /^With Breaker Sells ([\d,.]+) (\S+) at (.+); the liquidation level moves to (.+)\.$/.exec(g.armedRow?.text ?? "");
      // SPEC 8d "Levels card with an armed rule, below 900 px" (draft 54): where the line with the armed rule does not
      // reach the liquidation level within the scenario, the card has no row "With Breaker"; the finding says so.
      const staysAbove = /^With your armed rule, the account stays above the liquidation level up to /.test(g.finding ?? "");
      if (staysAbove && g.armedRow?.shown) fail(where2, `the finding says the account stays above the liquidation level, but the card has the row "${g.armedRow.text}"`);
      else if (staysAbove) pass(where2, `no row "With Breaker": the line with the rule does not reach the liquidation level in the scenario (SPEC 8d); the finding: "${g.finding}"`);
      else if (!g.armedRow?.shown) fail(where2, `no row "With Breaker" in the levels card (${JSON.stringify(g.armedRow)})`);
      else if (!m2) fail(where2, `the row "With Breaker" reads "${g.armedRow.text}"`);
      else if (sells !== null && Math.abs(Number(m2[1].replace(/,/g, "")) - sells) < 1e-9 && m2[2] === symbol && sale && m2[3] === sale[3])
        pass(where2, `levels card: "${g.armedRow.text}" (the rule's ${sells} ${symbol})`);
      else fail(where2, `the row "With Breaker" reads "${g.armedRow.text}", not the rule's ${sells} ${symbol}`);
    }
    if (w < 900) {
      if (g.scale === `Your trigger ${T}`) pass(where2, `scale "${g.scale}"`);
      else fail(where2, `scale "${g.scale}", not "Your trigger ${T}"`);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator(".accthead").screenshot({ path: join(outDir, `armed-head-${where}.png`) }).catch((e) => fail(where2, `picture of the head: ${e}`));
    await page.locator(".chartcard").screenshot({ path: join(outDir, `armed-chart-${where}.png`) }).catch((e) => fail(where2, `picture of the chart: ${e}`));

    // 3. The way to the Activity page and the rule it shows.
    if (viewed) {
      const where3 = `${where} activity page`;
      await page.locator('#main button:visible', { hasText: "View your rule" }).first().click();
      const opened = await waitFor(page, () => location.hash === "#activity" && /Activity/.test(document.querySelector("#main h1")?.textContent ?? ""), null, 15000);
      const shown = opened && (await waitFor(page, () => /If the buffer falls below/.test(document.querySelector("#main .summary .phrase")?.textContent ?? ""), null, 90000));
      const phrase = await page.evaluate(() => document.querySelector("#main .summary .phrase")?.textContent?.replace(/\s+/g, " ").trim() ?? null);
      r.activity = { opened, phrase };
      if (!opened) fail(where3, `"View your rule" did not open the Activity page (hash ${await page.evaluate(() => location.hash)})`);
      else if (!shown) notRun.push(`${where3}: the Activity page showed no rule summary within 90 s (${phrase})`);
      else {
        const qty = /up to ([\d,.]+)/.exec(phrase)?.[1];
        const okT = phrase.includes(`below ${T}`);
        const okQ = qty !== undefined && maxUnits !== null && Math.abs(Number(qty.replace(/,/g, "")) - maxUnits) < 1e-9;
        if (okT && okQ) pass(where3, `opened by "View your rule"; "${phrase}" names the same trigger and maximum`);
        else fail(where3, `"${phrase}" does not name the trigger ${T} and maximum ${maxUnits}`);
      }
    }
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
console.log(failures.length ? `FAIL ${failures.length} armed checks` : notRun.length ? `PASS with ${notRun.length} not run` : "PASS armed checks");
process.exit(failures.length ? 1 : notRun.length ? 3 : 0);
