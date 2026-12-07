// What this checks: every element id appears once, on all pages, with the sample and with a loaded account. Reads mainnet; sends nothing.
//
// H139 (Auftrag H32, Nachtrag 42 Befund 2): every id in the document once, on all pages, with the sample and with a
// loaded account, in a browser. Read only, as armed-check.mjs: a measurement build served locally (its RPC
// http://127.0.0.1:9); the page's RPC requests go to Solana's public RPC (reading methods only), its Phoenix API
// requests to the Phoenix API (one at a time, 1.1 s apart); any other request fails the run. No wallet, nothing is
// signed or sent; no key; no env file. Every request and its raw answer is one line of <out>/ids-check.jsonl.
//
// For the sample (1440x900 and 390x844) and the owner's demo account Cy2k…YETU (1440x900), on the Account page, the
// comparison (the sample only: a loaded account has none, main.ts sends #compare to the Account page), the rule page
// and the activity page, the ids of all elements, hidden ones and the closed windows' content included, are counted:
//   - as the page stands;
//   - with the window "How it works" open: it is named by its own title (aria-labelledby names an id that is unique
//     and inside the window, text "How it works"), and focus is on that title;
//   - after it is closed again;
//   - with the window "Load your account" open, and after it is closed.
// Every duplicate id is named, not only "howtitle".
//
// Usage: node ids-check.mjs <dist> <out dir>
import { createServer } from "node:http";
import { readFile, mkdir, appendFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { homedir } from "node:os";

const [dist, outDir] = process.argv.slice(2);
if (!dist || !outDir) {
  console.error("usage: node ids-check.mjs <dist> <out dir>");
  process.exit(2);
}
await mkdir(outDir, { recursive: true });
const LOG = join(outDir, "ids-check.jsonl");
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

const failures = [];
const passes = [];
const notRun = [];
const fail = (where, what) => failures.push(`${where}: ${what}`);
const pass = (where, what) => passes.push(`${where}: ${what}`);
let phoenixChain = Promise.resolve();
let rpcChain = Promise.resolve();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
      // One at a time, 1.1 s apart (the page asks for every transaction of the rule at once; the public RPC answers 429).
      const mine = rpcChain.then(async () => { const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body }); const text = await r.text(); await sleep(1100); return { status: r.status, text }; });
      rpcChain = mine.catch(() => {});
      const { status, text } = await mine;
      const r = { status };
      await log({ where, rpc: methods, request: JSON.parse(body), status: r.status, answer: text });
      if (r.status !== 200) notRun.push(`${where}: RPC answered ${r.status} to ${methods.join(",")}`);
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
      if (status !== 200) notRun.push(`${where}: Phoenix API answered ${status} to ${u}`);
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

/** Every id in the document that stands on more than one element, with how often. */
const duplicates = (page) =>
  page.evaluate(() => {
    const n = new Map();
    for (const e of document.querySelectorAll("[id]")) n.set(e.id, (n.get(e.id) ?? 0) + 1);
    return { count: n.size, dupes: [...n].filter(([, k]) => k > 1).map(([id, k]) => `${id} ×${k}`) };
  });
async function countIds(page, where) {
  const { count, dupes } = await duplicates(page);
  if (dupes.length) fail(where, `duplicate ids: ${dupes.join(", ")}`);
  else pass(where, `${count} ids, each once`);
}
async function waitFor(page, fn, ms) {
  for (let t = 0; t < ms; t += 500) {
    if (await page.evaluate(fn).catch(() => false)) return true;
    await page.waitForTimeout(500);
  }
  return false;
}
const visible = (page, sel) => page.locator(`${sel} >> visible=true`).first();

