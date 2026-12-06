// One SVG renderer for the stress test and the comparison (moved from main.ts
// for REPORT-H5 H20, so the measurement's fixture page draws the same chart).
// The SVG is drawn at its container's width, so 14 units are 14 px on every
// screen.

import { esc, keep } from "./html";

export interface Pt {
  s: number;
  b: number;
}

export interface ChartSpec {
  max: number;
  top: number;
  cut: string;
  lines: { pts: Pt[]; cls: string; label?: { text: string; cls: string } }[];
  /** Label of the area below 1.00× (drawn as a flat band). */
  zone?: string;
  hlines: { v: number; cls: string; label: string; lcls: string; left?: boolean }[];
  vline?: { s: number; label: string };
  /** A vertical dashed line per stop level, labelled above the plot. */
  vstops?: { s: number; label: string }[];
  /** Numbered markers: the same numbers as the event list. */
  markers?: { n: number; s: number; b: number; cls: string }[];
  dots: { s: number; b: number; cls: string }[];
  pill?: { s: number; text: string };
  xTick: (v: number) => string;
  xLabel: string;
  aria: string;
  /** The stress test's larger chart. */
  tall?: boolean;
  /** An upper limit for the height (the stress test from 1200 px, H90). */
  maxH?: number;
  /**
   * H25 (SPEC 8b): the Account page's chart height from its width (0.40 of the card's width) from 520 px; below
   * that 300 px as the tall chart. Left out by the comparison, whose chart keeps its rules.
   */
  heightOf?: (W: number) => number;
  /**
   * H25 (SPEC 8b): labelled points without a number: where Breaker sells ("Breaker sells 200 SOL at SOL −2.8%") and
   * the liquidation level with the rule. Each label is placed where it touches no other label, marker or line,
   * or named in the legend below the chart, as the other labels inside the plot.
   */
  notes?: { s: number; b: number; text: string; cls: string; open?: boolean }[];
}

