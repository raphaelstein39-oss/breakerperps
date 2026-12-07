// What this checks: nothing by itself; measures the account indicator in the top bar for app-layout.mjs and arm-check.mjs.
//
// H132 (Auftrag H26, SPEC 8b "Navigation", draft 40): the account indicator's text is never cut.
// H134 (Auftrag H27, draft 41): where one line does not fit, the text wraps onto a second line inside the top bar.
// H135 (Auftrag H28, draft 42): below 360 px the top bar's brand shows only its mark; the word stays for screen
// readers. H136 (same): the indicator breaks only at a space, never inside the shortened wallet address or inside
// "read-only". With the brand's word gone below 360 px every label fits on one line there.
// H28 ledger: H27 expected two lines at 320 px; draft 42 expects one line below 360 px. From 360 px the labels of
// H27 keep one line; only the two wide addresses ("GMWm…QWMD", "WWWW…WWWW") may take two.
// Shared by app-layout.mjs (the sample and labels put in by the check, 320 to 1440 px) and arm-check.mjs (a loaded
// account at 320 and 360 px).
//
// readIndicator(page) measures, in the window as it is:
//   - the text as shown (innerText: what is drawn, not textContent) and the text of each drawn line;
//   - scrollWidth/clientWidth and scrollHeight/clientHeight of #envlabel and of each parent up to the header (top
//     bar or sidebar);
//   - the drawn text's own boxes against the inside of the indicator (its box less border and padding), sideways
//     and up and down: a text cut by overflow still lays out at its full size, so it runs past that edge;
//   - the indicator's box against the header's box, against "How it works" (the 44 px button below 900 px, the link
//     from 900 px) and against the brand;
//   - the font size of #envlabel and of the indicator.
// indicatorFaults(g, expected, lines) gives one line per fault; none means the check passed.
// readBrand(page) and brandFaults(b) do the same for the brand (H135).

export const SAMPLE_WIDE = "Sample account, simulated";
export const SAMPLE_NARROW = "Sample, simulated";
export const sampleText = (w) => (w < 400 ? SAMPLE_NARROW : SAMPLE_WIDE);
/** The wide addresses of Auftrag H28 point 3: only these may take two lines, and only from 360 px. */
export const WIDE_ADDRESSES = ["GMWm…QWMD", "WWWW…WWWW"];
/** [fewest, most] lines a label may take at a window width (H135, H136). */
export const indicatorLines = (w, text = "") => (w < 360 ? [1, 1] : WIDE_ADDRESSES.some((a) => text.includes(a)) ? [1, 2] : [1, 1]);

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
    // The drawn lines, character by character: a character with no box (hidden, or a collapsed space) joins
    // the line before it.
    const lines = [];
    let lastTop = null;
    const walk = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      for (let i = 0; i < n.data.length; i++) {
        const c = document.createRange();
        c.setStart(n, i);
        c.setEnd(n, i + 1);
        const r = [...c.getClientRects()][0];
        if (!r) continue;
        const top = Math.round(r.top);
        if (lastTop === null || Math.abs(top - lastTop) > 2) lines.push("");
        lastTop = top;
        lines[lines.length - 1] += n.data[i];
      }
    }
    const cs = getComputedStyle(env);
    const eb = box(env);
    return {
      shown: label.innerText.replace(/\s+/g, " ").trim(),
      html: label.innerHTML,
      lineTexts: lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean),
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
      nobr: [...label.querySelectorAll(".nobr")].map((e) => getComputedStyle(e).whiteSpace),
      side,
      vw: innerWidth,
    };
  });

const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

export function indicatorFaults(g, expected, lines = [1, 1]) {
  const [few, most] = Array.isArray(lines) ? lines : [lines, lines];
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
  if (g.text.lines < few || g.text.lines > most) out.push(`the text takes ${g.text.lines} line(s), expected ${few === most ? few : `${few} to ${most}`}`);
  // H136: every break is at a space. Joined with one space, the drawn lines give the text back; a break inside a
  // word ("read-" / "only", "Cy2k…" / "YETU") does not.
  if (g.lineTexts.length > 1) {
    if (g.lineTexts.join(" ") !== g.shown) out.push(`a line breaks inside a word: ${g.lineTexts.map((l) => `"${l}"`).join(" / ")}`);
    if (g.lineTexts.slice(0, -1).some((l) => l.endsWith("read-"))) out.push('a line ends after "read-"');
    const addr = g.shown.match(/^Wallet (\S+)$/)?.[1];
    if (addr && !g.lineTexts.some((l) => l.includes(addr))) out.push(`the address "${addr}" is split across lines`);
  }
  if (g.nobr.some((ws) => ws !== "nowrap")) out.push(`a .nobr piece of the indicator computes white-space ${g.nobr.join(", ")}, not nowrap`);
  if (!g.how) out.push('"How it works" is not drawn');
  else if (overlap(g.env, g.how)) out.push(`the indicator (${g.env.left}-${g.env.right}) overlaps "How it works" (${g.how.left}-${g.how.right})`);
  if (overlap(g.env, g.brand)) out.push(`the indicator (${g.env.left}-${g.env.right}) overlaps the brand (${g.brand.left}-${g.brand.right})`);
  if (g.font.label < 14 || g.font.env < 14) out.push(`font ${g.font.label}/${g.font.env} px, below 14 px`);
  return out;
}

