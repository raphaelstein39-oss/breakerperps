// What this checks: the layout of every view at 1260, 390 and 320 px wide: sideways scrolling, touch target sizes, text sizes, keyboard focus. Local build only.
//
// Layout checks in a real headless Chromium (SPEC.md section 8, design
// handoff "Mobile Zielzustand" and "Abnahme"). Serves a built app/dist,
// opens every view at 1260x900, 390x844 and 320x640 and fails (exit 1) when:
//   - the page scrolls sideways (also with one long error text),
//   - on a phone: the bottom navigation is not fixed at the bottom with text
//     and icon, a button/input/select/summary is lower than 44 px, input text
//     is below 16 px, chart text renders below 11 px,
//   - at 390x844 the comparison does not show its headline, its step row and the
//     chosen step's line without scrolling (REPORT-H6),
//   - a keyboard pass does not reach the comparison and the slider with a
//     visible focus ring.
// Screenshots go to the folder given as the second argument.
//
// Live activity (SPEC 8.3, review H1 to H3, H7): if the dist holds
// measure/live-activity.html, the activity page for a real account is
// rendered from the recorded trip (a fixture, see that page) in five states
// and checked the same way, with screenshots <width>-live-<state>.png.
//
// Usage: node app/scripts/measure-layout.mjs <dist dir> <screens dir>
// Build the dist with the measurement config (it reads no env file and adds
// the fixture page) and a placeholder RPC, so no real RPC URL is bundled and
// the page makes no request outside the app (any such request fails the run):
//   cd app && VITE_RPC_URL=http://127.0.0.1:9 bunx vite build --config measure/vite.config.ts --outDir /tmp/breaker-dist --emptyOutDir
//   node scripts/measure-layout.mjs /tmp/breaker-dist /tmp/breaker-screens
// playwright-core comes from PLAYWRIGHT_CORE (path to its index.mjs), by
// default ~/breaker-tools/node_modules/playwright-core (1.49.1, Chromium 1148).

import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { homedir } from "node:os";

const [dist, screens] = process.argv.slice(2);
if (!dist || !screens) {
  console.error("usage: node measure-layout.mjs <dist dir> <screens dir>");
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
const fail = (where, what) => failures.push(`${where}: ${what}`);
const external = [];

// 1024, 1440 and 1920 (review H10): every page, the hero checks and the
// account fixture; the flows, the keyboard pass and the live activity run at
// the first three widths.
const VIEWPORTS = [
  { name: "1260", width: 1260, height: 900 },
  { name: "390", width: 390, height: 844 },
  { name: "320", width: 320, height: 640 },
  { name: "1024", width: 1024, height: 768, extra: true },
  { name: "1440", width: 1440, height: 900, extra: true },
  { name: "1920", width: 1920, height: 1080, extra: true },
  // REPORT-H5: the two-column threshold and a wide screen (content stays at 1720 px).
  { name: "1200", width: 1200, height: 900, extra: true },
  { name: "2560", width: 2560, height: 1440, extra: true },
  // REPORT-H10 task 1 (H50): either side of the 700 px value size and the 901 px two-column rule page.
  { name: "699", width: 699, height: 900, extra: true },
  { name: "700", width: 700, height: 900, extra: true },
  { name: "900", width: 900, height: 900, extra: true },
  { name: "901", width: 901, height: 900, extra: true },
];
const PAGES = [
  { name: "stress", hash: "" },
  { name: "compare", hash: "#compare" },
  { name: "rule", hash: "#rule" },
  { name: "activity", hash: "#activity" },
];

/** The rule screen (SPEC 8.2, review H11 to H14). Returns failures. */
async function ruleScreenChecks(page, vp) {
  return page.evaluate((w) => {
    const out = [];
    // H25 ledger (SPEC 8b "Rule page", replaces the panels "Execution limits", "Consequence", "Limits enforced by
    // Breaker", "Permission", "Deployment" of screen 2): the dark area, the form card, the cards "After a sale" and
    // "Worst accepted fill", "What you sign" (on the page from 900 px, a row below), the bar with reason and buttons.
    const box = (sel, name) => {
      const el = document.querySelector(sel);
      const r = el && el.offsetParent !== null ? el.getBoundingClientRect() : null;
      if (!r) out.push(`no visible ${name}`);
      return r;
    };
    const h1 = document.querySelector("main h1")?.textContent.trim();
    if (h1 !== "Your rule") out.push(`the title is ${JSON.stringify(h1)}, not "Your rule"`);
    const sum = box("main .rulesum", "dark area"), exec = box("#ruleform", "form");
    const after = box("main .aftersale", 'card "After a sale"'), worst = box("main .worstcard", 'card "Worst accepted fill"');
    const sign = w >= 900 ? box("main .whatsign", '"What you sign"') : box("#whatyousign", 'row "What you sign"');
    if (w >= 900 && document.querySelector("#whatyousign")?.offsetParent) out.push('the row "What you sign" shows beside the block from 900 px');
    if (w < 900 && document.querySelector("main .whatsign")?.offsetParent) out.push('"What you sign" stands on the page below 900 px (it opens as a sheet)');
    const sumText = document.querySelector("main .rulesum")?.textContent ?? "";
    if (!sumText.trim().endsWith("A rule cannot prevent liquidation in every price path.")) out.push('the dark area does not end with "A rule cannot prevent liquidation in every price path."');
    for (const want of ["Your trigger", "Now ", "Liquidation level 1.00×"]) if (!sumText.includes(want)) out.push(`the dark area's scale lacks "${want}"`);
    if ((document.querySelector("main")?.textContent ?? "").includes("An armed rule cannot prevent")) out.push('the sentence on liquidation stands twice ("An armed rule cannot prevent")');
    const steps = [...document.querySelectorAll("[data-threshold-step]")].map((b) => b.getBoundingClientRect());
    if (steps.length !== 2 || steps.some((r) => r.width < 44 || r.height < 44)) out.push("the trigger has no − and + buttons of 44 px");
    const segs = [...document.querySelectorAll("#days .segment")].map((l) => l.textContent.trim());
    if (segs.join("|") !== "1 day|3 days|7 days") out.push(`the expiry is not three segments 1 day, 3 days, 7 days: ${segs.join("|")}`);
    const reasonEl = document.querySelector("#reason"), arm = document.querySelector("#arm");
    const bar = reasonEl?.parentElement?.getBoundingClientRect();
    if (!reasonEl?.textContent || !arm || !bar) out.push("no reason line with the button");
    // Help text at the fields (H12): price limit, markets, the rest folded.
    // A field's own text plus the hints linked to it with aria-describedby.
    const labelText = (id) => {
      const el = document.getElementById(id);
      const own = (el?.closest(".field") ?? el?.closest("label"))?.textContent ?? "";
      const linked = (el?.getAttribute("aria-describedby") ?? "").split(/\s+/).map((x) => document.getElementById(x)?.textContent ?? "").join(" ");
      return own + " " + linked;
    };
    // REPORT-H11 task 3 (H56): at the field only the cap; the derivation under "About these limits".
    if (!/For [A-Z]+ the price limit can be at most \d+\.\d\d%\./.test(labelText("limit"))) out.push('the price limit cap is not at the field "Price limit"');
    if (/dollar buffer|leverage/.test(labelText("limit"))) out.push("the field \"Price limit\" carries more than the cap");
    if (!labelText("symbol").includes("can be reduced in v1")) out.push('the markets note is not at the field "Position to reduce"');
    // Review H14a and c: one position per rule, and the buffer after selling half per choosable position.
    if (!labelText("symbol").includes("One rule reduces one position, once.")) out.push('"One rule reduces one position, once." is not at the field "Position to reduce"');
    if (!/\(simulated\)/.test(document.getElementById("choices")?.textContent ?? "")) out.push("no buffer after the sale per position (simulated)");
    const about = [...document.querySelectorAll("main details")].find((d) => d.querySelector("summary")?.textContent.trim() === "About these limits");
    if (!about || !about.textContent.includes("The rule applies to whatever")) out.push('no folded "About these limits" with the rest of the help text');
    else if (!/× leverage and maintenance factor \d+% \((mainnet values, )?read from[^)]*\) and a taker fee of 0\.035% \(a fixed value in the Breaker program, not read from chain\)/.test(about.textContent)) out.push('"About these limits" does not derive the cap with leverage, maintenance factor, taker fee and read date');
    // Review H15: no field leaves a gap beside it; the H14 sentence and the per-position list run across the form.
    const fields = document.querySelector("#ruleform .fields");
    if (fields && w >= 1024) {
      const fr = fields.getBoundingClientRect();
      // Grid cells stretch to the row; the gap is between the cells' contents, so measure where each content ends.
      const inkBottom = (c) => Math.max(...[...c.querySelectorAll("*")].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => r.bottom), c.getBoundingClientRect().top);
      const items = [...fields.children].filter((c) => c.offsetParent !== null).map((c) => ({ c, r: c.getBoundingClientRect(), ink: inkBottom(c) }));
      const narrow = items.filter((x) => x.r.width < fr.width * 0.75);
      for (const a of narrow)
        for (const b of narrow)
          if (a !== b && Math.abs(a.r.top - b.r.top) < 2 && a.r.left < b.r.left && Math.abs(a.ink - b.ink) > 4) {
            const name = (x) => (x.c.querySelector("label")?.firstChild?.textContent ?? x.c.textContent).trim().slice(0, 30);
            out.push(`the field "${name(a)}" and "${name(b)}" differ in height by ${Math.round(Math.abs(a.ink - b.ink))} px, leaving a gap`);
          }
      const owner = (el) => items.find((x) => x.c.contains(el));
      const sentence = [...fields.querySelectorAll("*")].find((e) => e.children.length === 0 && e.textContent.includes("One rule reduces one position, once."));
      const list = document.getElementById("choices");
      const t = owner(document.getElementById("threshold")), sy = owner(document.getElementById("symbol")), mx = owner(document.getElementById("max"));
      for (const [what, el] of [['the sentence "One rule reduces one position"', sentence], ["the list per position", list]]) {
        const o = el && owner(el);
        if (!o) out.push(`${what} is not in the form`);
        else if (o.r.width < fr.width - 2) out.push(`${what} does not run across the form (${Math.round(o.r.width)} of ${Math.round(fr.width)} px)`);
        else if (t && sy && mx && !(o.r.top >= Math.max(t.r.bottom, sy.r.bottom) - 1 && o.r.bottom <= mx.r.top + 1)) out.push(`${what} is not between the row with Trigger and Position to reduce and the next row`);
      }
    }
    if (!exec || !sum || !after || !worst || !sign || !bar || !arm) return out;
    const near = (a, b, tol = 26) => Math.abs(a - b) <= tol;
    const btn = arm.getBoundingClientRect(), reason = reasonEl.getBoundingClientRect();
    if (!(near(after.top, worst.top, 2) && after.right <= worst.left)) out.push('"After a sale" and "Worst accepted fill" do not stand side by side');
    if (!(reason.bottom <= btn.top + 1 || reason.right <= btn.left)) out.push("the reason does not stand before the buttons");
    // H25 (SPEC 8b): two columns where they fit, a content area of about 780 px; beside the 232 px sidebar that
    // is a window of 1100 px (was 1024 px without the sidebar; ledger, REPORT-H25). Left the form and the bar;
    // right the dark area, the cards and "What you sign".
    if (w >= 1100) {
      if (!(sum.left >= exec.right && near(sum.top, exec.top, 30))) out.push("the dark area is not to the right of the form, at its top");
      if (!(after.top >= sum.bottom - 1 && near(after.left, sum.left, 2) && near(worst.right, sum.right, 2))) out.push("the cards do not stand under the dark area in the right column");
      if (!(sign.top >= worst.bottom - 1 && near(sign.left, sum.left, 2) && near(sign.right, sum.right, 2))) out.push('"What you sign" is not under the cards in the right column');
      if (!(bar.top >= exec.bottom - 1 && near(bar.left, exec.left, 20) && bar.right <= sum.left)) out.push("the reason and buttons do not stand under the form in the left column");
    } else {
      const order = [["the dark area", sum], ["the form", exec], ["the cards", after], ['"What you sign"', sign], ["the buttons", btn]];
      for (let k = 1; k < order.length; k++) if (order[k][1].top < order[k - 1][1].bottom - 1) out.push(`${order[k][0]} is not below ${order[k - 1][0]}`);
    }
    return out;
  }, vp.width);
}

/**
 * H25 ledger (SPEC 8b "Account page", replaces REPORT-H5 H20's two columns from 1200 px and H54's comparison
 * button below the finding): the Account page's parts and their order. Below 900 px one column: the head, the
 * levels card, "How Breaker works", the button to the rule page, Buffer now, Try a fall, the chart card,
 * Positions and stops. From 900 px the head with the button at its right, the chart card with "Try a fall"
 * joined below it, "How Breaker works" and (sample) the green card; from 1100 px those two stand right of the
 * chart card, starting at its top; below 1100 px one column in the same order. The sample's way to the
 * comparison is the levels card's row "With Breaker" below 900 px and the green card's link from 900 px; a
 * loaded account has neither. Returns failures.
 */
async function stressLayout(page, w) {
  return page.evaluate((w) => {
    const out = [];
    const sample = document.body.classList.contains("sample");
    const box = (sel) => {
      const e = [...document.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().height > 0);
      return e ? e.getBoundingClientRect() : null;
    };
    const noEvents = !document.querySelector("#events li");
    if (noEvents && document.querySelector("#chart svg .marker, #chart svg path.l-stop")) out.push("the events list is empty, but the chart shows events");
    const parts =
      w < 900
        ? [["the finding", "#finding"], ["the levels card", ".levels"], ["How Breaker works", ".howworks"], ["the button to the rule page", ".phoneacts .torule"], ["Buffer now", ".buffernow"], ["Try a fall", ".scenariocard"], ["the chart card", ".chartcard"], ["Positions and stops", ".stopscard"]]
        : [["the finding", "#finding"], ["the chart card", ".chartcard"], ["Try a fall", ".scenariocard"], ["How Breaker works", ".howworks"], ...(sample ? [["the green card", ".greencard"]] : []), ["Positions and stops", ".stopscard"]];
    const rects = parts.map(([name, sel]) => [name, box(sel)]);
    for (const [name, r] of rects) if (!r) out.push(`no ${name}`);
    if (w < 900 && !noEvents && !document.querySelector(".levels .level")) out.push("the levels card has no rows");
    for (const sel of [".levels", ".phoneacts", ".acct .buffernow"]) if (w >= 900 && box(sel)) out.push(`${sel} shows from 900 px`);
    for (const sel of [".headrule", ".greencard", ".samplechip", ".chartnow"]) if (w < 900 && box(sel)) out.push(`${sel} shows below 900 px`);
    if (rects.some(([, r]) => !r)) return out;
    const R = Object.fromEntries(rects);
    const below = ([an, a], [bn, b]) => (b.top >= a.bottom - 1 ? null : `${bn} is not below ${an}`);
    const chain = (list) => list.slice(1).map((x, k) => below(list[k], x)).filter(Boolean);
    if (w >= 1100) {
      const left = rects.filter(([n]) => ["the finding", "the chart card", "Try a fall", "Positions and stops"].includes(n));
      const right = rects.filter(([n]) => ["How Breaker works", "the green card"].includes(n));
      out.push(...chain(left), ...chain(right));
      if (R["How Breaker works"].left < R["the chart card"].right - 1) out.push('"How Breaker works" is not to the right of the chart card');
      if (Math.abs(R["How Breaker works"].top - R["the chart card"].top) > 1) out.push('"How Breaker works" does not start at the top of the chart card');
    } else out.push(...chain(rects));
    if (w >= 900) {
      if (Math.abs(R["Try a fall"].top - R["the chart card"].bottom) > 1) out.push('"Try a fall" is not joined to the chart card');
      const btn = box(".headrule"), f = R["the finding"];
      if (!btn) out.push("no button to the rule page in the head");
      else if (btn.left < f.left + 200 || btn.bottom < f.top || btn.top > (box("#findingline") ?? f).bottom) out.push("the button to the rule page does not stand at the right of the head");
    }
    const row = box(".levels .withbreaker"), link = box(".greencard #comparebtn");
    if (!sample && (document.querySelector(".withbreaker") || document.querySelector("#comparebtn"))) out.push("a loaded account shows a way to the comparison");
    if (sample && w < 900 && !row) out.push('no row "With Breaker" in the levels card');
    if (sample && w >= 900 && !link) out.push('no link "Compare with and without Breaker" in the green card');
    if (document.querySelector(".sideactions [data-nav=compare]")) out.push("the comparison button is still in the right column");
    // Content up to 1720 px with 56 px side padding (design/wide/README.md): from 1832 px it is exactly 1720 wide.
    const main = document.querySelector("main").getBoundingClientRect();
    // H25 (SPEC 8b): from 900 px the sidebar takes 232 px; the content keeps its 44 px margins beside it and is at
    // most 1720 px wide, so at 1920 px it is 1600 px wide.
    const wantW = Math.min(1720, w - 232 - 88);
    if (w >= 1832 && Math.abs(main.width - wantW) > 1) out.push(`the content is ${Math.round(main.width)} px wide, not ${wantW}`);
    return out;
  }, w);
}

