// H132 (Auftrag H26, SPEC 8b "Navigation", draft 40): the account indicator's text is never cut.
// Shared by app-layout.mjs (the sample, 360 to 1440 px) and arm-check.mjs (a loaded account at 360 px).
//
// readIndicator(page) measures, in the window as it is:
//   - the text as shown (innerText: what is drawn, not textContent);
//   - scrollWidth and clientWidth of #envlabel and of each parent up to the header (top bar or sidebar);
//   - the drawn text's own boxes against the inside of the indicator (its box less border and padding):
//     a text cut by overflow still lays out at its full width, so it runs past that edge;
//   - the indicator's box against "How it works" (the 44 px button below 900 px, the link from 900 px) and the brand;
//   - the font size of #envlabel and of the indicator.
// indicatorFaults(g, expected) gives one line per fault; none means the check passed.

export const SAMPLE_WIDE = "Sample account, simulated";
export const SAMPLE_NARROW = "Sample, simulated";
export const sampleText = (w) => (w < 400 ? SAMPLE_NARROW : SAMPLE_WIDE);

export const readIndicator = (page) =>
  page.evaluate(() => {
    const label = document.getElementById("envlabel");
    const env = label.closest(".env");
    const head = label.closest("header.global");
    const side = innerWidth >= 900;
    const how = head.querySelector(side ? ".howhead" : ".howtop");
    const brand = head.querySelector(".brand");
    const box = (e) => {
      const r = e.getBoundingClientRect();
      return { left: +r.left.toFixed(1), right: +r.right.toFixed(1), top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), width: +r.width.toFixed(1) };
    };
    const chain = [];
    for (let e = label; e; e = e.parentElement) {
      chain.push({ name: e.id ? `#${e.id}` : `${e.tagName.toLowerCase()}.${[...e.classList].join(".")}`, sw: e.scrollWidth, cw: e.clientWidth, display: getComputedStyle(e).display });
      if (e === head) break;
    }
    const rg = document.createRange();
    rg.selectNodeContents(label);
    const rects = [...rg.getClientRects()].filter((r) => r.width > 0);
    const cs = getComputedStyle(env);
    const eb = box(env);
    return {
      shown: label.innerText.replace(/\s+/g, " ").trim(),
      chain,
      text: { left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)), lines: new Set(rects.map((r) => Math.round(r.top))).size },
      inner: { left: eb.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), right: eb.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) },
      env: eb,
      how: how && box(how).width > 0 ? box(how) : null,
      brand: box(brand),
      font: { label: parseFloat(getComputedStyle(label).fontSize), env: parseFloat(cs.fontSize) },
      side,
      vw: innerWidth,
    };
  });

const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

export function indicatorFaults(g, expected) {
  const out = [];
  if (g.shown !== expected) out.push(`reads "${g.shown}", expected "${expected}"`);
  for (const c of g.chain) if (c.sw > c.cw) out.push(`${c.name} (${c.display}) has scrollWidth ${c.sw} > clientWidth ${c.cw}`);
  if (g.text.right > g.inner.right + 0.5 || g.text.left < g.inner.left - 0.5)
    out.push(`the text (${g.text.left.toFixed(1)}-${g.text.right.toFixed(1)}) runs past the inside of the indicator (${g.inner.left.toFixed(1)}-${g.inner.right.toFixed(1)}): cut`);
  if (!g.side && g.text.lines > 1) out.push(`the text wraps onto ${g.text.lines} lines in the top bar`);
  if (!g.how) out.push('"How it works" is not drawn');
  else if (overlap(g.env, g.how)) out.push(`the indicator (${g.env.left}-${g.env.right}) overlaps "How it works" (${g.how.left}-${g.how.right})`);
  if (overlap(g.env, g.brand)) out.push(`the indicator (${g.env.left}-${g.env.right}) overlaps the brand (${g.brand.left}-${g.brand.right})`);
  if (g.font.label < 14 || g.font.env < 14) out.push(`font ${g.font.label}/${g.font.env} px, below 14 px`);
  return out;
}

export const indicatorSummary = (g) =>
  `"${g.shown}", text ${g.text.left.toFixed(0)}-${g.text.right.toFixed(0)} in ${g.inner.left.toFixed(0)}-${g.inner.right.toFixed(0)}, ` +
  `indicator ${g.env.left.toFixed(0)}-${g.env.right.toFixed(0)}, How it works ${g.how ? `${g.how.left.toFixed(0)}-${g.how.right.toFixed(0)}` : "none"}, ${g.font.env} px`;
