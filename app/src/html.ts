// Small HTML helpers shared by main.ts and the page modules. No state.

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/**
 * Escapes like esc and keeps each market with its value on one line ("SOL −7.6%", "markets −17.3%"):
 * REPORT-H14 task 5 (H75), SPEC 8.1 (draft 28). The text is unchanged; only a no-wrap span is added.
 */
export const keep = (s: string) => esc(s).replace(/\b(?:markets|[A-Z][A-Z0-9]{1,9}) [−+-]?\d[\d,]*(?:\.\d+)?%/g, (m) => `<span class="nw">${m}</span>`);
export const money = (n: number) => (n < 0 ? "−$" : "$") + Math.round(Math.abs(n)).toLocaleString("en-US");
/**
 * H119 (SPEC 8.3, draft 35): dollar values on the activity page below $100 show cents ("$0.64"); from
 * $100 whole dollars. A value that rounds to $100.00 counts as $100.
 */
const belowHundred = (n: number) => Math.round(Math.abs(n) * 100) < 10_000;
export const moneyCents = (n: number): string => (belowHundred(n) ? (n < 0 ? "−$" : "$") + Math.abs(n).toFixed(2) : money(n));
/**
 * H126 (SPEC 8.3, draft 36): a row that compares two values shows both with the same precision: if either is
 * below $100 (the threshold of moneyCents), both show cents ("$349.10 → $0.00"); otherwise whole dollars.
 */
export const moneyPair = (a: number, b: number): string => {
  const f = belowHundred(a) || belowHundred(b) ? usd : money;
  return `${f(a)} → ${f(b)}`;
};
export const ratio = (n: number) => (!Number.isFinite(n) || n > 999 ? ">999×" : n.toFixed(2) + "×");
export const short = (a: string) => a.slice(0, 4) + "…" + a.slice(-4);
export const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}`;
export const fmtUnits = (units: number, decimals: number) =>
  Math.abs(units).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: decimals });

const icons: Record<string, string> = {
  arrow: '<path d="M4 10h12m-5-5 5 5-5 5"/>',
  sliders: '<path d="M3 6h6m4 0h4M3 14h2m4 0h8"/><circle cx="11" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>',
  warn: '<path d="m10 3 8 14H2L10 3Z"/><path d="M10 8v4m0 1.7v.5"/>',
  pause: '<path d="M7 5v10m6-10v10"/>',
  check: '<path d="m3.5 10 4 4 9-9"/>',
  key: '<circle cx="7" cy="8" r="4"/><path d="m10 11 7 6m-2-2 2-2"/>',
  doc: '<path d="M5 2h7l4 4v12H5zM8 10h5m-5 3h5"/>',
};
export const icon = (k: string) =>
  `<svg class="arrow" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[k]}</svg>`;
export const pair = (k: string, v: string) => `<div class="pair"><span>${k}</span><b>${v}</b></div>`;

export function statusLines(lines: { label: string; value: string; hint?: string; note?: string; action?: string }[]): string {
  return `<section class="statuslines" aria-label="Rule and permission">${lines
    .map((l) => `<div class="statusline"><span>${esc(l.label)}</span><b>${esc(l.value)}</b>${l.hint ? `<small class="hint">${esc(l.hint)}</small>` : ""}${l.note ? `<small class="tag">${esc(l.note)}</small>` : ""}${l.action ?? ""}</div>`)
    .join("")}</section>`;
}
/** Dollars with cents; from 1,000 with a thousands separator (REPORT-H6 H30). */
export const usd = (n: number): string => (n < 0 ? "−$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The way to the rule page, on every page (SPEC 8 draft 19, REPORT-H7 task 1): "Preview a rule"
 * while the account on screen cannot be armed (the sample account, or the program is not
 * deployed). H25 (SPEC 8b, draft 39): where it can be armed it reads "Protect with a rule", which
 * replaces "Set up a rule".
 */
export const ruleAction = (canArm: boolean): string => (canArm ? "Protect with a rule" : "Preview a rule");

/**
 * H152 (SPEC 8c "Deployment not read"): "arm" where the account on screen can be armed, "preview" on the sample or
 * after a read that found the program not deployed, "none" while a loaded account's deployment is unread or its read
 * failed: then no button leads to the rule page (the navigation's entry stays).
 */
export type RuleWay = "arm" | "preview" | "none";