/**
 * REPORT-H6 H33 (SPEC 8.1 draft 17, design/wide/compare-1920-outcome.png): the
 * comparison in one step. The outcome in money leads; three step buttons in
 * one row, the chosen one with aria-current="step" and a dark fill; below
 * 900 px (H68; 700 px until H12) the row shows number and name only and the chosen step's line stands
 * below it. From 1200 px the chart, the stops and the actions on the left and
 * collateral value, the sale's cost and the liquidation block on the right;
 * below that one column in the same order. Returns failures.
 */
/**
 * REPORT-H7 task 3 (H39, SPEC 8.1 draft 19): a difference in favour of the rule stands on the pale
 * green surface, a difference against it on a neutral one. The sign is the one the page shows
 * ("$486 more", "$33 less", "No difference"), which comes from the model. Returns failures.
 */
async function diffSurface(page) {
  return page.evaluate(() => {
    const out = [];
    const d = document.querySelector(".cmpcards .diff"); // H25 (SPEC 8b): the third of the three cards
    if (!d) return ["no difference block"];
    // H25 (SPEC 8b): the card's value and its line; the ⓘ's text (the note on the continuation) is not the difference.
    const t = [...d.querySelectorAll(".diffvalue, .difftext")].map((e) => e.textContent.trim()).join(" ") || d.textContent.trim();
    const green = getComputedStyle(document.documentElement).getPropertyValue("--diff-bg").trim();
    const probe = document.createElement("i");
    probe.style.color = green;
    document.body.append(probe);
    const greenRgb = getComputedStyle(probe).color;
    probe.remove();
    const bg = getComputedStyle(d).backgroundColor;
    const favour = /\bmore\b/.test(t);
    if (favour && bg !== greenRgb) out.push(`"${t}" stands on ${bg}, want the pale green ${greenRgb}`);
    if (!favour && bg === greenRgb) out.push(`"${t}" stands on the pale green surface, but it is not in favour of the rule`);
    if (!favour && (bg === "rgba(0, 0, 0, 0)" || bg === "transparent")) out.push(`"${t}" has no surface of its own`);
    return out;
  });
}

/**
 * H25 ledger (SPEC 8b "Comparison", replaces H33's headline sentence, numbered step buttons with their lines from
 * 1100 px and the 480 px right column from 1200 px): the head with the way back ("Account" from 900 px, a back
 * arrow labelled "Back to account" below) and the title "With and without a rule"; the step control as one row of
 * names, the chosen one dark, its line below; the three cards (from 900 px in one row; below that "Without a rule"
 * and "With the rule" side by side, the difference below them); the chart, the stops and the test button; "What
 * the sale cost", "How Phoenix liquidates", the sentence that the rule buys room and the way to the rule page.
 * From 1100 px the chart's column on the left and the costs on the right, both below the cards; below that one
 * column in that order. Returns failures.
 */
async function compareLayout(page, w, step) {
  return page.evaluate(([w, step]) => {
    const out = [];
    const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden";
    const h1 = document.querySelector("main h1")?.textContent.trim();
    if (h1 !== "With and without a rule") out.push(`title "${h1}"`);
    const back = document.querySelector(w >= 900 ? ".cmphead .backlink" : ".cmphead .backarrow");
    if (!vis(back)) out.push(`no way back (${w >= 900 ? "Account" : "Back to account"})`);
    else if (w >= 900 ? back.textContent.trim() !== "Account" : back.getAttribute("aria-label") !== "Back to account") out.push("the way back is not labelled as SPEC 8b says");
    else if (back.dataset.nav !== "stress") out.push("the way back does not lead to the account page");
    const steps = [...document.querySelectorAll(".steps [data-step]")];
    if (steps.length !== 3) out.push(`${steps.length} step buttons, want 3`);
    const current = steps.filter((b) => b.getAttribute("aria-current") === "step").map((b) => b.dataset.step);
    if (JSON.stringify(current) !== JSON.stringify([step])) out.push(`aria-current="step" on ${JSON.stringify(current)}, want ["${step}"]`);
    const tops = steps.map((b) => Math.round(b.getBoundingClientRect().top));
    if (new Set(tops).size !== 1) out.push(`the step buttons are not in one row (tops ${tops.join(", ")})`);
    for (const b of steps) if (b.scrollWidth > b.clientWidth + 1) out.push(`step "${b.querySelector(".stepname")?.textContent}" is wider than its button`);
    const chosen = steps.find((b) => b.dataset.step === step);
    if (chosen && getComputedStyle(chosen).backgroundColor !== "rgb(23, 39, 29)") out.push(`the chosen step's fill is ${getComputedStyle(chosen).backgroundColor}, not dark`);
    if (chosen && getComputedStyle(chosen).color === getComputedStyle(chosen).backgroundColor) out.push("the chosen step's name has the colour of its fill");
    const now = document.querySelector(".stepnow");
    for (const b of steps) if (!vis(b.querySelector(".stepname")) || vis(b.querySelector(".stepline"))) out.push("a step button does not show its name alone");
    if (!vis(now) || now.textContent.trim() !== chosen?.querySelector(".stepline")?.textContent.trim()) out.push("the chosen step's line does not stand below the row");
    const cards = [...document.querySelectorAll(".cmpcards > .card")].map((c) => [c.className, c.getBoundingClientRect()]);
    if (cards.length !== 3) out.push(`${cards.length} cards, want 3`);
    else if (w >= 900) {
      if (new Set(cards.map(([, r]) => Math.round(r.top))).size !== 1) out.push("from 900 px the three cards are not in one row");
    } else {
      if (Math.abs(cards[0][1].top - cards[1][1].top) > 1) out.push('below 900 px "Without a rule" and "With the rule" are not side by side');
      if (cards[2][1].top < cards[0][1].bottom - 1) out.push("below 900 px the difference is not below the two values");
    }
    const at = document.querySelector(".colat");
    if (!vis(at) || !/^Collateral value at SOL [−\d.]+% \(simulated\)$/.test(at.textContent.trim())) out.push(`no line "Collateral value at … (simulated)" above the cards (found "${at?.textContent.trim()}")`);
    const parts = [["the cards", ".cmpcards"], ["the chart", "#cchart"], ["the stops", ".stopsfold"], ["the test button", "#nvdatest"], ["What the sale cost", ".salecost"], ["How Phoenix liquidates", ".liqcost"], ["the sentence on room", ".roomline"], ["the way to the rule page", ".cmpside .sideactions"]];
    const rects = parts.map(([n, sel]) => [n, vis(document.querySelector(sel)) ? document.querySelector(sel).getBoundingClientRect() : null]);
    for (const [n, r] of rects) if (!r) out.push(`no ${n}`);
    if (rects.some(([, r]) => !r)) return out;
    const below = (list) => list.slice(1).map((x, k) => (x[1].top >= list[k][1].bottom - 1 ? null : `${x[0]} is not below ${list[k][0]}`)).filter(Boolean);
    if (w >= 1100) {
      const left = rects.slice(1, 4), right = rects.slice(4);
      out.push(...below([rects[0], ...left]), ...below([rects[0], ...right]));
      const leftRight = Math.max(...left.map(([, r]) => r.right));
      if (right[0][1].left < leftRight - 1) out.push("the costs are not to the right of the chart");
      if (Math.abs(right[0][1].top - document.querySelector(".cmpmain").getBoundingClientRect().top) > 1) out.push("the costs do not start beside the chart");
    } else out.push(...below(rects));
    const legend = [...document.querySelectorAll(".cmpchart .linelegend li")].map((li) => li.textContent.trim());
    if (JSON.stringify(legend) !== JSON.stringify(["With the rule", "Without a rule"])) out.push(`the chart's line legend reads ${JSON.stringify(legend)}`);
    const svgText = [...document.querySelectorAll("#cchart svg text")].map((t) => t.textContent);
    const marker = step === "start" ? "Start: SOL 0.0%" : step === "sale" ? "Sale: SOL −2.8%" : "Outcome: SOL −6.4%";
    if (!svgText.includes(marker)) out.push(`the chart has no marker label "${marker}"`);
    const nums = [...document.querySelectorAll("#cchart svg .evnum")].map((t) => t.textContent.trim()).sort().join(",");
    const listNums = [...document.querySelectorAll("#events li .evnum")].map((t) => t.textContent.trim()).sort().join(",");
    if (nums !== "1,2,3,4,5" || nums !== listNums) out.push(`chart numbers ${nums}, list numbers ${listNums}, want 1 to 5 in both`);
    const main = document.querySelector("main").getBoundingClientRect();
    // H25 (SPEC 8b): from 900 px the sidebar takes 232 px; the content keeps its 44 px margins beside it and is at
    // most 1720 px wide, so at 1920 px it is 1600 px wide.
    const wantW = Math.min(1720, w - 232 - 88);
    if (w >= 1832 && Math.abs(main.width - wantW) > 1) out.push(`the content is ${Math.round(main.width)} px wide, not ${wantW}`);
    return out;
  }, [w, step]);
}

/**
 * REPORT-H5 H20: the finding, the numbered events and the chart's numbers. H25 ledger (SPEC 8b): each legend row
 * reads number, name, move and note; the definition of the buffer is the line below 900 px and the chart head's
 * "collateral value ÷ maintenance margin" from 900 px; the checkbox "Show the effect of the proposed rule" is
 * gone, both lines are always drawn where the account has a rule to propose.
 */
async function stressContent(page, want) {
  return page.evaluate((want) => {
    const out = [];
    const finding = document.querySelector("#finding")?.textContent.trim();
    if (want.finding && finding !== want.finding) out.push(`finding "${finding}", want "${want.finding}"`);
    const items = [...document.querySelectorAll("#events li")].map((li) =>
      [".evnum", ".evbody b", ".evtext", ".evnote"].map((q) => li.querySelector(q)?.textContent.replace(/\s+/g, " ").trim()).filter(Boolean).join(" "),
    );
    if (want.events && JSON.stringify(items) !== JSON.stringify(want.events)) out.push(`events ${JSON.stringify(items)}, want ${JSON.stringify(want.events)}`);
    const nums = [...document.querySelectorAll("#chart svg .evnum")].map((t) => t.textContent.trim()).sort();
    const listNums = [...document.querySelectorAll("#events li .evnum")].map((t) => t.textContent.trim()).sort();
    if (JSON.stringify(nums) !== JSON.stringify(listNums)) out.push(`the chart's numbers ${nums.join(",")} differ from the list's ${listNums.join(",")}`);
    // REPORT-H6 H26: a label that has no free place in the chart is named in the legend below it.
    const svgText = [...document.querySelectorAll("#chart svg text, #chart .chartlegend li")].map((t) => t.textContent).join(" | ");
    if (!svgText.includes("Below 1.00× Phoenix can liquidate the account")) out.push('the area below 1.00× is not labelled "Below 1.00× Phoenix can liquidate the account", in the chart or its legend');
    for (const t of want.chart ?? []) if (!svgText.includes(t)) out.push(`the chart does not name "${t}", in the chart or its legend`);
    const shown = (e) => !!e && e.getBoundingClientRect().width > 0;
    const line = document.querySelector(".chartcard .bufferline");
    const head = document.querySelector(".chartnow small");
    if (innerWidth < 900) {
      if (!shown(line) || line.textContent.trim() !== "The buffer is the collateral value divided by the maintenance margin.") out.push(`no line that says what the buffer is (found "${line?.textContent.trim()}")`);
    } else if (!shown(head) || head.textContent.trim() !== "collateral value ÷ maintenance margin") out.push(`the chart head does not say what the buffer is (found "${head?.textContent.trim()}")`);
    if (document.querySelector("#ruleeffect")) out.push('the checkbox "Show the effect of the proposed rule" is still there');
    if (want.lines) {
      for (const c of ["l-without", "l-with"]) if (!document.querySelector(`#chart svg path.${c}`)) out.push(`the chart has no line ${c}`);
      const legend = [...document.querySelectorAll(".chartcard .linelegend li")].map((li) => li.textContent.trim());
      if (JSON.stringify(legend) !== JSON.stringify(want.lines)) out.push(`the line legend reads ${JSON.stringify(legend)}`);
    }
    if ([...document.querySelectorAll("main button")].some((b) => /rule.s effect/i.test(b.textContent))) out.push('a button "Show the rule’s effect" is still there');
    return out;
  }, want);
}

/** REPORT-H5: buffer values stand inside their card (the fixture's six- and seven-character values). */
async function valueFit(page) {
  return page.evaluate(() => {
    const out = [];
    for (const b of document.querySelectorAll(".valuefit")) {
      const card = b.closest("section")?.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(b);
      const ink = range.getBoundingClientRect();
      if (b.scrollWidth > b.clientWidth + 1) out.push(`"${b.textContent}" is wider than its box`);
      if (card && (ink.left < card.left - 1 || ink.right > card.right + 1)) out.push(`"${b.textContent}" runs past its card`);
    }
    return out;
  });
}

/**
 * REPORT-H5 H21 (SPEC 8, "Plain surfaces and plain words", all pages): a dark
 * green header bar with the mark in light green, flat dark areas, no capitals,
 * no middle dot, no arrow in a button, status as plain text, text sizes, and
 * content no wider than 1720 px.
 */
/**
 * REPORT-H14 task 5 (H75), SPEC 8.1 (draft 28): a line never breaks between a market's name and its
 * value ("SOL −7.6%", "markets −17.3%") in the headline, the finding, the events and the comparison's
 * cells. Found by text, not by markup: every match in those elements is measured with a Range and must
 * sit on one line.
 */
async function marketBreaks(page) {
  return page.evaluate(() => {
    const out = [];
    const re = /\b(?:markets|[A-Z][A-Z0-9]{1,9}) [−+-]?\d[\d,]*(?:\.\d+)?%/g;
    // H85: every block of text in main (was a fixed list: h1, places, events, cells, step line, fold lines).
    const roots = [...document.querySelectorAll("main p, main li, main h1, main h2, main dt, main dd, main label, main summary, main output, main [role=cell], main .foldline")];
    for (const root of roots) {
      if (!root.getClientRects().length) continue;
      const nodes = [];
      let text = "";
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) {
        nodes.push({ n, at: text.length });
        text += n.data;
      }
      const pos = (i) => {
        let k = nodes.length - 1;
        while (k > 0 && nodes[k].at > i) k--;
        return { node: nodes[k].n, off: i - nodes[k].at };
      };
      for (const m of text.matchAll(re)) {
        const a = pos(m.index);
        const b = pos(m.index + m[0].length - 1);
        const r = document.createRange();
        r.setStart(a.node, a.off);
        r.setEnd(b.node, b.off + 1);
        const tops = [...r.getClientRects()].filter((x) => x.width > 0).map((x) => x.top);
        if (tops.length && Math.max(...tops) - Math.min(...tops) > 8) out.push(`"${m[0]}" breaks across lines in ${root.tagName.toLowerCase()}${root.id ? "#" + root.id : "." + (root.className || "").split(" ")[0]}`);
      }
    }
    return [...new Set(out)];
  });
}

