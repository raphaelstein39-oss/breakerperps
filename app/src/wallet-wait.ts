// H101 (SPEC 8 "Controls answer", line 143, draft 33): if the wallet does not answer a connect within eight
// seconds, the page shows a line with "Try again". The page keeps waiting and never cancels a request the
// trader may be answering in the wallet; "Try again" starts another request beside it. The first answer that
// arrives is used and later ones are ignored; a failure is said only for the latest request.

import { esc } from "./html";

export const WALLET_WAIT_MS = 8000;

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(id: unknown): void;
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

// Auftrag H20 (SPEC 8 "Controls answer", line 143, draft 34):
// H104 one connection attempt counts at a time; answers, failures and timers of older attempts change nothing.
// H105 a wallet that declines without a reason is said as such.
// H106 the line stands directly below the control that was used, as a hint, not in the error colour; after
//      "Try again" the page says that it waits for the wallet.
// H107 keyboard focus on "Try again" survives a redraw of the page.

/** What the line under the used control says: nothing, the wait with Try again, the wait after it, a failure. */
export type LineState =
  | { kind: "slow" | "waiting"; wallet: string }
  | { kind: "failed"; wallet: string; text: string }
  | { kind: "nowallet"; phantom: string; solflare: string }
  | null;

/** The slot for the line on the activity page, right after the row with "Connect wallet". */
export const PAGE_WAITLINE = '<p class="waitline" id="connectwait" role="status" aria-live="polite" hidden></p>';

/** The slot for the line in the arm dialog, right after its buttons (no id: the page has its own). */
export const DIALOG_WAITLINE = '<p class="waitline" data-waitline role="status" aria-live="polite" hidden></p>';

// H131 (SPEC 8 "Controls answer", draft 38): where the browser has no Solana wallet and its main pointer is a
// touch screen (CSS pointer: coarse), the page names the next step and offers a plain link, styled as a button,
// to Phantom's documented browse link (Phantom developer docs, "Browse"). The trader taps it; the page never
// redirects by itself. On other devices the sentence stays as it is.

/** The sentence where no wallet was found, on a device whose main pointer is not a touch screen. */
export const NO_WALLET_TEXT = "No Solana wallet that supports the Wallet Standard was found in this browser.";
/** The same on a touch screen, where a phone's own browser has no wallet extension. */
export const NO_WALLET_PHONE = "No Solana wallet was found in this browser. On a phone, open Breaker in your wallet app's browser.";

/** https://phantom.app/ul/browse/<url>?ref=<origin>, both URL-encoded. */
export const phantomBrowseUrl = (href: string, origin: string): string =>
  `https://phantom.app/ul/browse/${encodeURIComponent(href)}?ref=${encodeURIComponent(origin)}`;

/**
 * H165 (SPEC 8c "Open in a wallet app", draft 52): https://solflare.com/ul/v1/browse/<url>?ref=<ref>, both
 * URL-encoded, the same values as in the Phantom link (Solflare's documentation of the browse deeplink).
 */
export const solflareBrowseUrl = (href: string, origin: string): string =>
  `https://solflare.com/ul/v1/browse/${encodeURIComponent(href)}?ref=${encodeURIComponent(origin)}`;

/** "Open in Phantom" and, beside it, "Open in Solflare" (H165), after the one sentence. */
const walletApps = (phantom: string, solflare: string) =>
  `<span class="walletapps"><a class="lightbtn openphantom" href="${esc(phantom)}">Open in Phantom</a><a class="lightbtn opensolflare" href="${esc(solflare)}">Open in Solflare</a></span>`;

/** The line below "Connect wallet" when the browser has no wallet; `coarse`: matchMedia("(pointer: coarse)"). */
export const noWalletLine = (coarse: boolean, href: string, origin: string): LineState =>
  coarse
    ? { kind: "nowallet", phantom: phantomBrowseUrl(href, origin), solflare: solflareBrowseUrl(href, origin) }
    : { kind: "failed", wallet: "", text: NO_WALLET_TEXT };

/** The note in the arm dialog when the browser has no wallet. */
export const noWalletNote = (coarse: boolean, href: string, origin: string): string =>
  coarse
    ? `<div class="nowallet"><span class="note">${esc(NO_WALLET_PHONE)}</span>${walletApps(phantomBrowseUrl(href, origin), solflareBrowseUrl(href, origin))}</div>`
    : `<span class="note">${NO_WALLET_TEXT}</span>`;

