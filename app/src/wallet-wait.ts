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

export const slowLineHtml = (walletName: string) =>
  `${esc(walletName)} has not answered for 8 seconds. Unlock it or answer in its window, or try again. <button class="lightbtn" id="tryagain">Try again</button>`;

/**
 * The line on the page while a connect waits: kept here, not only in the DOM, so that a re-render of the page
 * (which rebuilds the error line) shows it again. `paint` returns the retry to bind to the button.
 */
export function createWaitLine() {
  let state: { html: string; retry: () => void } | null = null;
  return {
    set(html: string, retry: () => void): void {
      state = { html, retry };
    },
    clear(): void {
      state = null;
    },
    paint(el: { innerHTML: string } | null): (() => void) | null {
      if (!state || !el) return null;
      el.innerHTML = state.html;
      return state.retry;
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