/**
 * H108 (SPEC 8 "First visit", lines 149-153, draft 34; replaces the H77/H89/H100 checks of the band): the
 * stress test opens without an introduction, sample line, sentence on places or note beside the button.
 * With the sample the line "Stops watch one price. ..." stands directly below the finding, 20 px (18 px
 * below 700 px), in the main text colour; a loaded account has no such line. Below 1200 px a link "How it
 * works" stands directly below the buttons (sample and loaded account); from 1200 px it is not shown there.
 * Kept from H77: at 390x844 the h1 stands whole above the bottom navigation; at 1920x1080 the 1.00x line of
 * the chart is in the first screen.
 */
async function firstVisitChecks(page, vp, demo) {
  return page.evaluate(([w, h, demo, MOTTO]) => {
    const out = [];
    const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden";
    for (const sel of [".intro", ".samplenote", "#places", ".readonly"]) if (document.querySelector(sel)) out.push(`the stress test still has ${sel}`);
    window.scrollTo(0, 0);
    const h1 = document.querySelector("main h1");
    const line = document.querySelector("#findingline");
    if (demo) {
      if (!vis(line) || h1.nextElementSibling !== line) out.push("the line does not stand directly below the finding");
      else {
        if (line.textContent.trim() !== MOTTO) out.push(`the line below the finding reads "${line.textContent.trim()}"`);
        const cs = getComputedStyle(line);
        const want = w < 700 ? "18px" : "20px";
        if (cs.fontSize !== want) out.push(`the line below the finding is ${cs.fontSize}, not ${want}`);
        if (cs.color !== getComputedStyle(document.body).color) out.push("the line below the finding is not in the main text colour");
      }
    } else if (line) out.push("a loaded account shows the line below the finding");
    // H25 ledger (SPEC 8b): "How Breaker works" stands on the sample and on a loaded account at every width; the
    // link "How it works" below the buttons is gone (it was H108's, below 1200 px).
    if (document.querySelector("#main .howbelow")) out.push('the link "How it works" below the buttons is still there');
    if (!vis(document.querySelector("#main .howworks"))) out.push('no "How Breaker works"');
    if (w === 390 && h === 844) {
      const nav = document.querySelector(".tabs").getBoundingClientRect();
      const r = h1.getBoundingClientRect();
      if (r.bottom > nav.top) out.push(`at 390x844 the h1 ends at ${r.bottom.toFixed(0)}px, below the navigation at ${nav.top.toFixed(0)}px`);
    }
    if (w === 1920 && h === 1080) {
      const liq = document.querySelector("#chart path.l-liq");
      const y = liq ? liq.getBoundingClientRect().top : Infinity;
      if (y > h) out.push(`at 1920x1080 the 1.00x line is at ${y.toFixed(0)}px, outside the first screen`);
    }
    return out;
  }, [vp.width, vp.height, demo, MOTTO]);
}

/**
 * REPORT-H15 task 2 (H78), SPEC 8 "Said once" (draft 29): with the sample account the buffer now has no
 * note "Sample account, simulated."; below 700 px the breadcrumb is not shown on the stress test and the
 * comparison (from 700 px it stays); "Liquidation on Phoenix" does not repeat the 1.00x sentence.
 */
async function saidOnce(page, w) {
  return page.evaluate((w) => {
    const out = [];
    const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none";
    const sample = document.body.classList.contains("sample");
    if (!sample) return out;
    const now = document.querySelector(".buffernow");
    if (now && /Sample account, simulated/.test(now.textContent)) out.push('the buffer now still says "Sample account, simulated."');
    // Draft 31 (H88, H89): the stress test shows no breadcrumb for the sample at any width; the comparison,
    // the rule page and the activity page hide it below 700 px and show it from 700 px.
    if (document.querySelector(".stresshead") && document.querySelector(".stresshead .trail")) out.push("the stress test shows a breadcrumb with the sample account");
    const trail = document.querySelector(".cmphead .trail, .heading:not(.stresshead) .trail");
    if (trail && w < 700 && vis(trail)) out.push("below 700 px the breadcrumb is shown with the sample account");
    if (trail && w >= 700 && !vis(trail)) out.push("from 700 px the breadcrumb is gone");
    const liq = document.querySelector(".liqcost");
    if (liq && /Below 1\.00/.test(liq.textContent)) out.push('"Liquidation on Phoenix" repeats the 1.00x sentence');
    return out;
  }, w);
}

/**
 * REPORT-H15 task 3 (H79), SPEC 8.1 (draft 29): below 700 px the positions have no column heads and each
 * value carries its label; from 700 px the column heads stand and the labels do not. The sample's
 * "Both markets fall" has the line at the direction.
 */
async function positionLabels(page, w) {
  return page.evaluate((w) => {
    const out = [];
    const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none";
    const card = document.querySelector(".stopscard");
    if (!card) return out;
    const head = card.querySelector(".row.thead");
    const rows = [...card.querySelectorAll(".row:not(.thead)")].filter(vis);
    if (w < 700) {
      if (vis(head)) out.push("below 700 px the positions still have column heads");
      for (const r of rows) {
        const cells = [...r.querySelectorAll("[role=cell]")].slice(1);
        const got = cells.map((c) => (vis(c) ? [...c.querySelectorAll(".celllabel")].filter(vis).map((l) => l.textContent.trim()).join("") : "(hidden)"));
        if (got.join("|") !== "Mark|In scenario|Stop") out.push(`below 700 px a position's values are labelled ${JSON.stringify(got)}`);
      }
    } else {
      if (rows.length && !vis(head)) out.push("from 700 px the positions have no column heads");
      if ([...card.querySelectorAll(".celllabel")].some(vis)) out.push("from 700 px the values carry labels beside the column heads");
    }
    const sel = document.querySelector("#mode");
    const sample = document.body.classList.contains("sample");
    const note = document.querySelector(".dirnote");
    // H82: below 700 px the direction is folded with its line; checked where the direction shows.
    if (sample && vis(sel) && sel?.value === "paired" && (!vis(note) || note.textContent.trim() !== "In this sample NVDA falls 5/7 as far as SOL.")) out.push('no line "In this sample NVDA falls 5/7 as far as SOL." at the direction');
    return out;
  }, w);
}

/**
 * H108 (SPEC 8 "First visit", line 153, draft 34; replaces the H80 check of the read-only sentence): the
 * button reads "Load your account" and carries no note beside it.
 */
async function noNoteBeside(page) {
  return page.evaluate(() => {
    const out = [];
    const btn = document.querySelector("#openyouraccount");
    if (!btn || btn.offsetParent === null) return out;
    if (btn.textContent.trim() !== "Load your account") out.push(`the button reads "${btn.textContent.trim()}"`);
    if ([...document.querySelectorAll("main p")].some((p) => /^Read-only: you enter/.test(p.textContent.trim()))) out.push("a note still stands beside the button");
    return out;
  });
}

/**
 * REPORT-H15 task 7 (H83), SPEC 8.1 (draft 29): an event marker never covers an axis label. Measured on
 * screen, without tolerance: the marker's circle (centre and radius as drawn) against the box of every
 * visible axis label (the y values "1x" and the x ticks), on every chart and in every state.
 */
async function markerAxis(page) {
  return page.evaluate(() => {
    const out = [];
    for (const svg of document.querySelectorAll("main svg[role=img]")) {
      if (svg.getBoundingClientRect().width === 0) continue;
      const labels = [...svg.querySelectorAll("text.ax")].filter((t) => t.textContent.trim() && getComputedStyle(t).display !== "none" && t.getBoundingClientRect().width > 0);
      for (const c of svg.querySelectorAll(".marker circle")) {
        const r = c.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = r.width / 2;
        for (const t of labels) {
          const b = t.getBoundingClientRect();
          const dx = Math.max(b.left - cx, 0, cx - b.right), dy = Math.max(b.top - cy, 0, cy - b.bottom);
          if (dx * dx + dy * dy < rad * rad) out.push(`marker ${c.closest(".marker").textContent.trim()} covers the axis label "${t.textContent.trim()}"`);
        }
      }
    }
    return [...new Set(out)];
  });
}

/**
 * REPORT-H15 task 6 (H82), SPEC 8.1 (draft 29): below 700 px the stress test folds the scenario controls
 * and the positions behind one line each, closed at first, that shows their state and follows the
 * slider; both buffers stay visible; the folds open with the keyboard, show a focus ring, and stay open
 * across a change of scenario. From 700 px there is no fold line and everything shows. Leaves both folds
 * open, so the checks that follow see the controls (they ran on the closed state before).
 */
async function stressFolds(page, w, demo) {
  const out = [];
  const vis = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none"; }, sel);
  const text = (sel) => page.evaluate((sel) => document.querySelector(sel)?.textContent.trim() ?? null, sel);
  if (w >= 700) {
    for (const id of ["#foldscenario", "#foldstops"]) if (await vis(id)) out.push(`from 700 px the fold line ${id} shows`);
    for (const id of ["#mode", "#shock", "#rows"]) if (!(await vis(id))) out.push(`from 700 px ${id} is hidden`);
    return out;
  }
  for (const id of ["#foldscenario", "#foldstops"]) {
    if (!(await vis(id))) { out.push(`below 700 px no fold line ${id}`); continue; }
    if ((await page.getAttribute(id, "aria-expanded")) !== "false") out.push(`${id} is not closed at first`);
  }
  if (out.length) return out;
  for (const id of ["#mode", "#shock", "#rows"]) if (await vis(id)) out.push(`below 700 px ${id} shows while its fold is closed`);
  for (const id of ["#b0", "#b1"]) if (!(await vis(id))) out.push(`below 700 px ${id} is hidden`);
  if (demo) {
    if ((await text("#foldscenario")) !== "Scenario: both markets fall, SOL −4.2%") out.push(`the scenario line reads "${await text("#foldscenario")}"`);
    if ((await text("#foldstops")) !== "Positions and stops: 0 of 2 stops reached") out.push(`the positions line reads "${await text("#foldstops")}"`);
  }
  // The account fixture page renders the markup only and binds no events: there the folds are opened
  // through the DOM for the checks that follow; the app page checks keyboard, slider and re-render.
  if (!demo) {
    await page.evaluate(() => document.querySelectorAll(".fold").forEach((f) => { f.classList.add("open"); f.querySelector(".foldbtn")?.setAttribute("aria-expanded", "true"); }));
    return out;
  }
  // Keyboard: focus, ring, Enter opens; Space on the other.
  await page.focus("#foldscenario");
  const ring = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement); return { id: document.activeElement.id, w: cs.outlineWidth, s: cs.outlineStyle }; });
  if (ring.id !== "foldscenario" || ring.s === "none" || ring.w !== "2px") out.push(`the fold line has no 2 px focus ring (${JSON.stringify(ring)})`);
  await page.keyboard.press("Enter");
  await page.focus("#foldstops");
  await page.keyboard.press("Space");
  await page.waitForTimeout(100);
  for (const id of ["#foldscenario", "#foldstops"]) if ((await page.getAttribute(id, "aria-expanded")) !== "true") out.push(`${id} does not open from the keyboard`);
  for (const id of ["#mode", "#shock", "#rows"]) if (!(await vis(id))) out.push(`${id} stays hidden with its fold open`);
  // The lines follow the slider.
  const max = Number(await page.getAttribute("#shock", "max"));
  await page.evaluate((v) => { const r = document.querySelector("#shock"); r.value = String(v); r.dispatchEvent(new Event("input", { bubbles: true })); }, max);
  await page.waitForTimeout(100);
  const after = await text("#foldscenario");
  if (!after?.endsWith((await text("#out")) ?? "?")) out.push(`the scenario line does not follow the slider: "${after}"`);
  const st = await text("#foldstops");
  if (st !== `Positions and stops: ${await text("#stopcount")}`) out.push(`the positions line does not follow the slider: "${st}"`);
  // Open stays open across a change of scenario (the page is rendered again).
  const second = await page.evaluate(() => document.querySelector("#mode option:nth-child(2)")?.value ?? null);
  if (second) {
    await page.selectOption("#mode", second);
    await page.waitForTimeout(100);
    for (const id of ["#foldscenario", "#foldstops"]) if ((await page.getAttribute(id, "aria-expanded")) !== "true") out.push(`${id} closes when the scenario changes`);
    const first = await page.evaluate(() => document.querySelector("#mode option:nth-child(1)").value);
    await page.selectOption("#mode", first);
    await page.waitForTimeout(100);
  }
  return out;
}

/** H82: below 700 px the comparison's stops are one sentence with the list behind it; from 700 px the list shows. */
async function compareFold(page, w, want) {
  return page.evaluate(([w, want]) => {
    const out = [];
    const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none";
    const btn = document.querySelector("#foldcstops"), list = document.querySelector(".stopstates");
    if (w >= 700) {
      if (vis(btn)) out.push("from 700 px the stops sentence is a fold line");
      if (!vis(list)) out.push("from 700 px the stops list is hidden");
      return out;
    }
    if (!vis(btn)) return ["below 700 px no stops sentence"];
    if (btn.textContent.trim() !== want) out.push(`the stops sentence reads "${btn.textContent.trim()}"`);
    if (btn.getAttribute("aria-expanded") === "false" && vis(list)) out.push("the stops list shows with its fold closed");
    return out;
  }, [w, want]);
}