export function waitLineView(s: LineState): { html: string; cls: string } | null {
  if (!s) return null;
  if (s.kind === "failed") return { html: esc(s.text), cls: "waitline error" };
  // H131: a hint with the next step, not an error.
  if (s.kind === "nowallet")
    return { html: `${esc(NO_WALLET_PHONE)}${walletApps(s.phantom, s.solflare)}`, cls: "waitline note nowallet" };
  if (s.kind === "waiting") return { html: `Waiting for ${esc(s.wallet)}…`, cls: "waitline note" };
  return {
    html: `${esc(s.wallet)} has not answered yet. Unlock it or answer in its window, or try again. <button type="button" class="lightbtn tryagain">Try again</button>`,
    cls: "waitline note",
  };
}

/** H105: the wallet's own reason where it gives one (an Error or a {code, message} object), else a plain sentence. */
export function connectFailureText(walletName: string, e: unknown): string {
  const m = e !== null && typeof e === "object" ? (e as { message?: unknown }).message : undefined;
  const reason = typeof m === "string" ? m.trim() : "";
  return reason || `${walletName} did not connect. Nothing was signed.`;
}

interface LineEl {
  innerHTML: string;
  className: string;
  hidden: boolean;
  querySelector(sel: string): { addEventListener(type: string, fn: () => void): void; focus(): void } | null;
  scrollIntoView?(o: { block: "nearest" }): void;
}

/**
 * Writes the line into its slot and binds "Try again" through that slot; `focus` gives the focus back (H107).
 * `reveal` brings a shown line into view: for a new state, not for a repaint after a redraw of the page.
 */
export function paintWaitLine(el: LineEl | null, s: LineState, onRetry: () => void, focus = false, reveal = true): void {
  if (!el) return;
  const v = waitLineView(s);
  el.hidden = !v;
  el.className = v ? v.cls : "waitline";
  el.innerHTML = v ? v.html : "";
  // H106: visible without scrolling, also where the line stands at the foot of a tall dialog (the arm dialog
  // at 390x844); "nearest" leaves it where it is when it is in view already.
  if (v && reveal) el.scrollIntoView?.({ block: "nearest" });
  const b = el.querySelector(".tryagain");
  if (!b) return;
  b.addEventListener("click", onRetry);
  if (focus) b.focus();
}

/**
 * The page's line, kept here and not only in the DOM, so that a redraw of the page (which rebuilds the slot)
 * paints it again.
 */
export function createWaitLine() {
  const noop = () => {};
  let kept: { state: LineState; retry: () => void } = { state: null, retry: noop };
  return {
    set(state: LineState, retry: () => void = noop): void {
      kept = { state, retry };
    },
    clear(): void {
      kept = { state: null, retry: noop };
    },
    get(): { state: LineState; retry: () => void } {
      return kept;
    },
  };
}

/**
 * H104: connection attempts that know of each other. `start` begins a new attempt (the same control again,
 * another wallet); `supersede` ends every earlier one without starting a new one (the dialog opened again).
 * Only the current attempt's slow line, Try again, answer and failure reach the page.
 */
export function createConnections(timers: Timers = realTimers, ms = WALLET_WAIT_MS) {
  let current = 0;
  return {
    supersede(): void {
      current++;
    },
    start<T>(request: () => Promise<T>, on: { slow(retry: () => void): void; waiting(): void; done(value: T): void; failed(error: unknown): void }): void {
      const mine = ++current;
      const live = () => mine === current;
      connectAttempts(
        request,
        {
          slow: (retry) =>
            live() &&
            on.slow(() => {
              if (!live()) return;
              on.waiting();
              retry();
            }),
          done: (v) => live() && on.done(v),
          failed: (e) => live() && on.failed(e),
        },
        timers,
        ms,
      );
    },
  };
}

export function connectAttempts<T>(
  start: () => Promise<T>,
  on: { slow(retry: () => void): void; done(value: T): void; failed(error: unknown): void },
  timers: Timers = realTimers,
  ms = WALLET_WAIT_MS,
): void {
  let finished = false;
  let latest = 0;
  const attempt = () => {
    const n = ++latest;
    const id = timers.set(() => {
      if (!finished && n === latest) on.slow(attempt);
    }, ms);
    let p: Promise<T>;
    try {
      p = start();
    } catch (e) {
      p = Promise.reject(e);
    }
    p.then(
      (v) => {
        timers.clear(id);
        if (finished) return;
        finished = true;
        on.done(v);
      },
      (e) => {
        timers.clear(id);
        if (finished || n !== latest) return;
        on.failed(e);
      },
    );
  };
  attempt();
}
