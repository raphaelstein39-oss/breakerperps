// One SVG renderer for the stress test and the comparison (moved from main.ts
// for REPORT-H5 H20, so the measurement's fixture page draws the same chart).
// The SVG is drawn at its container's width, so 14 units are 14 px on every
// screen.

import { esc } from "./html";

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
}

export function drawChart(el: HTMLElement | null, c: ChartSpec): void {
  if (!el) return;
  // The stress chart (tall) may be narrower than the comparison's 260 px minimum: at 320 px it is 244 px wide.
  const W = Math.max(c.tall ? 200 : 260, Math.round(el.clientWidth || 600));
  const H = c.tall ? (W < 520 ? 300 : Math.round(Math.min(420, Math.max(320, W * 0.36)))) : W < 520 ? 220 : 250;
  const L = 40, R = W - 8, T = c.tall ? 44 : 30, B = H - (c.xLabel ? 44 : 30);
  const x = (v: number) => L + ((R - L) * v) / c.max;
  const y = (v: number) => T + ((B - T) * (c.top - Math.max(0, Math.min(c.top, v)))) / c.top;
  const d = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.s).toFixed(1)} ${y(p.b).toFixed(1)}`).join(" ");
  const text = (xx: number, yy: number, str: string, cls: string, anchor = "start") =>
    `<text x="${xx.toFixed(1)}" y="${yy.toFixed(1)}" text-anchor="${anchor}" class="${cls}">${esc(str)}</text>`;
  // The comparison keeps its anchor for the sale line (as before REPORT-H5).
  const anchorAt = (xx: number) => (c.tall ? (xx > W * 0.8 ? "end" : xx < W * 0.2 ? "start" : "middle") : xx > W * 0.6 ? "end" : "middle");
  // Narrow layout (fewer ticks, a two-line band label) and the trigger label at the left edge are the
  // stress chart's (REPORT-H5 H20); the comparison keeps its layout.
  const narrow = !!c.tall && W < 560;
  // Labels above the plot (the scenario first, then the stops) never overlap: a label that would is
  // left out; its line and its number at the axis stay.
  const taken: [number, number][] = [];
  const topLabel = (xx: number, str: string, cls: string): string => {
    const anchor = anchorAt(xx);
    const w = str.length * 7.6;
    const x0 = anchor === "end" ? xx - w : anchor === "middle" ? xx - w / 2 : xx;
    if (taken.some(([a, b]) => x0 < b + 8 && x0 + w > a - 8)) return "";
    taken.push([x0, x0 + w]);
    return text(xx, T - 14, str, cls, anchor);
  };
  const step = c.top <= 4 ? 1 : c.top <= 8 ? 2 : 3;
  let svg = "";
  if (c.zone) {
    // On a narrow chart the label takes two lines (the space ends the first, so the text reads whole).
    const cut = c.zone.lastIndexOf(" ", Math.floor(c.zone.length / 2) + 4);
    const label = narrow && cut > 0
      ? `<text x="${L + 8}" y="${B - 28}" class="t-zone"><tspan>${esc(c.zone.slice(0, cut + 1))}</tspan><tspan x="${L + 8}" dy="18">${esc(c.zone.slice(cut + 1))}</tspan></text>`
      : text(L + 8, B - 10, c.zone, "t-zone");
    svg += `<rect x="${L}" y="${y(1).toFixed(1)}" width="${R - L}" height="${(B - y(1)).toFixed(1)}" class="zone"/>${label}`;
  }
  for (let v = 0; v <= c.top - 0.3; v += step) svg += `<path d="M${L} ${y(v)}H${R}" class="grid"/>${text(L - 8, y(v) + 5, v + "×", "ax", "end")}`;
  for (const h of c.hlines) svg += `<path d="M${L} ${y(h.v)}H${R}" class="${h.cls}"/>${h.label ? (h.left ? text(L + 4, y(h.v) + 18, h.label, h.lcls) : c.tall ? text(L + 8, y(h.v) - 8, h.label, h.lcls) : text(R - 2, y(h.v) - 6, h.label, h.lcls, "end")) : ""}`;
  if (c.vline) svg += `<path d="M${x(c.vline.s).toFixed(1)} ${T - 6}V${B}" class="l-mark"/>${topLabel(x(c.vline.s), c.vline.label, "t-on")}`;
  for (const v of c.vstops ?? []) svg += `<path d="M${x(v.s).toFixed(1)} ${T - 6}V${B}" class="l-stop"/>${topLabel(x(v.s), v.label, "t-stop")}`;
  for (const l of c.lines) {
    if (l.pts.length < 2) continue;
    svg += `<path d="${d(l.pts)}" class="${l.cls}"/>`;
    if (l.label) {
      const p = l.pts[Math.min(l.pts.length - 1, Math.round(l.pts.length * 0.12))]!;
      svg += text(x(p.s) + 10, y(p.b) - 12, l.label.text, l.label.cls);
    }
  }
  for (const p of c.dots) svg += `<circle cx="${x(p.s).toFixed(1)}" cy="${y(p.b).toFixed(1)}" r="5.5" class="dot ${p.cls}"/>`;
  for (const m of c.markers ?? [])
    svg += `<g class="marker ${m.cls}"><circle cx="${x(m.s).toFixed(1)}" cy="${y(m.b).toFixed(1)}" r="11"/><text x="${x(m.s).toFixed(1)}" y="${(y(m.b) + 5).toFixed(1)}" text-anchor="middle" class="evnum">${m.n}</text></g>`;
  if (c.pill) {
    const px = Math.max(L + 28, Math.min(R - 28, x(c.pill.s)));
    svg += `<rect x="${px - 30}" y="2" width="60" height="22" rx="4" class="t-bg"/>${text(px, 18, c.pill.text, "t-on", "middle")}`;
  }
  if (c.cut) svg += text(L + 4, T + 16, c.cut, "t-on");
  const ticks = narrow ? [0, c.max / 2, c.max] : [0, c.max / 3, (2 * c.max) / 3, c.max];
  svg += ticks.map((v, i) => text(x(v), B + 22, c.xTick(v), "ax", i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle")).join("");
  if (c.xLabel) svg += text(R, H - 4, c.xLabel, "ax", "end");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(c.aria)}">${svg}</svg>`;
}

export const sample = (max: number, f: (s: number) => number, from = 0, to = max, n = 120): Pt[] => {
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n;
    pts.push({ s, b: f(s) });
  }
  return pts;
};