async function plainChecks(page) {
  return page.evaluate(() => {
    const out = [];
    // H25 (SPEC 8b Navigation, draft 39): from 900 px the sidebar in the navigation colour #EDF0E6; below 900 px
    // the dark green top bar #17271D. Replaces the dark header bar at every width (ledger, REPORT-H25).
    const head = document.querySelector("header.global");
    const bar = innerWidth >= 900 ? ["rgb(237, 240, 230)", "#EDF0E6"] : ["rgb(23, 39, 29)", "#17271D"];
    if (head && getComputedStyle(head).backgroundColor !== bar[0]) out.push(`the header is ${getComputedStyle(head).backgroundColor}, not ${bar[1]}`);
    const logo = document.querySelector(".logo");
    if (logo && getComputedStyle(logo).color !== "rgb(143, 211, 168)") out.push(`the Breaker mark is ${getComputedStyle(logo).color}, not light green #8FD3A8`);
    for (const sel of ["main", "header .shell"]) {
      const e = document.querySelector(sel);
      if (e && e.getBoundingClientRect().width > 1720.5) out.push(`${sel} is ${Math.round(e.getBoundingClientRect().width)} px wide, more than 1720`);
    }
    const visible = (e) => {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.1;
    };
    const all = [...document.querySelectorAll("header *, main *")].filter((e) => !e.closest("dialog") && !e.closest(".sr"));
    for (const e of all) {
      for (const pseudo of [null, "::before", "::after"]) {
        const bg = getComputedStyle(e, pseudo).backgroundImage;
        if (bg && bg !== "none" && /gradient/.test(bg)) {
          out.push(`gradient or hatching on ${e.tagName.toLowerCase()}.${[...e.classList].join(".")}${pseudo ?? ""}`);
          break;
        }
      }
    }
    // REPORT-H8 task 1 (H47) and REPORT-H10 task 1 (H50), SPEC 8 (draft 23): text sizes by kind. The
    // one list of what is what: an element is classed by its own tag or class (its own entry here).
    // Only inline elements (span, b, a, em, strong, i, code) without an entry take the kind of the
    // element they stand in, up to the first block; a block element (p, li, div, dd, td and all others)
    // never inherits and without an entry is body text. Order: second line, main action, value,
    // secondary text.
    const TEXT_KINDS = [
      // The second line of a table cell: at least 13 px.
      { kind: "second line", min: 13, sel: ".second" },
      // The button for a page's main action: at least 16 px.
      { kind: "main action", min: 16, sel: ".darkbtn" },
      // Values the reader acts on, in a table or a receipt: at least 16 px, 14 px below 700 px.
      { kind: "value", min: 16, narrow: 14, sel: ".pair b, .statusline b, .cell-stop, .choices li" },
      // Secondary text: labels, captions, column heads, legends, notes, the digits in markers and the
      // labels of controls: at least 14 px. Tags first, then named classes.
      {
        kind: "secondary",
        min: 14,
        sel:
          // svg and the text inside it: the chart's axes, labels and marker digits (REPORT-H8 answer 3).
          "dt, th, label, button, figcaption, legend, summary, small, svg, svg *, " +
          ".note, .fieldhint, .reason, .stand, .moves, .bufferline, .trail, .foot, .choices, .about, .permission, .statements, .calc, .context, .rangeends, .thead, .env, .tab, .event, .tag, .legend, .pair span, .fielderror, .error, .addr, .txlink, .evtext, " +
          ".evnum, .stepnum, .stepname, .stepline, .collabel, .caption, .inlabel, " +
          // H50: block elements named by the owner.
          ".legend li, .foot p, " +
          // H25 (SPEC 8b): the Account page's labels, captions and legends: the digits in the steps of "How Breaker
          // works", the line under each step's title below 900 px, the label of Buffer now in the chart head, the
          // chart's caption, its line legend, the sample chip, the levels card's move label, the scale's labels.
          ".hownum, .howworks .short, .cnlabel, .chartcap, .linelegend li, .samplechip, .levelsmove, .scaletop, .scaleends, " +
          // H25 (SPEC 8b "Comparison"): the state chips "Can be liquidated" and "Still open" are labels.
          ".pill, " +
          // H25 (SPEC 8b "Activity page"): the receipt's state chip "Executed once" is a label.
          ".statechip",
      },
    ];
    const narrowPage = window.innerWidth < 700;
    const INLINE = new Set(["span", "b", "a", "em", "strong", "i", "code"]);
    const kindOf = (e) => {
      for (let n = e; n && n !== document.body; n = n.parentElement) {
        const k = TEXT_KINDS.find((k) => n.matches(k.sel));
        if (k) return k;
        if (!INLINE.has(n.tagName.toLowerCase())) break;
      }
      return { kind: "body text", min: 16 };
    };
    // REPORT-H7 task 7 (H42): every visible element that holds text itself, whatever its tag (div and
    // span too) and wherever it stands (header, main, the foot of the page, an open dialog).
    const texts = [...document.body.querySelectorAll("*")].filter(
      (e) => !e.closest(".sr, script, style, noscript, template") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && visible(e) && !(e.closest("dialog") && !e.closest("dialog").open),
    );
    for (const e of texts) {
      const cs = getComputedStyle(e);
      const t = e.textContent.trim().slice(0, 40);
      if (cs.textTransform === "uppercase") out.push(`label in capitals: "${t}"`);
      const svg = e instanceof SVGElement;
      const px = parseFloat(cs.fontSize) * (svg ? e.getScreenCTM()?.a ?? 1 : 1);
      const k = kindOf(e);
      const min = narrowPage && k.narrow ? k.narrow : k.min;
      if (px < min - 0.05) out.push(`${k.kind} ${px.toFixed(1)} px, want ${min} px, in ${e.tagName.toLowerCase()}${e.classList.length ? "." + [...e.classList].join(".") : ""}: "${t}"`);
    }
    const strings = [document.querySelector("main")?.innerText ?? "", document.querySelector("header")?.innerText ?? "", ...[...document.querySelectorAll("[aria-label],[title],option")].map((e) => e.getAttribute("aria-label") ?? e.getAttribute("title") ?? e.textContent)];
    for (const str of strings) for (const m of str.matchAll(/[^\n·]{0,30}·[^\n·]{0,30}/g)) out.push(`middle dot: "${m[0].trim()}"`);
    for (const b of document.querySelectorAll("main button, header button, dialog button")) {
      // The tabs carry icons on phones. Owner, REPORT-H5 item 5: the exception for the header covers
      // only the Breaker mark; the brand button may carry no other picture and no arrow.
      if (b.closest(".tabs")) continue;
      // H25 (SPEC 8b Navigation): below 900 px the top bar's "How it works" is a 44x44 button with a question mark icon.
      if (b.matches(".howtop") && b.getAttribute("aria-label") === "How it works" && !b.textContent.trim()) continue;
      // H25 (SPEC 8b "Text rules"): a ⓘ button opens a longer explanation; it is an icon with its name in aria-label.
      if (b.matches(".info") && b.getAttribute("aria-label") && !b.textContent.trim()) continue;
      // H25 (SPEC 8b Navigation): the comparison's way back is "a link with a back arrow" from 900 px and "a back
      // arrow labelled Back to account" below; the SPEC names the arrow, so it is the one arrow allowed in a button.
      if (b.matches(".backlink") && b.textContent.trim() === "Account") continue;
      if (b.matches(".backarrow") && b.getAttribute("aria-label") === "Back to account" && !b.textContent.trim()) continue;
      if (b.matches(".brand")) {
        if (/[→←➜]/.test(b.textContent) || [...b.querySelectorAll("svg")].some((s) => !s.closest("#brandmark"))) out.push("the header's Breaker button carries more than the mark");
        continue;
      }
      if (/[→←➜]/.test(b.textContent) || b.querySelector("svg")) out.push(`arrow or icon in the button "${b.textContent.trim().slice(0, 40)}"`);
    }
    // H92 (SPEC 8, draft 31): a hyphen inside a word is the font's plain hyphen, with no gap. Inter's plain
    // hyphen advances 942/2048 em; its tabular form (tnum) 1328/2048 em. Measured on the rendered glyph.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode()); ) {
      const el = n.parentElement;
      if (!el || el.closest("dialog, .sr, script, style") || !visible(el)) continue;
      for (const m of n.data.matchAll(/\p{L}-\p{L}/gu)) {
        const r = document.createRange();
        r.setStart(n, m.index + 1);
        r.setEnd(n, m.index + 2);
        const w = r.getBoundingClientRect().width;
        const em = parseFloat(getComputedStyle(el).fontSize);
        if (w > 0 && w / em > 0.55) out.push(`hyphen with a gap (${(w / em).toFixed(2)} em) in "${n.data.slice(Math.max(0, m.index - 12), m.index + 14).trim()}"`);
      }
    }
    for (const e of document.querySelectorAll("main .status, main .chip, main .tag")) {
      if (!visible(e)) continue;
      const cs = getComputedStyle(e);
      if (!/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0) out.push(`status as a pill: "${e.textContent.trim().slice(0, 30)}"`);
    }
    return [...new Set(out)];
  });
}

/** Review H10: the buffer values of a hero (and the arrow between them) stand in one row, in order. */
async function heroRow(page) {
  return page.evaluate(() => {
    const out = [];
    for (const r of document.querySelectorAll(".hero .readings")) {
      const items = [...r.children].filter((e) => e.offsetParent !== null);
      const rects = items.map((e) => e.getBoundingClientRect());
      const name = (e) => (e.classList.contains("to") ? "the arrow" : `"${e.textContent.trim().slice(0, 30)}"`);
      for (let i = 1; i < rects.length; i++) {
        if (rects[i].top >= rects[0].bottom - 1) out.push(`${name(items[i])} wraps below the first buffer value`);
        else if (rects[i].left < rects[i - 1].right - 1) out.push(`${name(items[i])} overlaps or precedes ${name(items[i - 1])}`);
      }
      // The text itself, not only the boxes: a grid column may be narrower than its number.
      const ink = items.map((e) => {
        const range = document.createRange();
        range.selectNodeContents(e.querySelector("b") ?? e);
        return range.getBoundingClientRect();
      });
      for (let i = 1; i < ink.length; i++)
        if (ink[i].width && ink[i - 1].width && ink[i].left < ink[i - 1].right - 1) out.push(`the text of ${name(items[i])} overlaps ${name(items[i - 1])}`);
      for (const b of r.querySelectorAll("b")) if (b.scrollWidth > b.clientWidth + 1) out.push(`"${b.textContent}" is wider than its column`);
      const left = r.closest(".heroleft");
      if (left) {
        const cs = getComputedStyle(left);
        const inner = left.getBoundingClientRect().right - parseFloat(cs.paddingRight);
        const last = ink.at(-1);
        if (last && last.right > inner + 1) out.push(`the buffer values run past their column (${Math.round(last.right - inner)} px)`);
      }
    }
    return out;
  });
}

/** "trip" is an internal word (review H3); a repo path is no help text (H5). */
async function wordFindings(page) {
  return page.evaluate(() => {
    const texts = [document.body.textContent ?? "", ...[...document.querySelectorAll("[aria-label],[title]")].flatMap((e) => [e.getAttribute("aria-label") ?? "", e.getAttribute("title") ?? ""])];
    const out = [];
    for (const t of texts) {
      for (const m of t.matchAll(/[^.\n]{0,40}\btrip\w*[^.\n]{0,40}/gi)) out.push(`"trip" in UI text: ${m[0].trim()}`);
      for (const m of t.matchAll(/[^\s]*docs\/[^\s]*/g)) out.push(`repo path in UI text: ${m[0]}`);
      if (/Permission granted on Phoenix/.test(t)) out.push('heading "Permission granted on Phoenix" before anything is granted');
      // REPORT-H6 H30 (SPEC 8.1 draft 17): dollar values of 1,000 and more carry a thousands separator.
      for (const m of t.matchAll(/\$\d{4,}/g)) out.push(`dollar value without a thousands separator: ${m[0]}`);
    }
    return [...new Set(out)];
  });
}

async function open(page, hash) {
  // A hash-only change does not reload the app; start from a blank page each time.
  await page.goto("about:blank");
  await page.goto(`${base}/${hash}`);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

// Text contrast against the colour directly behind it (SPEC 8: at least
// 4.5:1, 3:1 for large text). SVG text uses its fill, measured against what
// is drawn behind it: a marker's circle, the band below 1.00x, else the panel.
async function lowContrast(page) {
  return page.evaluate(() => {
    const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    };
    const behind = (el) => {
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage.includes("gradient")) return [255, 0, 255]; // flagged by plainChecks too
        const c = rgb(cs.backgroundColor);
        if (c.length >= 3 && (c.length === 3 || c[3] > 0.95)) return c.slice(0, 3);
      }
      return rgb(getComputedStyle(document.body).backgroundColor).slice(0, 3);
    };
    const out = [];
    const els = [...document.querySelectorAll("main *, header *")].filter((e) => !e.closest("dialog") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.1) continue;
      const svg = e instanceof SVGElement;
      const fg = rgb(svg ? cs.fill : cs.color).slice(0, 3);
      const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      const shape = svg && (e.closest(".marker")?.querySelector("circle") ?? (e.classList.contains("t-zone") ? e.closest("svg").querySelector(".zone") : null));
      const k = ratio(fg, shape ? rgb(getComputedStyle(shape).fill).slice(0, 3) : behind(svg ? e.closest("svg") : e));
      if (k < need) out.push({ text: e.textContent.trim().slice(0, 40), ratio: k, need });
    }
    return out;
  });
}

// REPORT-H6 H34 (SPEC 8, "Controls answer", all pages): every kind of control
// shows a visible hover state, a visible pressed state and a keyboard focus
// ring of 2 px with at least 3:1 against the surface around it; a change of
// state takes at most 200 ms. Each kind is driven once per page with the mouse
// and the keyboard; a clip of the control (with room for the ring) is compared
// before and after, so a state that changes nothing visible fails. Disabled
// controls are left out (they answer nothing by design).
const CONTROL_KINDS = [
  ["dark button", "main .darkbtn:not(:disabled)"],
  ["light button", "main .lightbtn:not(:disabled)"],
  ["step button", "main .steps button"],
  ["navigation tab", "header .tab"],
  ["header brand", "header .brand"],
  ["account link", "#accountlink"],
  ["link", "main a[href]"],
  ["checkbox", "main input[type=checkbox]"],
  ["select", "main select"],
  ["slider", "main input[type=range]"],
  ["summary", "main summary"],
  // REPORT-H15 task 6 (H82).
  ["fold line", "main .foldbtn"],
  // H108 (SPEC 8 "First visit", line 150, draft 34): "How it works" in the header from 1200 px and as a
  // link below the stress test's buttons below that; visible hover, press and a 2 px focus ring.
  ["header help", "header .howhead"],
  // H25 (SPEC 8b): the top bar's 44x44 help button below 900 px and the sidebar's "Load your account".
  ["top bar help", "header .howtop"],
  ["sidebar account", "header .navopen"],
  ["help link", "main .howlink"],
];
const controlInventory = new Map();

async function controlStates(page, where) {
  const out = [];
  for (const [kind, sel] of CONTROL_KINDS) {
    const box = await page.evaluate((sel) => {
      document.querySelectorAll("[data-probe]").forEach((e) => e.removeAttribute("data-probe"));
      const e = [...document.querySelectorAll(sel)].find((x) => {
        const r = x.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(x).visibility !== "hidden" && !x.closest("dialog");
      });
      if (!e) return null;
      e.scrollIntoView({ block: "center" });
      e.setAttribute("data-probe", "1");
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }, sel);
    if (!box) continue;
    const pad = 6;
    const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.w + 2 * pad, height: box.h + 2 * pad };
    const shot = async () => (await page.screenshot({ clip, animations: "disabled" })).toString("base64");
    const settle = () => page.waitForTimeout(260);
    await page.mouse.move(1, 1);
    // Auftrag H20: the pressed probe of an earlier control (down, leave, up) can drag a text selection across
    // the page; its highlight then covers the next control in every shot and hides its states. Clear it.
    await page.evaluate(() => { document.activeElement?.blur?.(); getSelection()?.removeAllRanges(); });
    await settle();
    const rest = await shot();
    await page.mouse.move(box.x + box.w / 2, box.y + box.h / 2);
    await settle();
    const hover = await shot();
    // Pressed: hold the button down, then leave before releasing, so nothing is clicked.
    await page.mouse.down();
    await settle();
    const pressed = await shot();
    await page.mouse.move(1, 1);
    await page.mouse.up();
    await page.evaluate(() => document.activeElement?.blur?.());
    await settle();
    // Keyboard focus: focus the control, then Shift+Tab and Tab back to it, so it is focused from the keyboard.
    await page.evaluate(() => document.querySelector("[data-probe]")?.focus());
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await settle();
    const focusInfo = await page.evaluate(() => {
      const e = document.querySelector("[data-probe]");
      if (!e || document.activeElement !== e) return { on: false };
      const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const lum = ([r, g, b]) => {
        const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (a, b) => {
        const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
        return (x + 0.05) / (y + 0.05);
      };
      // The surface around the control: the first opaque background above it.
      let around = [238, 240, 233];
      for (let p = e.parentElement; p; p = p.parentElement) {
        const c = rgb(getComputedStyle(p).backgroundColor);
        if (c.length >= 3 && (c.length === 3 || c[3] > 0.95)) {
          around = c.slice(0, 3);
          break;
        }
      }
      const cs = getComputedStyle(e);
      const width = cs.outlineStyle === "none" ? 0 : parseFloat(cs.outlineWidth);
      return { on: true, width, contrast: ratio(rgb(cs.outlineColor).slice(0, 3), around) };
    });
    const focus = await shot();
    const times = await page.evaluate(() => {
      const e = document.querySelector("[data-probe]");
      const cs = getComputedStyle(e);
      const s = (v) => v.split(",").map((x) => (x.trim().endsWith("ms") ? parseFloat(x) : parseFloat(x) * 1000));
      return Math.max(0, ...s(cs.transitionDuration).map((d, i) => d + (s(cs.transitionDelay)[i] ?? 0)));
    });
    await page.evaluate(() => document.activeElement?.blur?.());
    const seen = { hover: hover !== rest, pressed: pressed !== hover && pressed !== rest, focus: focusInfo.on && focus !== rest && focusInfo.width >= 2 && focusInfo.contrast >= 3 };
    const inv = controlInventory.get(kind) ?? { hover: true, pressed: true, focus: true, pages: [] };
    controlInventory.set(kind, { hover: inv.hover && seen.hover, pressed: inv.pressed && seen.pressed, focus: inv.focus && seen.focus, pages: [...inv.pages, where] });
    if (!seen.hover) out.push(`${kind}: no visible hover state`);
    if (!seen.pressed) out.push(`${kind}: no visible pressed state`);
    if (!focusInfo.on) out.push(`${kind}: not reached with the keyboard`);
    else if (focusInfo.width < 2) out.push(`${kind}: focus ring ${focusInfo.width} px`);
    else if (focusInfo.contrast < 3) out.push(`${kind}: focus ring contrast ${focusInfo.contrast.toFixed(2)}:1 against the surface around it`);
    else if (focus === rest) out.push(`${kind}: keyboard focus changes nothing visible`);
    if (times > 200) out.push(`${kind}: a change of state takes ${times} ms`);
  }
  return out;
}