async function windows(page, where) {
  // "How it works": open, its name and focus, closed again.
  const how = visible(page, "[data-howitworks]");
  if (!(await how.count())) return fail(where, 'no visible way to "How it works"');
  await how.click();
  await page.waitForTimeout(600);
  const open = await page.evaluate(() => {
    const d = document.getElementById("howdialog");
    const ref = d?.getAttribute("aria-labelledby") ?? "";
    const named = document.querySelectorAll(`[id="${CSS.escape(ref)}"]`);
    const t = named[0];
    return { open: !!d?.open, ref, named: named.length, inside: !!t && d.contains(t), text: t?.textContent.trim() ?? null, focus: document.activeElement?.id ?? null, focusInside: !!d && d.contains(document.activeElement) };
  });
  if (!open.open) fail(`${where} "How it works" open`, "the window did not open");
  else if (open.named !== 1 || !open.inside || open.text !== "How it works")
    fail(`${where} "How it works" open`, `aria-labelledby="${open.ref}" names ${open.named} element(s), inside the window: ${open.inside}, text ${JSON.stringify(open.text)}`);
  else pass(`${where} "How it works" open`, `named by its own title "${open.text}" (id ${open.ref}, once)`);
  if (open.open && !(open.focus === open.ref && open.focusInside)) fail(`${where} "How it works" open`, `focus on ${JSON.stringify(open.focus)} (inside the window: ${open.focusInside}), expected its title`);
  else if (open.open) pass(`${where} "How it works" open`, "focus on its title");
  await countIds(page, `${where} "How it works" open`);
  await page.locator("#howclose").click().catch(() => page.keyboard.press("Escape"));
  await page.waitForTimeout(400);
  await countIds(page, `${where} "How it works" closed again`);
  // "Load your account": open and closed again.
  const load = visible(page, "#navopenaccount, #openaccount, [data-openaccount]");
  if (!(await load.count())) return pass(where, 'no visible "Load your account" on this page');
  await load.click();
  await page.waitForTimeout(600);
  const dlg = await page.evaluate(() => !!document.getElementById("dialog")?.open);
  if (!dlg) fail(`${where} "Load your account"`, "the window did not open");
  await countIds(page, `${where} "Load your account" open`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await countIds(page, `${where} "Load your account" closed again`);
}

const browser = await pw.chromium.launch();
try {
  for (const [kind, w, h, touch] of [["sample", 1440, 900, false], ["sample", 390, 844, true], ["loaded", 1440, 900, false]]) {
    const where0 = `${kind} ${w}x${h}`;
    const { ctx, page, errors } = await context(browser, where0, w, h, touch);
    await page.goto(kind === "sample" ? `${base}#stress` : `${base}?account=${WALLET}#stress`);
    const ready = await waitFor(page, () => !!document.querySelector("#main h1") && !document.querySelector("#main .loading[aria-busy]"), 90000);
    if (!ready) { notRun.push(`${where0}: the Account page did not finish loading`); await ctx.close(); continue; }
    await page.waitForTimeout(kind === "loaded" ? 4000 : 800);
    const pages = kind === "sample" ? ["stress", "compare", "rule", "activity"] : ["stress", "rule", "activity"];
    for (const p of pages) {
      const where = `${where0} ${p}`;
      if (p !== "stress") {
        const way = p === "compare" ? visible(page, '[data-nav="compare"]') : visible(page, `button.tab[data-nav="${p}"]`);
        if (!(await way.count())) { fail(where, `no visible way to the page "${p}"`); continue; }
        await way.click();
        await page.waitForTimeout(800);
        if (kind === "loaded" && p === "activity") await waitFor(page, () => !/Reading/.test(document.querySelector("#main")?.innerText ?? ""), 60000);
      }
      const shown = await page.evaluate(() => location.hash);
      // H161 (SPEC 8c "Address and page"): the account page's own address has no hash; "#stress" names no page and is
      // replaced by it.
      const want = p === "stress" ? "" : `#${p}`;
      if (shown !== want) { fail(where, `the page is ${JSON.stringify(shown)}, expected ${JSON.stringify(want)}; not counted`); continue; }
      pass(where, `page ${shown}`);
      await countIds(page, where);
      await windows(page, where);
    }
    if (kind === "loaded") pass(`${where0} compare`, "not offered for a loaded account (main.ts sends #compare to the Account page); not counted");
    if (errors.length) fail(where0, `page errors: ${errors.join(" | ")}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
for (const p of passes) console.log(`ok   ${p}`);
for (const n of notRun) console.log(`NOT RUN ${n}`);
for (const f of failures) console.log(`FAIL ${f}`);
console.log(failures.length ? `FAIL ${failures.length} checks` : notRun.length ? `PASS with ${notRun.length} not run` : "PASS id checks");
process.exit(failures.length ? 1 : notRun.length ? 3 : 0);
