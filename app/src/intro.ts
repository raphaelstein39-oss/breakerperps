// The window "How it works" (SPEC 8 "First visit", line 151, draft 34; H108). It replaces the
// introduction band on the stress test (H77, H89, H100). One <dialog id="howdialog"> in index.html, outside
// main, filled once at start (main.ts) and opened from the header button (from 1200 px, every page) and
// from the link below the stress test's buttons (below 1200 px). Its texts as SPEC gives them. The program
// line is read from deployments/mainnet.json at build time (deployment-record.ts), never from the chain.
// A function of its input only, so both states of the program line and the links can be tested.

import type { DeploymentRecord } from "../../packages/core/src/deployment";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { esc, explorer, short } from "./html";

export const MOTTO = "Stops watch one price. Breaker watches the whole account.";

export interface IntroLinks {
  video: string;
  source: string;
  /** A transaction signature on mainnet. */
  execution: string;
}

export interface IntroInput {
  deployment: DeploymentRecord | null;
  links: IntroLinks;
}

/** An https address without characters that could leave the attribute, or null. */
export function httpsUrl(s: string): string | null {
  if (!/^https:\/\/[^\s"'<>\`]+$/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname ? s : null;
  } catch {
    return null;
  }
}

/** A Solana transaction signature: 64 bytes in base58. */
export const isSignature = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s);

/** The links that are set and well formed, in the order of SPEC. */
export function introLinks(l: IntroLinks): { text: string; href: string }[] {
  const out: { text: string; href: string }[] = [];
  const video = httpsUrl(l.video);
  if (video) out.push({ text: "Watch the demo", href: video });
  const source = httpsUrl(l.source);
  if (source) out.push({ text: "Source code", href: source });
  if (isSignature(l.execution)) out.push({ text: "A real execution on mainnet", href: explorer(l.execution) });
  return out;
}

export const LEAD =
  "Breaker is an account-level stop for cross-margin accounts on Phoenix. You sign one rule: if the whole account falls below the buffer you set, an on-chain program reduces one position once. It cannot withdraw or open positions.";

const AFTER = [
  "It places one reduce-only order within your limits. If the fill is too small, the price is worse than your limit or the buffer does not improve, the whole transaction fails and nothing changes.",
  "You sign one rule and allow an address that only the Breaker program can sign for to place one order for your wallet on Phoenix. The Phoenix permission itself is general trading authority: market, direction, quantity and reduce-only are enforced only by the Breaker program's code.",
  // H122 (SPEC 8 "First visit", draft 35): what happens after the one order, in the same paragraph.
  "After its one order the rule is used up; to stay protected, you arm a new one. You can disarm the rule and revoke the permission at any time.",
];

const link = (href: string, text: string) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;

/** A labelled line with a small arrowhead: horizontal from 700 px, vertical below (CSS). */
const conn = (label: string) =>
  `<div class="hw-conn"><span>${esc(label)}</span>` +
  `<div class="h" aria-hidden="true"><i class="hw-line"></i><svg viewBox="0 0 8 10"><path d="M1 1L7 5L1 9"/></svg></div>` +
  `<svg class="v" viewBox="0 0 10 36" aria-hidden="true"><path d="M5 1V34"/><path d="M1 29L5 35L9 29"/></svg></div>`;

const PARTS = ["Check before: buffer below your trigger", "One reduce-only order on Phoenix", "Check after: position smaller, buffer higher"];

const SCHEMA =
  `<figure class="hw-schema" aria-label="Schematic of how Breaker works"><div class="hw-grid">` +
  `<div class="hw-box">Your wallet</div>${conn("signs once")}` +
  `<div class="hw-pair"><div class="hw-box">Rule</div><div class="hw-box">Phoenix permission</div></div>` +
  `<div class="hw-down" aria-hidden="true"><svg viewBox="0 0 10 30"><path d="M5 1V28"/><path d="M1 23L5 29L9 23"/></svg></div>` +
  `<div class="hw-gap"></div>` +
  `<div class="hw-box">${esc("Breaker's keeper, or anyone")}</div>${conn("triggers it, cannot set size or price")}` +
  `<div class="hw-box hw-prog"><b>Breaker program</b><ol class="hw-parts">${PARTS.map((p, i) => `<li><span class="hw-num${i === 2 ? " with" : ""}" aria-hidden="true">${i + 1}</span>${esc(p)}</li>`).join("")}</ol></div>` +
  `</div><figcaption class="hw-caption">One transaction. If any step fails, nothing changes.</figcaption></figure>`;

/** The content of <dialog id="howdialog">. */
export function howDialogHtml(i: IntroInput): string {
  const program = i.deployment
    ? `On Solana mainnet: ${link(`https://explorer.solana.com/address/${BREAKER_PROGRAM_ID}`, short(BREAKER_PROGRAM_ID))}`
    : "The program is not deployed on mainnet yet. This page is a preview.";
  const links = introLinks(i.links);
  return (
    `<h2 id="howtitle" tabindex="-1">How it works</h2>` +
    `<p class="bodycopy hw-lead">${esc(LEAD)}</p>` +
    SCHEMA +
    AFTER.map((s) => `<p class="bodycopy">${esc(s)}</p>`).join("") +
    `<p class="hw-chain">${program}</p>` +
    (links.length ? `<ul class="hw-links">${links.map((l) => `<li>${link(l.href, l.text)}</li>`).join("")}</ul>` : "") +
    `<div class="dialogrow"><button type="button" class="lightbtn" id="howclose">Close</button></div>`
  );
}