/** SPEC 8: with reduced motion nothing moves or fades. */
async function reducedMotion(page) {
  return page.evaluate(() => {
    const out = [];
    for (const e of document.querySelectorAll("header *, main *")) {
      const cs = getComputedStyle(e);
      const t = cs.transitionDuration.split(",").some((x) => parseFloat(x) > 0);
      const a = cs.animationName !== "none" && cs.animationDuration.split(",").some((x) => parseFloat(x) > 0);
      if (t || a) out.push(`moves with reduced motion: ${e.tagName.toLowerCase()}.${[...e.classList].join(".")}`);
    }
    return [...new Set(out)].slice(0, 10);
  });
}

/**
 * H108 (SPEC 8, line 136 and "First visit" line 150, draft 34; replaces the H36/H77 checks of the line in
 * the header and at the foot): the header stays on one line and carries the brand, the navigation, "How it
 * works" (from 1200 px: on the right before the account indicator, 14 px in the header's secondary text
 * colour) and the account indicator. Neither the header nor the foot carries the line "Stops watch one
 * price. ..."; it is visible only on the sample's stress test, once, below the finding. Returns failures.
 */
const MOTTO = "Stops watch one price. Breaker watches the whole account.";
async function headerChecks(page, w) {
  // H25 (SPEC 8b Navigation, draft 39) replaces the H108 checks of the dark header bar and its "How it works"
  // button (ledger, REPORT-H25). From 900 px: a left sidebar 232 px wide over the window's height, in the
  // navigation colour with a 1 px line to the content: the brand, the navigation, and at its foot the account
  // indicator, "Load your account" and "How it works", in this order; the current page on the pressed colour.
  // Below 900 px: a top bar of 56 px on one line with the brand, the account indicator and a 44x44 button
  // labelled "How it works"; the navigation fixed at the bottom. The line checks are unchanged (H108).
  return page.evaluate(([w, MOTTO]) => {
    const out = [];
    const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden";
    const head = document.querySelector("header.global");
    const brand = head.querySelector(".brand");
    const nav = head.querySelector(".tabs");
    const env = head.querySelector(".env");
    const open = head.querySelector(".navopen");
    const how = head.querySelector(".howhead");
    const top = head.querySelector(".howtop");
    const r = head.getBoundingClientRect();
    if (w >= 900) {
      if (Math.round(r.width) !== 232 || Math.round(r.left) !== 0 || Math.round(r.top) !== 0 || Math.round(r.height) !== innerHeight) out.push(`the sidebar is ${Math.round(r.width)}x${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)}, not 232 px wide over the window`);
      if (getComputedStyle(head).borderRightWidth !== "1px") out.push(`the sidebar's line to the content is ${getComputedStyle(head).borderRightWidth}, not 1px`);
      if (!vis(how) || how.textContent.trim() !== "How it works") out.push('the sidebar has no "How it works"');
      if (!vis(open) || open.textContent.trim() !== "Load your account") out.push('the sidebar has no "Load your account"');
      if (vis(top)) out.push("from 900 px the top bar's help button shows");
      const tops = [brand, nav, env, open, how].map((e) => (vis(e) ? e.getBoundingClientRect().top : NaN));
      if (tops.some((t, i) => i > 0 && !(t > tops[i - 1]))) out.push("the sidebar's order is not brand, navigation, account indicator, Load your account, How it works");
      if (head.scrollWidth > head.clientWidth + 1) out.push("the sidebar overflows sideways");
      const cur = nav.querySelector("[aria-current=page]");
      if (cur && getComputedStyle(cur).backgroundColor !== "rgb(211, 220, 200)") out.push(`the current page is on ${getComputedStyle(cur).backgroundColor}, not the pressed colour #D3DCC8`);
      const main = document.querySelector("main").getBoundingClientRect();
      if (main.left < r.right) out.push("the content starts under the sidebar");
    } else {
      if (Math.round(r.height) !== 56 || Math.round(r.top) !== 0) out.push(`the top bar is ${Math.round(r.height)} px high at ${Math.round(r.top)}, not 56 px at the top`);
      if (!vis(top)) out.push('below 900 px the top bar has no "How it works" button');
      else {
        const t = top.getBoundingClientRect();
        if (Math.round(t.width) < 44 || Math.round(t.height) < 44) out.push(`the top bar's help button is ${Math.round(t.width)}x${Math.round(t.height)}, not 44x44`);
        if (top.getAttribute("aria-label") !== "How it works") out.push(`the top bar's help button is labelled "${top.getAttribute("aria-label")}"`);
      }
      if (vis(how)) out.push('below 900 px the sidebar\'s "How it works" shows');
      if (vis(open)) out.push('below 900 px the sidebar\'s "Load your account" shows');
      const row = [brand, env, top].filter(vis).map((e) => e.getBoundingClientRect());
      const mid = (b) => (b.top + b.bottom) / 2;
      if (row.some((b) => Math.abs(mid(b) - mid(row[0])) > 4)) out.push("the top bar is not on one line");
      if (row.some((b) => b.right > innerWidth + 0.5 || b.left < -0.5)) out.push("the top bar overflows");
      const n = nav.getBoundingClientRect();
      if (getComputedStyle(nav).position !== "fixed" || Math.abs(n.bottom - innerHeight) > 1) out.push("the navigation is not fixed at the bottom");
    }
    if (document.querySelector(".motto, .motto-foot")) out.push("the header or the foot still carries the line");
    const shown = [...document.querySelectorAll("body *")].filter((e) => e.children.length === 0 && vis(e) && e.textContent.trim() === MOTTO);
    const want = document.body.classList.contains("sample") && document.querySelector("#findingline") ? 1 : 0;
    if (shown.length !== want) out.push(`the line "${MOTTO}" is visible ${shown.length} times, wanted ${want}`);
    if (shown.some((e) => e.closest("header") || !e.closest("main"))) out.push("the line stands outside the page's content");
    return out;
  }, [w, MOTTO]);
}

/**
 * REPORT-H6 H26 (SPEC 8.1 draft 17): a label inside a chart never overlaps
 * another label, a marker or a line. Boxes are the SVG's own (getBBox, less
 * 1 px on each side); a line overlaps a label when a point sampled every 2 px
 * along it lies inside the box. Grid lines and the band below 1.00x are
 * background, not lines. Returns failures.
 */
async function chartOverlaps(page) {
  return page.evaluate(() => {
    const out = [];
    for (const svg of document.querySelectorAll("main svg[role=img]")) {
      if (svg.getBoundingClientRect().width === 0) continue;
      const inset = (b) => ({ x0: b.x + 1, y0: b.y + 1, x1: b.x + b.width - 1, y1: b.y + b.height - 1 });
      const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
      const labels = [...svg.querySelectorAll("text")].filter((t) => !t.closest(".marker") && t.textContent.trim()).map((t) => ({ t: t.textContent.trim(), b: inset(t.getBBox()) }));
      const marks = [...svg.querySelectorAll(".marker circle, circle.dot")].map((c) => ({ t: c.closest(".marker")?.textContent.trim() ? `marker ${c.closest(".marker").textContent.trim()}` : "a dot", b: inset(c.getBBox()) }));
      const lines = [...svg.querySelectorAll("path")].filter((p) => !p.classList.contains("grid")).map((p) => {
        const n = p.getTotalLength();
        const pts = [];
        for (let d = 0; d <= n; d += 2) pts.push(p.getPointAtLength(d));
        return { cls: p.getAttribute("class"), pts };
      });
      for (let i = 0; i < labels.length; i++) {
        const a = labels[i];
        for (let j = i + 1; j < labels.length; j++) if (hit(a.b, labels[j].b)) out.push(`chart label "${a.t}" overlaps "${labels[j].t}"`);
        for (const m of marks) if (hit(a.b, m.b)) out.push(`chart label "${a.t}" overlaps ${m.t}`);
        for (const l of lines) if (l.pts.some((p) => p.x > a.b.x0 && p.x < a.b.x1 && p.y > a.b.y0 && p.y < a.b.y1)) out.push(`chart label "${a.t}" crosses a line (${l.cls})`);
      }
    }
    return [...new Set(out)];
  });
}

/**
 * H25 (SPEC 8b "Activity page"), after the sample's execution: head "Activity" with the chip; the receipt as the dark
 * area with "Executed once"; the sentence with "Arm a new rule" right under it; the log and the rows. From 1100 px the
 * log and the rows stand in a right column beside the receipt; below that one column: receipt, sentence, log, rows.
 */
async function activityLayout(page, w) {
  return page.evaluate((w) => {
    const out = [];
    const r = (sel) => {
      const e = document.querySelector(sel);
      return e && e.offsetParent !== null ? e.getBoundingClientRect() : null;
    };
    if (document.querySelector("main h1")?.textContent.trim() !== "Activity") out.push('the title is not "Activity"');
    if (document.querySelector("main .heading .samplechip")?.textContent.trim() !== "Local example, nothing on chain") out.push('no chip "Local example, nothing on chain" in the head');
    const dark = r("main .lastreceipt"), used = r("main .usedup"), log = r("main .history"), rows = r("main .actright .statuslines");
    if (!dark || !used || !log || !rows) return [...out, `missing: ${[["receipt", dark], ["sentence", used], ["log", log], ["rows", rows]].filter((x) => !x[1]).map((x) => x[0]).join(", ")}`];
    if (document.querySelector("main .lastreceipt .statechip")?.textContent.trim() !== "Executed once") out.push('the receipt does not show its state "Executed once"');
    const bg = getComputedStyle(document.querySelector("main .lastreceipt")).backgroundColor;
    const darkBg = getComputedStyle(document.querySelector("main .lastreceipt")).getPropertyValue("--dark-0").trim();
    const probe = Object.assign(document.createElement("i"), { style: `color:${darkBg}` });
    document.body.append(probe);
    if (bg !== getComputedStyle(probe).color) out.push(`the receipt is not on the dark green (${bg})`);
    probe.remove();
    // The sample cannot be armed: its way to the rule page reads "Preview a rule" (section 8's wording rule; REPORT-H25, question 8).
    const btn = [...document.querySelectorAll("main .usedup button")].map((b) => b.textContent.trim());
    if (btn.join() !== "Preview a rule") out.push(`the sentence's button is ${JSON.stringify(btn)}, want "Preview a rule" on the sample`);
    if (!(used.top >= dark.bottom - 1 && used.top - dark.bottom <= 24)) out.push("the sentence does not stand right under the receipt");
    if (w >= 1100) {
      if (!(log.left >= dark.right && Math.abs(log.top - dark.top) <= 2)) out.push("the log does not stand beside the receipt, at its top");
      if (!(rows.top >= log.bottom - 1 && Math.abs(rows.left - log.left) <= 1)) out.push("the rows do not stand under the log");
    } else {
      const order = [["the receipt", dark], ["the sentence", used], ["the log", log], ["the rows", rows]];
      for (let k = 1; k < order.length; k++) if (order[k][1].top < order[k - 1][1].bottom - 1) out.push(`${order[k][0]} is not below ${order[k - 1][0]}`);
    }
    return out;
  }, w);
}

/** REPORT-H6 H31 (SPEC 8.2 draft 17): the worst accepted outcome has no red left edge. Returns failures. */
async function worstEdge(page) {
  return page.evaluate(() => {
    // H25 ledger (SPEC 8b): the card "Worst accepted fill" (was the warning block with a bold caption).
    const worst = document.querySelector("main .worstcard");
    if (!worst) return ['no block "Worst accepted fill"'];
    const cs = getComputedStyle(worst);
    return parseFloat(cs.borderLeftWidth) > 0 && cs.borderLeftStyle !== "none" ? [`"Worst accepted fill" has a ${cs.borderLeftWidth} left edge`] : [];
  });
}

/**
 * REPORT-H6 H27 (SPEC 8.1 draft 17): the numbered events stand in one row where
 * the width allows (180 px each, 24 px apart), otherwise spread evenly: rows
 * differ by at most one event. Returns failures.
 */
async function eventRows(page) {
  return page.evaluate(() => {
    const list = document.querySelector("#events");
    if (!list || list.getBoundingClientRect().width === 0) return [];
    const items = [...list.children].map((li) => li.getBoundingClientRect());
    if (items.length < 2) return [];
    const rows = [];
    for (const r of items) {
      const row = rows.find((x) => Math.abs(x.top - r.top) < 4);
      if (row) row.n++;
      else rows.push({ top: r.top, n: 1 });
    }
    const counts = rows.map((r) => r.n);
    const w = list.clientWidth;
    const out = [];
    if (items.length * 180 + (items.length - 1) * 24 <= w && rows.length > 1) out.push(`${items.length} events fit in one row of ${w} px but stand as ${counts.join(" + ")}`);
    if (Math.max(...counts) - Math.min(...counts) > 1) out.push(`the events stand as ${counts.join(" + ")}, not spread evenly`);
    return out;
  });
}

/**
 * REPORT-H6 H38 (SPEC 8 draft 17): the same action carries the same label on
 * every page. Collects the label of each action in the page's content: the
 * buttons that lead to a page (data-nav) and the ones that open an account.
 * The navigation tabs and the header mark are the navigation, not actions.
 */
const actionLabels = new Map();
async function collectActions(page, where) {
  const found = await page.evaluate(() =>
    [...document.querySelectorAll("main button[data-nav], #dialog button[data-nav], main #openaccount, main #openyouraccount, [data-howitworks]")]
      .filter((b) => b.getBoundingClientRect().width > 0)
      // H25 (SPEC 8b "Account page"): the levels card's row "With Breaker" leads to the comparison as a row of
      // values (where Breaker sells and what that does), not as a labelled action; the action is the green card's link.
      .filter((b) => !b.matches(".levels .withbreaker"))
      // H25 (SPEC 8b Navigation): the comparison's way back reads "Account" from 900 px and is "a back arrow labelled
      // Back to account" below; the SPEC names both, so the arrow's label is not a second label for the action.
      .filter((b) => !b.matches(".cmphead .backarrow"))
      // H25 (SPEC 8b): the top bar's help button is an icon; its label is its aria-label ("How it works").
      .map((b) => [b.dataset.nav ? `go to ${b.dataset.nav}` : b.matches("[data-howitworks]") ? "open How it works" : "open an account", b.textContent.trim() || (b.getAttribute("aria-label") ?? "")]),
  );
  for (const [action, label] of found) {
    if (!actionLabels.has(action)) actionLabels.set(action, new Map());
    const m = actionLabels.get(action);
    if (!m.has(label)) m.set(label, where);
  }
}

