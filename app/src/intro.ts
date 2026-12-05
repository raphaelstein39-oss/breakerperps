// The introduction on the stress test for the sample account (SPEC 8 "First visit", drafts 29 and 31;
// REPORT-H15 task 1, H77; H89). One flat band above both columns, no heading of its own: from 1200 px
// the text on the left and the program line, the links and "How it works" on the right (CSS); below
// that one column in this order. The sample line stands outside the band, directly above the finding. The program line is
// read from deployments/mainnet.json at build time (deployment-record.ts), never from the chain.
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
  if (!/^https:\/\/[^\s"'<>\\`]+$/.test(s)) return null;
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

const HOW = [
  "You sign one rule and allow an address that only the Breaker program can sign for to place one order for your wallet on Phoenix.",
  "Anyone can send the transaction that triggers the rule; Breaker's keeper does. The program reads the account's buffer on chain and goes on only if it is below your trigger.",
  "It places one reduce-only order within your limits. If the fill is too small, the price is worse than your limit or the buffer does not improve, the whole transaction fails and nothing changes.",
  "The Phoenix permission itself is general trading authority: market, direction, quantity and reduce-only are enforced only by the Breaker program's code. The rule page says this again before you sign.",
  "You can disarm the rule and revoke the permission at any time.",
];

/** The sample line: secondary text below the band, directly above the finding (H89). */
export const SAMPLE_LINE = "The account below is a sample, simulated: 350 NVDA long and 400 SOL long, each with a stop-loss.";

export const INTRO_TEXT =
  "Breaker is an account-level stop for cross-margin accounts on Phoenix. You sign one rule: if the whole account falls below the buffer you set, an on-chain program reduces one position once. It cannot withdraw or open positions.";

const link = (href: string, text: string) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;

export function introHtml(i: IntroInput): string {
  const program = i.deployment
    ? `The program is on Solana mainnet: ${link(`https://explorer.solana.com/address/${BREAKER_PROGRAM_ID}`, short(BREAKER_PROGRAM_ID))}`
    : "The program is not deployed on mainnet yet. This page is a preview.";
  const links = introLinks(i.links);
  return (
    `<div class="intro band">` +
    `<p class="intromotto">${MOTTO}</p>` +
    `<p class="introtext">${esc(INTRO_TEXT)}</p>` +
    `<div class="introside"><p class="programline">${program}</p>` +
    (links.length ? `<ul class="introlinks">${links.map((l) => `<li>${link(l.href, l.text)}</li>`).join("")}</ul>` : "") +
    `</div>` +
    `<details class="howitworks"><summary>How it works</summary><div class="howbody">${HOW.map((s) => `<p>${esc(s)}</p>`).join("")}</div></details>` +
    `</div>`
  );
}
