// What this does: renders the favicon and the link preview image from the Breaker mark. Not a check.
//
// Makes the favicon and the link preview image from the Breaker mark
// (REPORT-H6 H37, SPEC 8 draft 17):
//   app/public/favicon.svg         the mark from design/logo/breaker-mark.svg on #17271D
//   app/public/favicon-32.png      the same, 32 x 32
//   app/public/apple-touch-icon.png  the same, 180 x 180, full bleed
//   app/public/og.png              1200 x 630 on #17271D: the mark, "Breaker" and the line
// Rendered in Chromium (playwright-core, as for measure-layout.mjs) with the
// app's own Inter. Run from the repo root:
//   node app/scripts/make-icons.mjs
// playwright-core comes from PLAYWRIGHT_CORE (path to its index.mjs), by
// default ~/breaker-tools/node_modules/playwright-core.

import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const pub = join(root, "app/public");
const BG = "#17271D"; // --dark-0, the header
const MARK = "#8FD3A8"; // --logo, the mark in the header
const TITLE = "#EEF2EA"; // --on-dark
const LINE = "#B4C2B6"; // --on-dark-2
const MOTTO = "Stops watch one price. Breaker watches the whole account.";

// The mark's outline only; the design file's metadata is not copied.
const source = await readFile(join(root, "design/logo/breaker-mark.svg"), "utf8");
const d = source.match(/<path[^>]* d="([^"]+)"/)?.[1];
const box = source.match(/viewBox="([^"]+)"/)?.[1]?.split(/\s+/).map(Number);
if (!d || !box) throw new Error("design/logo/breaker-mark.svg: no path or viewBox");
const [, , mw, mh] = box;

/** The mark on the dark green, in a square of `size` (rounded corners unless full bleed). */
const icon = (size, bleed) => {
  const h = size * 0.6875; // 22 of 32
  const s = h / mh;
  const x = (size - mw * s) / 2, y = (size - h) / 2;
  const r = bleed ? 0 : size * 0.22;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${+r.toFixed(2)}" fill="${BG}"/><path transform="translate(${+x.toFixed(3)} ${+y.toFixed(3)}) scale(${+s.toFixed(5)})" fill="${MARK}" fill-rule="evenodd" d="${d}"/></svg>`;
};

await writeFile(join(pub, "favicon.svg"), icon(32, false) + "\n");

const font = (await readFile(join(pub, "fonts/inter-var.woff2"))).toString("base64");
const css = `@font-face{font-family:Inter;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}html,body{margin:0;background:transparent}`;
const og = `<!doctype html><style>${css}
  .card{width:1200px;height:630px;background:${BG};display:flex;align-items:center;gap:64px;padding:0 112px;box-sizing:border-box;font-family:Inter,sans-serif}
  .card svg{flex:none;width:${(220 * mw) / mh}px;height:220px}
  h1{margin:0;font-size:120px;font-weight:650;letter-spacing:-.035em;color:${TITLE};line-height:1}
  p{margin:28px 0 0;font-size:42px;line-height:1.25;color:${LINE};max-width:760px}
</style><div class="card"><svg viewBox="0 0 ${mw} ${mh}"><path fill="${MARK}" fill-rule="evenodd" d="${d}"/></svg><div><h1>Breaker</h1><p>${MOTTO}</p></div></div>`;

const pw = await import(process.env.PLAYWRIGHT_CORE ?? join(homedir(), "breaker-tools/node_modules/playwright-core/index.mjs"));
const browser = await pw.chromium.launch();
const shot = async (html, w, h, out, omitBackground) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(pub, out), clip: { x: 0, y: 0, width: w, height: h }, omitBackground });
  await page.close();
};
const page = (svg, size) => `<!doctype html><style>${css}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`;
await shot(page(icon(32, false), 32), 32, 32, "favicon-32.png", true);
await shot(page(icon(180, true), 180), 180, 180, "apple-touch-icon.png", false);
await shot(og, 1200, 630, "og.png", false);
await browser.close();
console.log("make-icons: favicon.svg, favicon-32.png, apple-touch-icon.png, og.png written to app/public");
