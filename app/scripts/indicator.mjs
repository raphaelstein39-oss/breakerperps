// H132 (Auftrag H26, SPEC 8b "Navigation", draft 40): the account indicator's text is never cut.
// H134 (Auftrag H27, SPEC 8b draft 41): where one line does not fit, the text wraps onto a second line inside the
// top bar; it is never cut, not even with an ellipsis. At 320 px every label of the indicator takes two lines
// (with the text kept on one line they were 110 to 133 px wide in an indicator 102 px wide inside, measured on
// 9fc0f75); from 360 px they take one line, as in H26.
// Shared by app-layout.mjs (the sample, 320 to 1440 px) and arm-check.mjs (a loaded account at 320 and 360 px).
//
// readIndicator(page) measures, in the window as it is:
//   - the text as shown (innerText: what is drawn, not textContent);
//   - scrollWidth/clientWidth and scrollHeight/clientHeight of #envlabel and of each parent up to the header (top
//     bar or sidebar);
//   - the drawn text's own boxes, line by line, against the inside of the indicator (its box less border and
//     padding), sideways and up and down: a text cut by overflow still lays out at its full size, so it runs past
//     that edge;
//   - the indicator's box against the header's box, against "How it works" (the 44 px button below 900 px, the link
//     from 900 px) and against the brand;
//   - the number of lines and the font size of #envlabel and of the indicator.
// indicatorFaults(g, expected, lines) gives one line per fault; none means the check passed.

export const SAMPLE_WIDE = "Sample account, simulated";
export const SAMPLE_NARROW = "Sample, simulated";
export const sampleText = (w) => (w < 400 ? SAMPLE_NARROW : SAMPLE_WIDE);
/** The lines every label of the indicator takes at a window width (H134): two at 320 px, one from 360 px. */
export const indicatorLines = (w) => (w < 360 ? 2 : 1);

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
      chain.push({ name: e.id ? `#${e.id}` : `${e.tagName.toLowerCase()}.${[...e.classList].join(".")}`, sw: e.scrollWidth, cw: e.clientWidth, sh: e.scrollHeight, ch: e.clientHeight, display: getComputedStyle(e).display });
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
      text: {
        left: Math.min(...rects.map((r) => r.left)),
        right: Math.max(...rects.map((r) => r.right)),
        top: Math.min(...rects.map((r) => r.top)),
        bottom: Math.max(...rects.map((r) => r.bottom)),
        lines: new Set(rects.map((r) => Math.round(r.top))).size,
      },
      inner: {
        left: eb.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft),
        right: eb.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight),
        top: eb.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop),
        bottom: eb.bottom - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingBottom),
      },
      env: eb,
      head: box(head),
      how: how && box(how).width > 0 ? box(how) : null,
      brand: box(brand),
      font: { label: parseFloat(getComputedStyle(label).fontSize), env: parseFloat(cs.fontSize) },
      side,
      vw: innerWidth,
    };
  });

const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

export function indicatorFaults(g, expected, lines = 1) {
  const out = [];
  if (g.shown !== expected) out.push(`reads "${g.shown}", expected "${expected}"`);
  for (const c of g.chain) {
    if (c.sw > c.cw) out.push(`${c.name} (${c.display}) has scrollWidth ${c.sw} > clientWidth ${c.cw}`);
    if (c.sh > c.ch) out.push(`${c.name} (${c.display}) has scrollHeight ${c.sh} > clientHeight ${c.ch}`);
  }
  if (g.text.right > g.inner.right + 0.5 || g.text.left < g.inner.left - 0.5)
    out.push(`the text (${g.text.left.toFixed(1)}-${g.text.right.toFixed(1)}) runs past the inside of the indicator (${g.inner.left.toFixed(1)}-${g.inner.right.toFixed(1)}): cut`);
  if (g.text.top < g.inner.top - 0.5 || g.text.bottom > g.inner.bottom + 0.5)
    out.push(`the text (top ${g.text.top.toFixed(1)}, bottom ${g.text.bottom.toFixed(1)}) runs above or below the inside of the indicator (${g.inner.top.toFixed(1)}-${g.inner.bottom.toFixed(1)}): cut`);
  if (g.env.top < g.head.top - 0.5 || g.env.bottom > g.head.bottom + 0.5 || g.env.left < g.head.left - 0.5 || g.env.right > g.head.right + 0.5)
    out.push(`the indicator (${g.env.left}-${g.env.right}, ${g.env.top}-${g.env.bottom}) is not inside the header (${g.head.left}-${g.head.right}, ${g.head.top}-${g.head.bottom})`);
  if (g.text.lines !== lines) out.push(`the text takes ${g.text.lines} line(s), expected ${lines}`);
  if (!g.how) out.push('"How it works" is not drawn');
  else if (overlap(g.env, g.how)) out.push(`the indicator (${g.env.left}-${g.env.right}) overlaps "How it works" (${g.how.left}-${g.how.right})`);
  if (overlap(g.env, g.brand)) out.push(`the indicator (${g.env.left}-${g.env.right}) overlaps the brand (${g.brand.left}-${g.brand.right})`);
  if (g.font.label < 14 || g.font.env < 14) out.push(`font ${g.font.label}/${g.font.env} px, below 14 px`);
  return out;
}

export const indicatorSummary = (g) =>
  `"${g.shown}", ${g.text.lines} line(s), text ${g.text.left.toFixed(0)}-${g.text.right.toFixed(0)} x ${g.text.top.toFixed(0)}-${g.text.bottom.toFixed(0)} ` +
  `in ${g.inner.left.toFixed(0)}-${g.inner.right.toFixed(0)} x ${g.inner.top.toFixed(0)}-${g.inner.bottom.toFixed(0)}, ` +
  `indicator ${g.env.left.toFixed(0)}-${g.env.right.toFixed(0)} x ${g.env.top.toFixed(0)}-${g.env.bottom.toFixed(0)} in header ${g.head.top.toFixed(0)}-${g.head.bottom.toFixed(0)}, ` +
  `brand to ${g.brand.right.toFixed(0)}, How it works ${g.how ? `${g.how.left.toFixed(0)}-${g.how.right.toFixed(0)}` : "none"}, ${g.font.env} px`;