async function sideways(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** H121 (H22, on review): the Rule line's value stands where the other lines' values stand, also when the sentence beside it wraps. */
async function valuesAligned(page) {
  return page.evaluate(() => {
    // Beside its label: where the permission's value stands. Too wide to stand beside it (320 px): flush with the label below it.
    const xs = [...document.querySelectorAll("main .statusline")].map((l) => {
      const sp = l.querySelector("span").getBoundingClientRect(), b = l.querySelector("b").getBoundingClientRect();
      return { label: l.querySelector("span").textContent.trim(), x: Math.round(b.left), beside: b.top < sp.bottom, labelX: Math.round(sp.left) };
    });
    const rule = xs.find((x) => x.label === "Rule"), perm = xs.find((x) => x.label === "Trading permission");
    if (!rule || !perm) return "no Rule or permission line";
    if (rule.beside && perm.beside && Math.abs(rule.x - perm.x) > 1) return `the Rule line's value starts at ${rule.x} px, the permission's at ${perm.x} px`;
    if (!rule.beside && Math.abs(rule.x - rule.labelX) > 1) return `the Rule line's value wraps to ${rule.x} px, its label starts at ${rule.labelX} px`;
    return null;
  });
}

/** H128 (H23): a tag ("Earlier arming (nonce …)", "Local example") stands flush with the lines of its entry; the receipt's below its title. */
async function tagsFlush(page) {
  return page.evaluate(() => {
    const off = [];
    for (const ev of document.querySelectorAll("main .event")) {
      const tag = ev.querySelector(".tag"), b = ev.querySelector("b");
      if (tag && b && Math.abs(tag.getBoundingClientRect().left - b.getBoundingClientRect().left) > 1)
        off.push(`log tag "${tag.textContent.trim()}" starts ${Math.round(tag.getBoundingClientRect().left - b.getBoundingClientRect().left)} px from its title`);
    }
    const rt = document.querySelector("main .receipt .tag"), h2 = document.querySelector("main .receipt h2");
    if (rt && h2 && Math.abs(rt.getBoundingClientRect().left - h2.getBoundingClientRect().left) > 1)
      off.push(`receipt tag starts ${Math.round(rt.getBoundingClientRect().left - h2.getBoundingClientRect().left)} px from the title`);
    return off;
  });
}

/**
 * H124 (H23): a receipt below another block (the rule's summary, "No rule armed") stands as far from it as one
 * panel from the next (.panel+.panel, 14 px), not against it.
 */
async function receiptGap(page) {
  return page.evaluate(() => {
    const r = document.querySelector("main .receipt"), prev = r?.previousElementSibling;
    if (!r || !prev) return null;
    const gap = Math.round(r.getBoundingClientRect().top - prev.getBoundingClientRect().bottom);
    return Math.abs(gap - 14) > 1 ? `the receipt stands ${gap} px below the block above it (${prev.className}), expected 14 px as between panels` : null;
  });
}

/** The live activity page from the recorded trip (measure/live-activity.ts), seven states. */
async function liveActivity(page, vp, stateChecks) {
  if (existsSync(join(dist, "measure/live-activity.html"))) {
    const SIG = "3eqmajdh5dD6PdszJYypEgYzSYxVCdmVimRQmevsKp6wxpfXuG7AgMGF7DfvHkLM3wrveyFmmboP2byCEwGfnqLr";
    const LIVE = {
      armed: { want: ["Rule armed", "Armed", "Granted (1 order)", "buy back up to 0.5405 BTC", "Minimum fill0.0001 BTC", "Maximum buy price101% of the mark at execution", "Shown in the keeper's own log", "Fixture, not a live account"], links: 0 },
      executed: { want: ["Executed once", "The rule is used up. To stay protected, arm a new rule.", "Used up", "Position (recorded)0.5405 BTC short → flat", "Maintenance margin (recorded)$349.30 → $0.00", "Effective collateral (recorded)$3,509 → $3,490", "0.0001–0.5405 BTC", "Buffer before execution", "Buffer immediately after execution"], links: 3, receipt: "Bought back 0.5405 of 0.5405 BTC", rows: ["Bought back 0.5405 of 0.5405 BTC"] },
      expired: { want: ["Rule expired", "Expired", "can no longer execute", "arming a new rule replaces it", "Preview a rule"], links: 0 },
      leftover: { want: ["No rule armed", "Granted, rule disarmed (arming nonce 7)", "Connect wallet"], links: 0 },
      unreadable: { want: ["Executed once", "Details could not be read from the transaction log.", "Account buffer now"], links: 3, receipt: "Bought back BTC", rows: ["Bought back BTC"] },
      // H124 (SPEC 8.3 draft 36): the receipt stays after a new arming and after disarming, tagged as its log row. The
      // recording holds no arm entry of nonce 7, so that arming is unknown: no nonce in the tag, quantities in lots.
      rearmed: { want: ["Rule armed", "Armed", "Granted (1 order)", "Account buffer now", "Earlier arming", "Buffer before execution", "Position (recorded)5405 lots short → flat"], links: 3, receipt: "Bought back 5405 of 5405 lots", rows: ["Bought back 5405 of 5405 lots"], tag: "Earlier arming", lots: true },
      disarmed: { want: ["No rule armed", "Earlier arming", "Buffer before execution", "Position (recorded)5405 lots short → flat"], links: 3, receipt: "Bought back 5405 of 5405 lots", rows: ["Bought back 5405 of 5405 lots"], tag: "Earlier arming", lots: true },
    };
    for (const [state, c] of Object.entries(LIVE)) {
      const where = `${vp.name} live ${state}`;
      await page.goto("about:blank");
      await page.goto(`${base}/measure/live-activity.html#${state}`);
      await page.waitForFunction((s) => document.body.dataset.ready === s, state, { timeout: 5000 }).catch(() => fail(where, "the fixture page did not render"));
      const t = await page.evaluate(() => document.querySelector("main")?.textContent ?? "");
      for (const w of c.want) if (!t.includes(w)) fail(where, `lacks "${w}"`);
      if (!c.lots && /\blots\b/.test(t)) fail(where, "shows raw lots although the market's decimals are known");
      if (c.lots && /\blots\b/.test(t.split("Activity log")[0].split("Execution receipt")[0])) fail(where, "shows lots outside the receipt of the unknown arming");
      if (c.tag !== undefined) {
        const tags = await page.evaluate(() => ({ receipt: document.querySelector("main .receipt .tag")?.textContent.trim() ?? null, rows: [...document.querySelectorAll("main .event .tag")].map((x) => x.textContent.trim()) }));
        if (tags.receipt !== c.tag || !tags.rows.includes(c.tag)) fail(where, `tags: receipt ${JSON.stringify(tags.receipt)}, rows ${JSON.stringify(tags.rows)}, expected ${JSON.stringify(c.tag)} on both`);
        if (/Buffer immediately after execution<|The rule is used up/.test(await page.evaluate(() => document.querySelector("main .statuslines")?.innerHTML ?? ""))) fail(where, "the status lines speak of the earlier execution");
      }
      for (const f of await tagsFlush(page)) fail(where, f);
      const gap = await receiptGap(page);
      if (gap) fail(where, gap);
      if (/Asset \d/.test(t)) fail(where, "names the market by its asset id");
      if (/not running|is running/.test(t)) fail(where, "states whether the keeper runs");
      // H117/H118 (SPEC 8.3 draft 35), H22 ledger: the receipt's title and the log rows' titles exactly and apart
      // (both read "Bought back 0.5405 of 0.5405 BTC"; was "Bought back 0.5405 BTC" and "Position reduced" in the text).
      if (c.receipt) {
        const off = await valuesAligned(page);
        if (off) fail(where, off);
        const titles = await page.evaluate(() => ({ receipt: document.querySelector("main .receipt h2")?.textContent.trim() ?? null, rows: [...document.querySelectorAll("main .event b")].map((b) => b.textContent.trim()) }));
        if (titles.receipt !== c.receipt) fail(where, `receipt title ${JSON.stringify(titles.receipt)}, expected ${JSON.stringify(c.receipt)}`);
        if (JSON.stringify(titles.rows) !== JSON.stringify(c.rows)) fail(where, `log row titles ${JSON.stringify(titles.rows)}, expected ${JSON.stringify(c.rows)}`);
      }
      const links = await page.evaluate((sig) => document.querySelectorAll(`main a[href="https://explorer.solana.com/tx/${sig}"]`).length, SIG);
      if (links !== c.links) fail(where, `${links} links to the recorded transaction, expected ${c.links}`);
      await stateChecks(where);
      for (const f of await plainChecks(page)) fail(where, f);
      // H34: the live page carries the transaction links, which the sample's pages do not have.
      if ((vp.name === "1260" || vp.name === "390") && state === "executed") for (const f of await controlStates(page, where)) fail(`${where} controls`, f);
      if (vp.name !== "320") await page.screenshot({ path: join(screens, `${vp.name}-live-${state}.png`), fullPage: true });
    }
  }

}

for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("request", (r) => {
    if (!r.url().startsWith(base)) external.push(r.url());
  });
  const phone = vp.width <= 650;
  const stateChecks = async (where) => {
    const over = await sideways(page);
    if (over > 0) fail(where, `scrolls sideways by ${over}px`);
    if (phone) {
      const small = await page.evaluate(() =>
        [...document.querySelectorAll("main button, main input, main select, main summary, header button")]
          .filter((e) => e.offsetParent !== null && !e.closest("dialog"))
          // A checkbox inside its label: the label is the target (it toggles the box).
          .map((e) => ({ e: (e.id || e.className || e.tagName) + " " + (e.textContent || "").trim().slice(0, 30), h: (e.matches("input[type=checkbox]") && e.closest("label") ? e.closest("label") : e).getBoundingClientRect().height }))
          .filter((x) => x.h < 44),
      );
      for (const t of small) fail(where, `touch target ${t.h.toFixed(0)}px: ${t.e}`);
    }
    for (const c of await lowContrast(page)) fail(where, `text contrast ${c.ratio.toFixed(2)}:1 (needs ${c.need}): "${c.text}"`);
    for (const w of await wordFindings(page)) fail(where, w);
    for (const o of await chartOverlaps(page)) fail(where, o);
    for (const e of await eventRows(page)) fail(where, e);
    for (const b of await marketBreaks(page)) fail(where, b);
    for (const m of await markerAxis(page)) fail(where, m);
    await collectActions(page, where);
  };
  for (const pg of PAGES) {
    const where = `${vp.name} ${pg.name}`;
    await open(page, pg.hash);
    const over = await sideways(page);
    if (over > 0) fail(where, `scrolls sideways by ${over}px`);
    if (phone) {
      const nav = await page.evaluate(() => {
        const n = document.querySelector(".tabs");
        if (!n) return null;
        const r = n.getBoundingClientRect();
        const tabs = [...n.querySelectorAll(".tab")].map((t) => ({ text: t.textContent.trim(), icon: !!t.querySelector("svg") && getComputedStyle(t.querySelector("svg")).display !== "none" }));
        return { pos: getComputedStyle(n).position, bottom: r.bottom, tabs };
      });
      if (!nav) fail(where, "no .tabs navigation");
      else {
        if (nav.pos !== "fixed" || Math.abs(nav.bottom - vp.height) > 1) fail(where, `navigation not fixed at the bottom (${nav.pos}, bottom ${nav.bottom})`);
        if (nav.tabs.length !== 3 || nav.tabs.some((t) => !t.text || !t.icon)) fail(where, `navigation tabs need text and icon: ${JSON.stringify(nav.tabs)}`);
      }
      const small = await page.evaluate(() =>
        [...document.querySelectorAll("main button, main input, main select, main summary, header button")]
          .filter((e) => e.offsetParent !== null && !e.closest("dialog"))
          .map((e) => ({ e: (e.id || e.className || e.tagName) + " " + (e.textContent || "").trim().slice(0, 30), h: (e.matches("input[type=checkbox]") && e.closest("label") ? e.closest("label") : e).getBoundingClientRect().height }))
          .filter((x) => x.h < 44),
      );
      for (const s of small) fail(where, `touch target ${s.h.toFixed(0)}px: ${s.e}`);
      const tiny = await page.evaluate(() =>
        [...document.querySelectorAll("main input, main select")].filter((e) => e.offsetParent !== null && e.type !== "range" && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.name),
      );
      for (const t of tiny) fail(where, `input text below 16px: ${t}`);
      // Open a collapsed chart before measuring its text.
      await page.evaluate(() => document.querySelectorAll("details.chartbox").forEach((d) => (d.open = true)));
      await page.waitForTimeout(150); // the chart is drawn on the toggle event
      const chartText = await page.evaluate(() =>
        [...document.querySelectorAll("main svg text")]
          .filter((t) => t.getBoundingClientRect().width > 0)
          .map((t) => ({ s: t.textContent, px: parseFloat(getComputedStyle(t).fontSize) * t.getScreenCTM().a }))
          .filter((x) => x.px < 10.95),
      );
      for (const t of chartText) fail(where, `chart text ${t.px.toFixed(1)}px: ${t.s}`);
      if ((pg.name === "stress" || pg.name === "compare") && !(await page.evaluate(() => [...document.querySelectorAll("main svg text")].some((t) => t.getBoundingClientRect().width > 0))))
        fail(where, "no chart drawn");
    }
    for (const c of await lowContrast(page)) fail(where, `text contrast ${c.ratio.toFixed(2)}:1 (needs ${c.need}): "${c.text}"`);
    for (const w of await wordFindings(page)) fail(where, w);
    for (const h of await heroRow(page)) fail(where, h);
    if (pg.name === "stress") {
      // Review H9: a visible button in the page head opens the account dialog; the account name link stays.
      // H108 (draft 34): the button reads "Load your account" and the window it opens has the same title.
      // H25 ledger (SPEC 8b): below 900 px on the page after the button to the rule page, from 900 px at the sidebar's foot.
      const btn = page.locator(vp.width < 900 ? ".phoneacts button:visible" : "header .navopen:visible", { hasText: "Load your account" });
      if (!(await btn.count()) || !(await btn.first().isVisible())) fail(where, `no visible "Load your account" button ${vp.width < 900 ? "on the page" : "in the sidebar"}`);
      else {
        await btn.first().click();
        const open = await page.evaluate(() => {
          const d = document.querySelector("#dialog");
          return !!d?.open && !!d.querySelector("input") && d.querySelector("h2")?.textContent === "Load your account";
        });
        if (!open) fail(where, '"Load your account" does not open the account dialog titled "Load your account"');
        await page.keyboard.press("Escape");
      }
      // REPORT-H15 task 2 (H78): below 700 px the breadcrumb with the account link is hidden for the sample.
      // H89 (SPEC 8 "Said once", draft 31): on the stress test the sample has no breadcrumb at any width;
      // "Load your account" (checked above) opens the dialog there. Other pages: as before.
      const sampleShown = await page.evaluate(() => document.body.classList.contains("sample"));
      if (sampleShown && pg.name === "stress") {
        if (await page.locator("#accountlink").isVisible()) fail(where, "the sample shows a breadcrumb on the stress test");
      } else if (vp.width >= 700 && !(await page.locator("#accountlink").isVisible())) fail(where, "the account name link is gone");
    }
    for (const f of await plainChecks(page)) fail(where, f);
    for (const f of await headerChecks(page, vp.width)) fail(where, f);
    for (const m of await markerAxis(page)) fail(where, m);
    for (const f of await saidOnce(page, vp.width)) fail(where, f);
    for (const b of await marketBreaks(page)) fail(where, b);
    if (pg.name === "rule") for (const f of await worstEdge(page)) fail(where, f);
    for (const o of await chartOverlaps(page)) fail(where, o);
    for (const e of await eventRows(page)) fail(where, e);
    await collectActions(page, where);
    if (pg.name === "stress") {
      for (const f of await firstVisitChecks(page, vp, true)) fail(where, f);
      for (const f of await positionLabels(page, vp.width)) fail(where, f);
      for (const f of await noNoteBeside(page)) fail(where, f);
      // REPORT-H15 task 6 (H82): the checks above ran with the folds closed; open them and run again.
      for (const f of await stressFolds(page, vp.width, true)) fail(where, f);
      if (vp.width < 700) {
        for (const f of await plainChecks(page)) fail(`${where} folds open`, f);
        for (const f of await positionLabels(page, vp.width)) fail(`${where} folds open`, f);
        await stateChecks(`${where} folds open`);
        await page.screenshot({ path: join(screens, `${vp.name}-stress-open.png`), fullPage: true });
        await open(page, "");
      }
      for (const f of await stressLayout(page, vp.width)) fail(where, f);
      for (const f of await valueFit(page)) fail(where, f);
      // H25 ledger (SPEC 8b): the legend's rows carry the stops' notes; the chart always draws both lines with the
      // sale's label and the liquidation level with the rule (in the chart or its legend).
      for (const f of await stressContent(page, {
        finding: "This account can be liquidated before either stop triggers.",
        events: ["1 Liquidation level SOL −6.2%", "2 NVDA stop $143.30 SOL −7.0% 0.8 percentage points after the liquidation level", "3 SOL stop $66.30 SOL −8.0% 1.8 percentage points after the liquidation level"],
        chart: ["Breaker sells 200 SOL at SOL −2.8%", "With the rule: SOL −7.6%"],
        lines: ["Without a rule", "With the proposed rule (trigger 2.20×)"],
      }))
        fail(where, f);
    }
    if (pg.name === "rule") for (const f of await ruleScreenChecks(page, vp)) fail(where, f);
    if (pg.name === "rule") {
      const t = await page.evaluate(() => document.querySelector("main")?.textContent ?? "");
      if (!t.includes("mainnet values, read from chain on 2 December 2026")) fail(where, 'price cap source is not "mainnet values, read from chain on 2 December 2026"');
      if (!t.includes("Permission you grant on Phoenix")) fail(where, 'no heading "Permission you grant on Phoenix"');
      // SPEC 8b: on the sample the main button is "Load your account to arm" and opens the address form.
      const main = await page.evaluate(() => document.querySelector("#loadtoarm")?.textContent.trim() ?? null);
      if (main !== "Load your account to arm") fail(where, `the sample's main button is ${JSON.stringify(main)}`);
      // H25: the trigger's label names its field: a click on its text focuses the field and changes nothing.
      // Click the label's own text (its first word), not the label's centre, which can fall on the − button.
      const word = await page.evaluate(() => {
        const l = document.querySelector("label[for=threshold]");
        l.scrollIntoView({ block: "center" });
        const rg = document.createRange();
        rg.setStart(l.firstChild, 0);
        rg.setEnd(l.firstChild, "Trigger".length);
        const r = rg.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await page.mouse.click(word.x, word.y);
      const lab = await page.evaluate(() => ({ v: document.querySelector("#threshold").value, focus: document.activeElement?.id, name: document.querySelector("#threshold").labels?.[0]?.htmlFor }));
      if (lab.v !== "2.2" || lab.focus !== "threshold" || lab.name !== "threshold") fail(where, `a click on the trigger's label gives ${JSON.stringify(lab)}`);
      // SPEC 8b: − and + move the trigger by 0.05 and the dark area follows.
      await page.click('[data-threshold-step="1"]');
      const up = await page.evaluate(() => ({ v: document.querySelector("#threshold").value, s: document.querySelector("#summary").textContent }));
      if (up.v !== "2.25" || !up.s.includes("below 2.25×")) fail(where, `+ gives ${JSON.stringify(up.v)}, the dark area ${up.s.includes("below 2.25×") ? "follows" : "does not follow"}`);
      await page.click('[data-threshold-step="-1"]');
      const down = await page.evaluate(() => document.querySelector("#threshold").value);
      if (down !== "2.20") fail(where, `− after + gives ${JSON.stringify(down)}, not "2.20"`);
      // SPEC 8b: a segment of the expiry changes the date the page shows.
      await page.click("label[for=days-1], #days .segment:first-child");
      const until = await page.evaluate(() => document.querySelector("#summary").textContent.match(/Until (\S+)/)?.[1] ?? "");
      const today = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
      if (until !== today) fail(where, `after "1 day" the dark area says until ${until}, not ${today}`);
      // SPEC 8b: below 900 px the row "What you sign" opens a sheet that asks nothing; closing changes nothing.
      if (vp.width < 900) {
        await page.click("#whatyousign");
        const sheet = await page.evaluate(() => {
          const d = document.querySelector("#dialog");
          const r = d.getBoundingClientRect();
          return { open: d.open, title: d.querySelector("h2")?.textContent.trim(), bottom: Math.round(r.bottom), width: Math.round(r.width), vh: innerHeight, vw: document.documentElement.clientWidth,
            asks: !!d.querySelector("[data-sign], #confirmDemo"), perm: d.textContent.includes("Permission you grant on Phoenix"), dep: !!d.querySelector(".deployrow"), scrollTop: d.scrollTop };
        });
        if (!sheet.open || sheet.title !== "What you sign") fail(where, 'the row "What you sign" does not open it');
        else {
          if (!(Math.abs(sheet.bottom - sheet.vh) <= 1 && Math.abs(sheet.width - sheet.vw) <= 1)) fail(where, `"What you sign" is not a sheet at the bottom (${sheet.width}×… ending at ${sheet.bottom} of ${sheet.vh})`);
          if (sheet.asks) fail(where, 'the sheet opened from the row has a button that arms or asks the wallet');
          if (!sheet.perm || !sheet.dep) fail(where, "the sheet lacks the permission or the deployment row");
          if (sheet.scrollTop !== 0) fail(where, `the sheet opens scrolled by ${sheet.scrollTop} px`);
          for (const f of await plainChecks(page)) fail(`${where} sheet`, f);
          await page.click("#cancelDialog");
          const after = await page.evaluate(() => ({ open: document.querySelector("#dialog").open, hash: location.hash }));
          if (after.open || after.hash !== "#rule") fail(where, `closing the sheet leaves ${after.open ? "it open" : after.hash}`);
        }
      }
      await open(page, "#rule");
    }
    await page.screenshot({ path: join(screens, `${vp.name}-${pg.name}.png`), fullPage: true });
    // H25 ledger (SPEC 8b): the run with the checkbox "Show the effect of the proposed rule" switched on is gone
    // with the checkbox; the chart always shows both lines (checked above).
  }

  // REPORT-H6 H33: the comparison in all three steps, at every width.
  for (const step of ["start", "sale", "outcome"]) {
    const where = `${vp.name} compare ${step}`;
    await open(page, "#compare");
    await page.click(`[data-step=${step}]`);
    // Leave the button, so its hover state (H34) has faded before the fill is read.
    await page.mouse.move(1, 1);
    await page.waitForTimeout(300);
    for (const f of await compareLayout(page, vp.width, step)) fail(where, f);
    for (const f of await diffSurface(page)) fail(where, f);
    for (const f of await saidOnce(page, vp.width)) fail(where, f);
    for (const f of await compareFold(page, vp.width, "Neither stop level is reached at this step.")) fail(where, f);
    await stateChecks(where);
    // REPORT-H15 task 6 (H82): below 700 px open the stops list (keyboard) and check again.
    if (vp.width < 700 && (await page.locator("#foldcstops").isVisible())) {
      await page.focus("#foldcstops");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(100);
      if ((await page.getAttribute("#foldcstops", "aria-expanded")) !== "true" || !(await page.locator(".stopstates").isVisible())) fail(where, "the stops list does not open from the keyboard");
      await stateChecks(`${where} stops open`);
    }
    for (const f of await plainChecks(page)) fail(where, f);
    await page.screenshot({ path: join(screens, `${vp.name}-compare-${step}.png`), fullPage: true });
  }

  // A real account's stress test (review H10): measure/stress-account.html,
  // values of the owner's demo account (REVIEW-app-keeper.md), and long values.
  if (existsSync(join(dist, "measure/stress-account.html"))) {
    for (const state of ["owner", "owner-rule", "long", "wide"]) {
      const where = `${vp.name} account ${state}`;
      await page.goto("about:blank");
      await page.goto(`${base}/measure/stress-account.html#${state}`);
      await page.waitForFunction((s) => document.body.dataset.ready === s, state, { timeout: 5000 }).catch(() => fail(where, "the fixture page did not render"));
      for (const h of await valueFit(page)) fail(where, h);
      await stateChecks(where);
      for (const f of await plainChecks(page)) fail(where, f);
      for (const f of await stressLayout(page, vp.width)) fail(where, f);
      for (const f of await stressContent(page, {})) fail(where, f);
      for (const f of await firstVisitChecks(page, vp, false)) fail(where, f);
      for (const f of await positionLabels(page, vp.width)) fail(where, f);
      for (const f of await noNoteBeside(page)) fail(where, f);
      for (const f of await stressFolds(page, vp.width, false)) fail(where, f);
      if (vp.width < 700) {
        for (const f of await plainChecks(page)) fail(`${where} folds open`, f);
        await stateChecks(`${where} folds open`);
      }
      if (state === "owner") await page.screenshot({ path: join(screens, `${vp.name}-account-stress.png`), fullPage: true });
      if (state === "owner-rule") await page.screenshot({ path: join(screens, `${vp.name}-account-stress-rule.png`), fullPage: true });
    }
  }
  // A real account's rule screen (review H11 to H14): measure/rule-account.html,
  // the owner's documented values through ruleScreenHtml and the real gate.
  if (existsSync(join(dist, "measure/rule-account.html"))) {
    const where = `${vp.name} account rule`;
    await page.goto("about:blank");
    await page.goto(`${base}/measure/rule-account.html`);
    await page.waitForFunction(() => document.body.dataset.ready === "owner", null, { timeout: 5000 }).catch(() => fail(where, "the fixture page did not render"));
    await stateChecks(where);
    for (const f of await plainChecks(page)) fail(where, f);
    for (const f of await ruleScreenChecks(page, vp)) fail(where, f);
    await page.screenshot({ path: join(screens, `${vp.name}-account-rule.png`), fullPage: true });
  }
  // The live activity page from the recorded trip (measure/live-activity.ts), at every width.
  await liveActivity(page, vp, stateChecks);
  if (vp.extra) {
    await ctx.close();
    continue;
  }

  // The comparison at 390x844 without scrolling (REPORT-H6: the check that both stop rows show above
  // the fold belonged to the old layout, where the stops stood above the chart; draft 17 puts them below
  // the chart, as drawn. Now: the outcome in money and the step row show without scrolling.)
  if (vp.name === "390") {
    await open(page, "#compare");
    await page.evaluate(() => window.scrollTo(0, 0));
    const fold = await page.evaluate(() => {
      const navTop = document.querySelector(".tabs")?.getBoundingClientRect().top ?? innerHeight;
      // H25 (SPEC 8b): the title, the step control and the chosen step's line; and the outcome's three cards.
      return [["the title", "main h1"], ["the step row", ".steps"], ["the chosen step's line", ".stepnow"], ["the cards", ".cmpcards"]].map(([n, sel]) => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return { n, ok: !!r && r.top >= 0 && r.bottom <= navTop };
      });
    });
    for (const f of fold) if (!f.ok) fail("390 compare", `${f.n} is not visible without scrolling`);
    await page.screenshot({ path: join(screens, "390-compare-viewport.png") });
  }

  // "Test NVDA at its stop": one state, no values of the comparison path left on screen.
  {
    await open(page, "#compare");
    await page.click("#nvdatest");
    const t = await page.evaluate(() => document.querySelector("main")?.textContent ?? "");
    for (const want of ["NVDA −5.0% / SOL 0.0%", "NVDA reaches its stop level; SOL does not", "1.78×", "2.09×", "Stop level reached"])
      if (!t.includes(want)) fail(`${vp.name} nvda test`, `lacks "${want}"`);
    // The step buttons name their own moves ("SOL −6.4%: with and without the rule"); the stale check reads the rest (REPORT-H6).
    // REPORT-H11 task 9 (H62): the headline names the end of the path and is the same in every state;
    // only that exact sentence is taken out, any other "SOL −6.4%" still fails.
    // H25 ledger (SPEC 8b): the page's parts stand in main .cmp; the title "With and without a rule" names no value.
    const rest = await page.evaluate(() => [...(document.querySelector("main .cmp") ?? document.querySelector("main")).children].filter((e) => !e.matches(".steps")).map((e) => e.textContent).join(" "));
    for (const stale of ["SOL −6.4%", "0.91×", "1.39×", "$1,642", "$2,128", "before either stop"]) if (rest.includes(stale)) fail(`${vp.name} nvda test`, `still shows "${stale}"`);
    // REPORT-H14 task 6 (H76), SPEC 8.1 (draft 28): no block on what the sale cost in the NVDA test.
    if (await page.evaluate(() => !!document.querySelector(".salecost") || /What the sale (will )?cost/.test(document.querySelector("main").textContent)))
      fail(`${vp.name} nvda test`, 'shows the block "What the sale cost"');
    if (await sideways(page)) fail(`${vp.name} nvda test`, "scrolls sideways");
    await page.screenshot({ path: join(screens, `${vp.name}-compare-nvda-test.png`), fullPage: true });
  }

  // The full flow: sample -> rule -> "Arm demo rule" (local, no wallet) -> activity.
  {
    await open(page, "");
    await page.click(".torule:visible >> nth=0"); // H25: the head's button from 900 px, the page's below
    await page.click("#arm");
    const dlg = await page.evaluate(() => document.querySelector("#dialog")?.textContent ?? "");
    if (!/Nothing is signed or sent, and no wallet is asked/.test(dlg)) fail(`${vp.name} flow`, "the demo confirm step does not say it is local");
    if (!dlg.includes("Permission you grant on Phoenix")) fail(`${vp.name} flow`, 'the confirm step has no heading "Permission you grant on Phoenix"');
    // SPEC 8b: at every arming "What you sign" opens before the wallet; below 900 px as a sheet from the bottom.
    const confirm = await page.evaluate(() => {
      const d = document.querySelector("#dialog"), r = d.getBoundingClientRect();
      return { title: d.querySelector("h2")?.textContent.trim(), bottom: Math.round(r.bottom), width: Math.round(r.width), vh: innerHeight, vw: document.documentElement.clientWidth, scrollTop: d.scrollTop };
    });
    // The values that get signed are read first: the sheet opens at its top (not scrolled to its button).
    if (confirm.scrollTop !== 0) fail(`${vp.name} flow`, `the confirm step opens scrolled by ${confirm.scrollTop} px, not at its top`);
    if (confirm.title !== "What you sign") fail(`${vp.name} flow`, `the confirm step is titled ${JSON.stringify(confirm.title)}, not "What you sign"`);
    if (vp.width < 900 && !(Math.abs(confirm.bottom - confirm.vh) <= 1 && Math.abs(confirm.width - confirm.vw) <= 1)) fail(`${vp.name} flow`, "on the phone the confirm step is not a sheet at the bottom");
    for (const w of await wordFindings(page)) fail(`${vp.name} flow confirm`, w);
    // REPORT-H12 task 6 (H66), SPEC 8 (draft 27): the sentences of the dialog before signing are body
    // text; the text sizes are checked while it is open (plainChecks reads an open dialog's text).
    for (const f of await plainChecks(page)) fail(`${vp.name} flow confirm`, f);
    await page.click("#confirmDemo");
    await page.waitForTimeout(100);
    const at = await page.evaluate(() => ({ hash: location.hash, text: document.querySelector("main")?.textContent ?? "" }));
    if (at.hash !== "#activity") fail(`${vp.name} flow`, `after "Arm demo rule" the page is ${at.hash || "stress"}, not activity`);
    for (const want of ["Armed", "Granted (1 order)", "Local example"]) if (!at.text.includes(want)) fail(`${vp.name} flow`, `armed activity lacks "${want}"`);
    if (at.text.includes("Executed once")) fail(`${vp.name} flow`, "shows an execution right after arming");
    for (const id of ["#demofill", "#demothin", "#demorevoke"]) if (!(await page.$(id))) fail(`${vp.name} flow`, `armed activity has no ${id}`);
    await page.click("#demothin");
    const thin = await page.evaluate(() => document.querySelector("main")?.textContent ?? "");
    if (!thin.includes("Available 159 SOL, minimum 160 SOL. Rule stays armed.")) fail(`${vp.name} flow`, "thin liquidity is not declined with the amounts");
    await stateChecks(`${vp.name} flow armed`);
    await page.screenshot({ path: join(screens, `${vp.name}-flow-armed.png`), fullPage: true });
    await page.click("#demofill");
    const done = await page.evaluate(() => document.querySelector("main")?.textContent ?? "");
    for (const want of ["Executed once", "Used up", "SOL −2.8%", "2.18×", "2.54×", "recorded at execution", "The rule is used up. To stay protected, arm a new rule.", "Buffer before execution", "Buffer immediately after execution"])
      if (!done.includes(want)) fail(`${vp.name} flow`, `activity after "Simulate fill" lacks "${want}"`);
    for (const f of await activityLayout(page, vp.width)) fail(`${vp.name} flow executed`, f);
    // REPORT-H11 task 5 (H58), SPEC 8.3 (draft 25): the log shows the newest entry first.
    const order = await page.evaluate(() => [...document.querySelectorAll(".event b")].map((b) => b.textContent.trim()));
    // H117/H118 (draft 35), H22 ledger: receipt and newest row "Sold 200 of 400 SOL", each checked exactly (was "Position reduced").
    const receiptTitle = await page.evaluate(() => document.querySelector("main .receipt h2")?.textContent.trim() ?? null);
    const off = await valuesAligned(page);
    if (off) fail(`${vp.name} flow executed`, off);
    for (const f of await tagsFlush(page)) fail(`${vp.name} flow executed`, f);
    if (receiptTitle !== "Sold 200 of 400 SOL") fail(`${vp.name} flow`, `the receipt's title is ${JSON.stringify(receiptTitle)}, expected "Sold 200 of 400 SOL"`);
    if (order[0] !== "Sold 200 of 400 SOL" || order.at(-1) !== "Rule armed") fail(`${vp.name} flow`, `the activity log is not newest first: ${order.join(" / ")}`);
    await stateChecks(`${vp.name} flow executed`);
    // REPORT-H12 task 7 (H67), SPEC 8 (draft 27): the titles of the log entries ("Sold 200 of 400 SOL", was "Position reduced",
    // "Execution refused. Nothing changed.", "Rule armed") are body text; checked after the fill.
    for (const f of await plainChecks(page)) fail(`${vp.name} flow executed`, f);
    await page.screenshot({ path: join(screens, `${vp.name}-flow-activity.png`), fullPage: true });

    // Arm again, then revoke locally (the executed activity page has no button to the rule page: through the navigation).
    await page.click("[data-nav=rule]:visible >> nth=-1");
    await page.click("#arm");
    await page.click("#confirmDemo");
    await page.waitForTimeout(100);
    await page.click("#demorevoke");
    const rev = await page.evaluate(() => document.querySelector("main")?.textContent ?? "");
    for (const want of ["Revoked", "Rule disarmed, permission revoked", "Demo rule disarmed"]) if (!rev.includes(want)) fail(`${vp.name} flow revoke`, `lacks "${want}"`);
    if (await page.$("#demofill")) fail(`${vp.name} flow revoke`, "Simulate fill still offered after revoke");
    await stateChecks(`${vp.name} flow revoked`);
    await page.screenshot({ path: join(screens, `${vp.name}-flow-revoked.png`), fullPage: true });
  }

  // One long error text on the rule screen.
  await open(page, "#rule");
  await page.evaluate(() => {
    const el = document.querySelector("#error") ?? document.querySelector("main").appendChild(Object.assign(document.createElement("div"), { id: "error", className: "error" }));
    el.textContent =
      "The transaction failed on chain: " + JSON.stringify({ InstructionError: [2, { Custom: 7031 }] }) + " 3eqmajdh5dD6PdszJYypEgYzSYxVCdmVimRQmevsKp6wxpfXuG7AgMGF7DfvHkLM3wrveyFmmboP2byCEwGfnqLr. The rule stays armed and nothing changed in the account.";
  });
  const overErr = await sideways(page);
  if (overErr > 0) fail(`${vp.name} rule`, `long error text scrolls sideways by ${overErr}px`);
  await page.screenshot({ path: join(screens, `${vp.name}-rule-long-error.png`), fullPage: true });

  // REPORT-H6 H36: with a long account indicator the header stays on one line. H25 (SPEC 8b): at every width;
  // from 900 px the sidebar does not scroll sideways and keeps "How it works", below that the top bar stays
  // on one line and keeps its help button.
  {
    await open(page, "");
    await page.evaluate(() => {
      document.getElementById("envlabel").textContent = "Account Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU";
      window.dispatchEvent(new Event("resize"));
    });
    await page.waitForTimeout(150);
    const long = await page.evaluate(() => {
      const head = document.querySelector("header.global");
      const side = innerWidth >= 900;
      const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none";
      const kids = [head.querySelector(".brand"), head.querySelector(".env"), head.querySelector(".howtop")].filter(vis);
      const mids = kids.map((e) => (e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 2);
      const how = head.querySelector(side ? ".howhead" : ".howtop");
      return {
        oneLine: side || mids.every((m) => Math.abs(m - mids[0]) <= 4),
        overflow: head.scrollWidth > head.clientWidth + 1 || kids.some((e) => e.getBoundingClientRect().right > innerWidth + 0.5),
        how: vis(how),
      };
    });
    if (!long.oneLine || long.overflow) fail(`${vp.name} header long account`, "the header does not stay on one line");
    if (!long.how) fail(`${vp.name} header long account`, '"How it works" is gone from the header');
  }

  // REPORT-H6 H34: every kind of control answers hover, press and keyboard focus, on every page.
  if (vp.name === "1260" || vp.name === "390") {
    for (const pg of PAGES) {
      await open(page, pg.hash);
      for (const f of await controlStates(page, `${vp.name} ${pg.name}`)) fail(`${vp.name} ${pg.name} controls`, f);
    }
  }

  // Keyboard pass on desktop: reach the comparison button and the slider with a visible focus ring.
  if (vp.name === "1260") {
    await open(page, "");
    const seen = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const f = await page.evaluate(() => {
        const e = document.activeElement;
        if (!e || e === document.body) return null;
        const cs = getComputedStyle(e);
        return { id: e.id, text: (e.textContent || "").trim().slice(0, 40), tag: e.tagName, ring: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2 };
      });
      if (!f) continue;
      seen.push(f);
      if (!f.ring) fail("1260 keyboard", `no visible focus ring on ${f.tag} ${f.id || f.text}`);
    }
    if (!seen.some((f) => f.id === "shock")) fail("1260 keyboard", "the slider was not reached with Tab");
    const target = seen.findIndex((f) => /Compare with and without Breaker/.test(f.text));
    if (target < 0) fail("1260 keyboard", "the comparison button was not reached with Tab");
    else {
      await open(page, "");
      for (let i = 0; i <= target; i++) await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(200);
      if (!(await page.evaluate(() => location.hash === "#compare"))) fail("1260 keyboard", "Enter on the comparison button did not open it");
    }
    console.log("keyboard order:", seen.map((f) => f.id || f.text).filter(Boolean).slice(0, 20).join(" | "));
  }
  await ctx.close();
}

// Review H11: the rule form's number fields show a dot and accept a comma,
// in an English and a German browser. Typed with the keyboard.
for (const locale of ["en-US", "de-DE"]) {
  const where = `1260 rule ${locale}`;
  const ctx = await browser.newContext({ viewport: { width: 1260, height: 900 }, deviceScaleFactor: 1, locale });
  const page = await ctx.newPage();
  await open(page, "#rule");
  const fields = ["threshold", "max", "min", "limit"];
  const shown = await page.evaluate((ids) => ids.map((id) => [id, document.getElementById(id)?.type, document.getElementById(id)?.value]), fields);
  for (const [id, type] of shown) if (type === "number") fail(where, `#${id} is a number field: the browser shows its own decimal separator`);
  for (const [field, typed, want, text] of [
    ["threshold", "2,5", "2.5", "below 2.50×"],
    ["limit", "1,25", "1.25", "98.75% of the mark"],
  ]) {
    try {
      const choicesBefore = await page.evaluate(() => document.getElementById("choices")?.textContent ?? "");
      await page.click(`#${field}`, { clickCount: 3 });
      await page.keyboard.press("Control+A");
      await page.keyboard.type(typed);
      await page.waitForTimeout(100);
      const v = await page.evaluate((id) => document.getElementById(id).value, field);
      if (v !== want) fail(where, `typed "${typed}" into #${field}, the field shows "${v}" (want "${want}")`);
      const summary = await page.evaluate(() => document.querySelector("#summary")?.textContent ?? "");
      if (!summary.includes(text)) fail(where, `typed "${typed}" into #${field}, the consequence does not say "${text}"`);
      // Review H14c: the buffer after the sale follows the trigger as it is typed.
      const choicesAfter = await page.evaluate(() => document.getElementById("choices")?.textContent ?? "");
      if (field === "threshold" && choicesAfter === choicesBefore) fail(where, "the buffer after the sale per position did not follow the new trigger");
    } catch (e) {
      fail(where, `typing "${typed}" into #${field} failed: ${String(e.message).split(String.fromCharCode(10))[0]}`);
    }
  }
  await ctx.close();
}

// SPEC 8: with reduced motion nothing moves or fades (REPORT-H6 H34).
{
  const ctx = await browser.newContext({ viewport: { width: 1260, height: 900 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  for (const pg of PAGES) {
    await open(page, pg.hash);
    for (const f of await reducedMotion(page)) fail(`1260 ${pg.name} reduced motion`, f);
  }
  await ctx.close();
}
// REPORT-H6 H29 (SPEC 8.1 draft 17): opening an account keeps the visitor on the page they are on, and
// while it loads the stress test, the rule page and the activity page show a loading state with no
// values of the sample. Every request outside the app is held here and never answered: nothing leaves
// the machine, and the load stays in progress for the check and the screenshot.
for (const vp of [{ name: "1920", width: 1920, height: 1080 }, { name: "390", width: 390, height: 844 }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  await ctx.route((url) => !url.href.startsWith(base), () => new Promise(() => {}));
  const page = await ctx.newPage();
  // H25 ledger (SPEC 8b): the rule page is titled "Your rule", the activity page "Activity" (were "Configure rule", "Rule activity").
  // H26 ledger (H133, SPEC 8b draft 40): the document titles are "Breaker — Account" and "Breaker — Your rule" (were "Stress test", "Rule").
  // H36 (SPEC 8c "Names", H156): the account page is headed "Account" also while loading (was "Account stress test").
  for (const [hash, want, title, h1] of [["", "", "Account", "Account"], ["#compare", "", "Account", "Account"], ["#rule", "#rule", "Your rule", "Your rule"], ["#activity", "#activity", "Activity", "Activity"]]) {
    const where = `${vp.name} opening an account from ${hash || "#stress"}`;
    await open(page, hash);
    // REPORT-H15 task 2 (H78): below 700 px the sample hides the breadcrumb with the account link on the
    // stress test and the comparison. The stress test opens the dialog with "Load your account"; the
    // comparison has no control for it below 700 px, so that case is not run there (REPORT-H15).
    // H25 (SPEC 8b Navigation): from 900 px "Load your account" stands at the sidebar's foot on every page.
    // H25 ledger (SPEC 8b "Rule page"): on the sample the rule page's main button "Load your account to arm" opens the
    // address form; it replaces the rule page's "Load your account" below 700 px (said once).
    const opener = (await page.locator("#accountlink").isVisible()) ? "#accountlink" : (await page.locator("#openyouraccount").isVisible()) ? "#openyouraccount" : (await page.locator("#navopenaccount").isVisible()) ? "#navopenaccount" : (await page.locator("#loadtoarm").isVisible()) ? "#loadtoarm" : (await page.locator("#openaccount").isVisible()) ? "#openaccount" : null;
    // H25 ledger (SPEC 8b "Activity page"): the head carries the chip "Local example, nothing on chain"; the sample's
    // activity page opens the dialog with its own "Load your account" (#openaccount), as the narrow head's button did.
    // H99 (SPEC 8 "Said once", draft 33): below 700 px the rule and activity pages carry "Load your account"
    // where the breadcrumb is not shown, so the check applies to the stress test, the rule page and the
    // activity page again. The comparison gets no control below 700 px (owner, Nachtrag 24; SPEC draft 34,
    // line 158, names three pages): it is opened from the stress test and leads back there by "Back to stress
    // test" and the bottom navigation, where the button stands.
    if (!opener) {
      // H25 (SPEC 8b "Comparison"): the comparison's head carries the way back, no breadcrumb; below 900 px it has
      // no control for the dialog (from 900 px the sidebar's), as it had none below 700 px before.
      if (vp.width < 900 && hash === "#compare") continue;
      fail(where, "no control opens the account dialog");
      continue;
    }
    await page.click(opener);
    // H25: only "What you sign" is a sheet; the address form stays the centred dialog of section 8.
    if (await page.evaluate(() => document.querySelector("#dialog").classList.contains("signsheet"))) fail(where, "the address form opens as the sign sheet");
    await page.fill("#addr", "Cy2kRRYbLWnBN6bwgTbwk5xJ7tim8561xD8fAreMYETU");
    await page.click("#lookupform button[type=submit]");
    await page.waitForTimeout(200);
    const at = await page.evaluate(() => ({
      hash: location.hash,
      title: document.title,
      h1: document.querySelector("main h1")?.textContent.trim(),
      text: document.querySelector("main").innerText,
      busy: !!document.querySelector("main [aria-busy=true]"),
      env: document.getElementById("envlabel").textContent,
    }));
    if (at.title !== `Breaker — ${title}` || at.h1 !== h1) fail(where, `the page is "${at.title}" with "${at.h1}", not "${title}" with "${h1}"`);
    if (at.hash !== want) fail(where, `the address says ${at.hash || "#stress"}, the page is ${title}`);
    if (!at.busy || !at.text.includes("Loading account")) fail(where, "no loading state while the account loads");
    for (const v of ["Sample", "sample", "NVDA", "3.11", "5,900", "Armed", "Granted", "Executed"]) if (at.text.includes(v)) fail(where, `the loading page shows "${v}"`);
    if (at.env !== "Loading account") fail(where, `the account indicator reads "${at.env}"`);
    for (const f of await plainChecks(page)) fail(where, f);
    if (hash === "#activity") await page.screenshot({ path: join(screens, `${vp.name}-activity-loading.png`), fullPage: true });
  }
  await ctx.close();
}

console.log("actions and their labels:");
for (const [action, labels] of actionLabels) {
  console.log(`  ${action}: ${[...labels.keys()].map((l) => `"${l}"`).join(", ")}`);
  if (labels.size > 1) fail("labels", `"${action}" is labelled ${[...labels].map(([l, w]) => `"${l}" (${w})`).join(" and ")}`);
}
// REPORT-H7 task 1, SPEC 8 (draft 19): the way to the rule page reads "Preview a rule" while the
// account on screen cannot be armed. This build has no deployed program (the chain is not
// reachable), so every page must preview. "Set up a rule" is proved in test/labels.test.ts and
// test/live-activity.test.ts: the browser shows it only after the deploy.
const toRule = actionLabels.get("go to rule");
if (!toRule) fail("labels", "no page offers the way to the rule page");
else for (const [l, w] of toRule) if (l !== "Preview a rule") fail("labels", `the way to the rule page reads "${l}" (${w}) without a deployed program; want "Preview a rule"`);
console.log("controls (hover / pressed / focus):");
for (const [kind, s] of controlInventory) console.log(`  ${kind}: ${s.hover ? "hover" : "NO hover"}, ${s.pressed ? "pressed" : "NO pressed"}, ${s.focus ? "focus" : "NO focus"} (${s.pages.length} pages)`);

await browser.close();
server.close();
if (external.length) fail("network", `requests outside the app: ${[...new Set(external)].join(", ")}`);
if (failures.length) {
  console.log(`FAIL ${failures.length}`);
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
console.log("PASS all layout checks");