export const indicatorSummary = (g) =>
  `"${g.shown}", ${g.text.lines} line(s)${g.lineTexts.length > 1 ? ` (${g.lineTexts.map((l) => `"${l}"`).join(" / ")})` : ""}, text ${g.text.left.toFixed(0)}-${g.text.right.toFixed(0)} x ${g.text.top.toFixed(0)}-${g.text.bottom.toFixed(0)} ` +
  `in ${g.inner.left.toFixed(0)}-${g.inner.right.toFixed(0)} x ${g.inner.top.toFixed(0)}-${g.inner.bottom.toFixed(0)}, ` +
  `indicator ${g.env.left.toFixed(0)}-${g.env.right.toFixed(0)} x ${g.env.top.toFixed(0)}-${g.env.bottom.toFixed(0)} in header ${g.head.top.toFixed(0)}-${g.head.bottom.toFixed(0)}, ` +
  `brand to ${g.brand.right.toFixed(0)}, How it works ${g.how ? `${g.how.left.toFixed(0)}-${g.how.right.toFixed(0)}` : "none"}, ${g.font.env} px`;

/** The brand button of the header: its word's box and style, its mark, and its accessible name (by role). */
export async function readBrand(page) {
  const b = await page.evaluate(() => {
    const brand = document.querySelector("header.global .brand");
    const mark = brand.querySelector(".logo");
    // The word: the span of H135, or (before it) the button's own text node.
    const span = brand.querySelector(".brandword");
    let word;
    if (span) {
      const r = span.getBoundingClientRect();
      const cs = getComputedStyle(span);
      word = { width: r.width, height: r.height, position: cs.position, clipPath: cs.clipPath, clip: cs.clip, display: cs.display, visibility: cs.visibility, text: span.textContent };
    } else {
      const t = [...brand.childNodes].find((n) => n.nodeType === 3 && n.data.trim());
      const rg = document.createRange();
      if (t) rg.selectNodeContents(t);
      const r = t ? rg.getBoundingClientRect() : { width: 0, height: 0 };
      word = { width: r.width, height: r.height, position: "static", clipPath: "none", clip: "auto", display: "inline", visibility: "visible", text: t ? t.data.trim() : "" };
    }
    const m = mark.getBoundingClientRect();
    return { word, mark: { width: m.width, height: m.height }, vw: innerWidth };
  });
  const snap = await page.locator("header.global .brand").ariaSnapshot();
  b.name = snap.match(/button "([^"]*)"/)?.[1] ?? `(no button name in ${JSON.stringify(snap)})`;
  b.byRole = await page.locator("header.global").getByRole("button", { name: BRAND_NAME, exact: true }).count();
  return b;
}

/** The brand's accessible name since H25 (aria-label in index.html); H135 keeps it. */
export const BRAND_NAME = "Breaker, account";

export function brandFaults(b) {
  const out = [];
  const hidden = b.word.width <= 1 && b.word.height <= 1;
  if (b.vw < 360) {
    if (!hidden) out.push(`the brand's word "${b.word.text}" is drawn ${b.word.width.toFixed(0)}x${b.word.height.toFixed(0)} px below 360 px`);
    if (b.word.display === "none" || b.word.visibility === "hidden") out.push(`the brand's word is hidden with display ${b.word.display}, visibility ${b.word.visibility}: screen readers lose it too`);
    if (b.word.position !== "absolute" || b.word.clipPath !== "inset(50%)") out.push(`the brand's word is not clipped (position ${b.word.position}, clip-path ${b.word.clipPath})`);
  } else {
    if (b.word.width < 30 || b.word.height < 10) out.push(`the brand's word is not shown from 360 px (${b.word.width.toFixed(0)}x${b.word.height.toFixed(0)} px)`);
    if (b.word.clipPath !== "none") out.push(`the brand's word is clipped from 360 px (clip-path ${b.word.clipPath})`);
  }
  if (b.word.text !== "Breaker") out.push(`the brand's word reads "${b.word.text}"`);
  if (b.mark.width < 20 || b.mark.height < 20) out.push(`the brand's mark is ${b.mark.width}x${b.mark.height} px`);
  if (b.name !== BRAND_NAME) out.push(`the brand button's accessible name is "${b.name}", expected "${BRAND_NAME}"`);
  if (b.byRole !== 1) out.push(`getByRole("button", { name: "${BRAND_NAME}" }) finds ${b.byRole} in the header`);
  return out;
}

export const brandSummary = (b) =>
  `brand word "${b.word.text}" ${b.word.width.toFixed(0)}x${b.word.height.toFixed(0)} px (position ${b.word.position}, clip-path ${b.word.clipPath}), mark ${b.mark.width.toFixed(0)} px, name "${b.name}"`;