export function drawChart(el: HTMLElement | null, c: ChartSpec): void {
  if (!el) return;
  // The stress chart (tall) may be narrower than the comparison's 260 px minimum: at 320 px it is 244 px wide.
  const W = Math.max(c.tall ? 200 : 260, Math.round(el.clientWidth || 600));
  const drawn = c.heightOf ? (W < 520 ? 300 : c.heightOf(W)) : c.tall ? (W < 520 ? 300 : Math.round(Math.min(420, Math.max(320, W * 0.36)))) : W < 520 ? 220 : 250;
  const H = c.maxH ? Math.min(drawn, c.maxH) : drawn;
  // REPORT-H6 H26: the axis labels stand far enough below the axis that a marker on it (radius 11) clears them.
  const L = 40, R = W - 8, T = c.tall ? 44 : 30, B = H - (c.xLabel ? 48 : 34);
  const x = (v: number) => L + ((R - L) * v) / c.max;
  const y = (v: number) => T + ((B - T) * (c.top - Math.max(0, Math.min(c.top, v)))) / c.top;
  const d = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.s).toFixed(1)} ${y(p.b).toFixed(1)}`).join(" ");
  const text = (xx: number, yy: number, str: string, cls: string, anchor = "start", extra = "") =>
    `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" text-anchor="${anchor}" class="${cls}"${extra}>${esc(str)}</text>`;
  // The comparison keeps its anchor for the sale line (as before REPORT-H5).
  const anchorAt = (xx: number) => (c.tall ? (xx > W * 0.8 ? "end" : xx < W * 0.2 ? "start" : "middle") : xx > W * 0.6 ? "end" : "middle");
  const narrow = !!c.tall && W < 560;
  // Labels above the plot (the scenario first, then the stops) never overlap: a label that would is
  // named in the legend below the chart instead (SPEC 8.1 draft 17); its line and its number stay.
  const legend: { text: string; cls: string }[] = [];
  const taken: [number, number][] = [];
  const topLabel = (xx: number, str: string, cls: string, lg: string): string => {
    const anchor = anchorAt(xx);
    const w = str.length * 7.6;
    const x0 = anchor === "end" ? xx - w : anchor === "middle" ? xx - w / 2 : xx;
    if (taken.some(([a, b]) => x0 < b + 8 && x0 + w > a - 8)) {
      legend.push({ text: str, cls: lg });
      return "";
    }
    taken.push([x0, x0 + w]);
    return text(xx, T - 14, str, cls, anchor, ` data-legend="${lg}"`);
  };
  const step = c.top <= 4 ? 1 : c.top <= 8 ? 2 : 3;
  let svg = "";
  // Labels inside the plot carry data-place: the browser places them where they touch no other label,
  // marker or line (placeLabels), or names them in the legend.
  if (c.zone) {
    svg += `<rect x="${L}" y="${y(1).toFixed(1)}" width="${R - L}" height="${(B - y(1)).toFixed(1)}" class="zone"/>`;
    svg += text(L + 8, B - 10, c.zone, "t-zone", "start", ` data-place="zone" data-legend="lg-zone"`);
  }
  for (let v = 0; v <= c.top - 0.3; v += step) svg += `<path d="M${L} ${y(v)}H${R}" class="grid"/>${text(L - 8, y(v) + 5, v + "×", "ax", "end")}`;
  for (const h of c.hlines)
    svg += `<path d="M${L} ${y(h.v)}H${R}" class="${h.cls}"/>${
      h.label
        ? h.left
          ? text(L + 4, y(h.v) + 18, h.label, h.lcls)
          : c.tall
            ? text(L + 8, y(h.v) - 8, h.label, h.lcls, "start", ` data-place="hline" data-y="${y(h.v).toFixed(1)}" data-legend="lg-${h.cls.replace(/^l-/, "")}"`)
            : text(R - 2, y(h.v) - 6, h.label, h.lcls, "end")
        : ""
    }`;
  if (c.vline) svg += `<path d="M${x(c.vline.s).toFixed(1)} ${T - 6}V${B}" class="l-mark"/>${topLabel(x(c.vline.s), c.vline.label, "t-on", "lg-mark")}`;
  for (const v of c.vstops ?? []) svg += `<path d="M${x(v.s).toFixed(1)} ${T - 6}V${B}" class="l-stop"/>${topLabel(x(v.s), v.label, "t-stop", "lg-stop")}`;
  for (const l of c.lines) {
    if (l.pts.length < 2) continue;
    svg += `<path d="${d(l.pts)}" class="${l.cls}"/>`;
    if (l.label) {
      // Candidate anchors along the line, from its start: placeLabels tries them in order.
      const at = [0.12, 0.05, 0.2, 0.3, 0.4, 0.5, 0.6, 0.75].map((f) => l.pts[Math.min(l.pts.length - 1, Math.round(l.pts.length * f))]!);
      const cand = at.map((p) => `${(x(p.s) + 10).toFixed(1)},${(y(p.b) - 12).toFixed(1)};${(x(p.s) + 10).toFixed(1)},${(y(p.b) + 24).toFixed(1)}`).join(";");
      svg += text(x(at[0]!.s) + 10, y(at[0]!.b) - 12, l.label.text, l.label.cls, "start", ` data-place="line" data-cand="${cand}" data-legend="lg-${l.cls.replace(/^l-/, "")}"`);
    }
  }
  for (const p of c.dots) svg += `<circle cx="${x(p.s).toFixed(1)}" cy="${y(p.b).toFixed(1)}" r="5.5" class="dot ${p.cls}"/>`;
  for (const n of c.notes ?? []) {
    const nx = x(n.s), ny = y(n.b);
    // Candidates around the point: above right, above left, below right, below left, then further up.
    const cand = [[nx + 10, ny - 12, "start"], [nx - 10, ny - 12, "end"], [nx + 10, ny + 24, "start"], [nx - 10, ny + 24, "end"], [nx + 10, ny - 30, "start"], [nx - 10, ny - 30, "end"]]
      .map(([a, b, k]) => `${Number(a).toFixed(1)},${Number(b).toFixed(1)},${k}`)
      .join(";");
    svg += `<circle cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="5" class="notedot ${n.cls}${n.open ? " open" : ""}"/>`;
    svg += text(nx + 10, ny - 12, n.text, `t-note ${n.cls}`, "start", ` data-place="note" data-cand="${cand}" data-legend="lg-${n.cls}"`);
  }
  for (const m of c.markers ?? [])
    svg += `<g class="marker ${m.cls}"><circle cx="${x(m.s).toFixed(1)}" cy="${y(m.b).toFixed(1)}" r="11"/><text x="${x(m.s).toFixed(1)}" y="${(y(m.b) + 5).toFixed(1)}" text-anchor="middle" class="evnum">${m.n}</text></g>`;
  if (c.pill) {
    const px = Math.max(L + 28, Math.min(R - 28, x(c.pill.s)));
    svg += `<rect x="${px - 30}" y="2" width="60" height="22" rx="4" class="t-bg"/>${text(px, 18, c.pill.text, "t-on", "middle")}`;
  }
  if (c.cut) svg += text(L + 4, T + 16, c.cut, "t-on", "start", ` data-place="cut" data-legend="lg-base"`);
  const ticks = narrow ? [0, c.max / 2, c.max] : [0, c.max / 3, (2 * c.max) / 3, c.max];
  svg += ticks.map((v, i) => text(x(v), B + 27, c.xTick(v), "ax", i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle", i > 0 && i < ticks.length - 1 ? ' data-tick="mid"' : "")).join("");
  if (c.xLabel) svg += text(R, H - 4, c.xLabel, "ax", "end");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(c.aria)}">${svg}</svg>`;
  // Placement needs a browser's layout; without one (unit tests) the labels keep their first positions.
  if (typeof el.querySelector !== "function") return;
  const node = el.querySelector("svg");
  if (node && typeof (node as SVGSVGElement).getBBox === "function") placeLabels(node as SVGSVGElement, { L, R, T, B, W, H }, legend);
  if (legend.length)
    el.insertAdjacentHTML("beforeend", `<ul class="legend chartlegend" aria-label="Lines in the chart">${legend.map((g) => `<li><i class="lg ${g.cls}" aria-hidden="true"></i><span>${keep(g.text)}</span></li>`).join("")}</ul>`);
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * REPORT-H6 H26 (SPEC 8.1 draft 17): labels inside the chart never overlap
 * each other, a marker or a line. Each label marked data-place tries its
 * candidate positions in turn and keeps the first that is free; a label with
 * no free position leaves the chart and is named in the legend below it. A
 * middle axis label that touches another label or a marker is left out (the
 * axis keeps its ends). The vertical marker and stop lines are broken where a
 * label stands on them. Needs the browser's text metrics (getBBox).
 */
function placeLabels(svg: SVGSVGElement, f: { L: number; R: number; T: number; B: number; W: number; H: number }, legend: { text: string; cls: string }[]): void {
  const box = (e: SVGGraphicsElement): Box => {
    const b = e.getBBox();
    return { x0: b.x - 2, y0: b.y - 1, x1: b.x + b.width + 2, y1: b.y + b.height + 1 };
  };
  const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const points: { x: number; y: number }[] = [];
  for (const p of svg.querySelectorAll<SVGPathElement>("path")) {
    if (p.classList.contains("grid") || p.classList.contains("l-mark") || p.classList.contains("l-stop")) continue;
    const n = p.getTotalLength();
    for (let k = 0; k <= n; k += 2) {
      const q = p.getPointAtLength(k);
      points.push({ x: q.x, y: q.y });
    }
  }
  const marks = [...svg.querySelectorAll<SVGCircleElement>("circle")].map(box);
  const placed: Box[] = [...svg.querySelectorAll<SVGTextElement>("text:not([data-place]):not([data-tick])")].filter((t) => !t.closest(".marker")).map(box);
  const free = (b: Box) =>
    b.x0 >= 0 && b.x1 <= f.W && b.y0 >= 0 && b.y1 <= f.H && !points.some((p) => p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1) && !marks.some((m) => hit(b, m)) && !placed.some((o) => hit(b, o));
  const order = ["zone", "hline", "note", "line", "cut"];
  const labels = [...svg.querySelectorAll<SVGTextElement>("text[data-place]")].sort((a, b) => order.indexOf(a.dataset.place!) - order.indexOf(b.dataset.place!));
  for (const t of labels) {
    const kind = t.dataset.place!;
    const words = t.textContent ?? "";
    const cands: { x: number; y: number; anchor: string; two?: boolean }[] =
      kind === "zone"
        ? [
            { x: f.L + 8, y: f.B - 10, anchor: "start" },
            { x: f.R - 8, y: f.B - 10, anchor: "end" },
            { x: f.L + 8, y: f.B - 28, anchor: "start", two: true },
            { x: f.R - 8, y: f.B - 28, anchor: "end", two: true },
          ]
        : kind === "hline"
          ? [f.L + 8, f.R - 4, (f.L + f.R) / 2, f.L + (f.R - f.L) * 0.25, f.L + (f.R - f.L) * 0.75].flatMap((xx, i) => {
              const yy = Number(t.dataset.y);
              const anchor = i === 1 ? "end" : i === 0 ? "start" : "middle";
              return [{ x: xx, y: yy - 8, anchor }, { x: xx, y: yy + 20, anchor }];
            })
          : kind === "line"
            ? (t.dataset.cand ?? "").split(";").map((p) => {
                const [xx, yy] = p.split(",").map(Number) as [number, number];
                return { x: xx, y: yy, anchor: "start" };
              })
            : kind === "note"
              ? (t.dataset.cand ?? "").split(";").map((p) => {
                  const [xx, yy, anchor] = p.split(",");
                  return { x: Number(xx), y: Number(yy), anchor: anchor ?? "start" };
                })
            : [{ x: f.L + 4, y: f.T + 16, anchor: "start" }, { x: f.R - 4, y: f.T + 16, anchor: "end" }];
    let ok = false;
    for (const c of cands) {
      t.setAttribute("x", c.x.toFixed(1));
      t.setAttribute("y", c.y.toFixed(1));
      t.setAttribute("text-anchor", c.anchor);
      if (c.two) {
        // Two lines: the space ends the first, so the text reads whole.
        const cut = words.lastIndexOf(" ", Math.floor(words.length / 2) + 4);
        if (cut <= 0) continue;
        t.innerHTML = `<tspan>${esc(words.slice(0, cut + 1))}</tspan><tspan x="${c.x.toFixed(1)}" dy="18">${esc(words.slice(cut + 1))}</tspan>`;
      } else t.textContent = words;
      const b = box(t);
      if (free(b)) {
        placed.push(b);
        ok = true;
        break;
      }
    }
    if (!ok) {
      legend.push({ text: words, cls: t.dataset.legend ?? "" });
      t.remove();
    }
  }
  // Middle axis labels: left out where they touch a label or a marker.
  for (const t of svg.querySelectorAll<SVGTextElement>("text[data-tick]")) {
    const b = box(t);
    if (marks.some((m) => hit(b, m)) || placed.some((o) => hit(b, o))) t.remove();
    else placed.push(b);
  }
  // Break the vertical lines where a label stands on them.
  for (const p of svg.querySelectorAll<SVGPathElement>("path.l-mark, path.l-stop")) {
    const m = /^M([\d.]+) ([\d.-]+)V([\d.]+)$/.exec(p.getAttribute("d") ?? "");
    if (!m) continue;
    const [xx, y0, y1] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const gaps = placed.filter((b) => b.x0 < xx && b.x1 > xx && b.y1 > y0 && b.y0 < y1).sort((a, b) => a.y0 - b.y0);
    if (!gaps.length) continue;
    let dd = "";
    let from = y0;
    for (const g of gaps) {
      if (g.y0 - 2 > from) dd += `M${xx} ${from.toFixed(1)}V${(g.y0 - 2).toFixed(1)}`;
      from = Math.max(from, g.y1 + 2);
    }
    if (from < y1) dd += `M${xx} ${from.toFixed(1)}V${y1}`;
    p.setAttribute("d", dd || `M${xx} ${y1}V${y1}`);
  }
}

export const sample = (max: number, f: (s: number) => number, from = 0, to = max, n = 120): Pt[] => {
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n;
    pts.push({ s, b: f(s) });
  }
  return pts;
};
