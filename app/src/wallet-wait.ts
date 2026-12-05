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
export type LineState = { kind: "slow" | "waiting"; wallet: string } | { kind: "failed"; wallet: string; text: string } | null;

/** The slot for the line on the activity page, right after the row with "Connect wallet". */
export const PAGE_WAITLINE = '<p class="waitline" id="connectwait" role="status" aria-live="polite" hidden></p>';

/** The slot for the line in the arm dialog, right after its buttons (no id: the page has its own). */
export const DIALOG_WAITLINE = '<p class="waitline" data-waitline role="status" aria-live="polite" hidden></p>';

export function waitLineView(s: LineState): { html: string; cls: string } | null {
  if (!s) return null;
  if (s.kind === "failed") return { html: esc(s.text), cls: "waitline error" };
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
