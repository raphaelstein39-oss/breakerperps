import { expect, test } from "bun:test";
import {
  connectAttempts,
  connectFailureText,
  createConnections,
  createWaitLine,
  PAGE_WAITLINE,
  paintWaitLine,
  waitLineView,
  WALLET_WAIT_MS,
  type Timers,
} from "../src/wallet-wait";

// H101 (SPEC 8 "Controls answer", line 143, draft 33): if the wallet does not answer a connect within eight
// seconds, a line with "Try again" appears; the page keeps waiting and never cancels a request the trader may
// be answering in the wallet. The first answer that arrives is the one used; later answers are ignored.

function fakeTimers() {
  const due: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const timers: Timers = {
    set: (fn, ms) => (due.push({ fn, ms, cleared: false }), due.length - 1),
    clear: (id) => void (due[id as number]!.cleared = true),
  };
  const fire = () => due.forEach((d) => !d.cleared && ((d.cleared = true), d.fn()));
  return { timers, due, fire };
}
function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((r, j) => ((resolve = r), (reject = j)));
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("H101: eight seconds", () => {
  expect(WALLET_WAIT_MS).toBe(8000);
});

test("H101: an answer within eight seconds shows no line", async () => {
  const t = fakeTimers();
  const log: string[] = [];
  connectAttempts(async () => "A", { slow: () => log.push("slow"), done: (v) => log.push(`done ${v}`), failed: () => log.push("failed") }, t.timers);
  await tick();
  t.fire();
  expect(log).toEqual(["done A"]);
  expect(t.due[0]!.ms).toBe(8000);
});

test("H101: no answer: the line appears; try again asks again; the first request is not cancelled and its answer is used", async () => {
  const t = fakeTimers();
  const first = deferred<string>(), second = deferred<string>();
  const queue = [first, second];
  const log: string[] = [];
  let retry: (() => void) | null = null;
  connectAttempts(() => queue.shift()!.promise, { slow: (r) => (log.push("slow"), (retry = r)), done: (v) => log.push(`done ${v}`), failed: (e) => log.push(`failed ${e}`) }, t.timers);
  t.fire();
  expect(log).toEqual(["slow"]);
  retry!();
  expect(queue.length).toBe(0); // a second request was started
  first.resolve("first");
  await tick();
  second.resolve("second");
  await tick();
  expect(log).toEqual(["slow", "done first"]);
});

test("H101: an earlier request that fails after a retry says nothing; the latest one's failure is said", async () => {
  const t = fakeTimers();
  const first = deferred<string>(), second = deferred<string>();
  const queue = [first, second];
  const log: string[] = [];
  let retry: (() => void) | null = null;
  connectAttempts(() => queue.shift()!.promise, { slow: (r) => (retry = r), done: (v) => log.push(`done ${v}`), failed: (e) => log.push(`failed ${e}`) }, t.timers);
  t.fire();
  retry!();
  first.reject("closed");
  await tick();
  expect(log).toEqual([]);
  second.reject("rejected");
  await tick();
  expect(log).toEqual(["failed rejected"]);
});

// The page is rendered again while a connect is pending (an account refresh, the 15 s staleness check);
// the line with "Try again" stays on the page until the wallet answers or the trader tries again.
test("H101: the line survives a re-render of the page and goes when cleared", () => {
  const line = createWaitLine();
  const retry = () => {};
  expect(line.get().state).toBeNull();
  line.set({ kind: "slow", wallet: "Phantom" }, retry);
  // A re-render paints from what is kept here, not from the DOM.
  const kept = line.get();
  expect(kept.state).toEqual({ kind: "slow", wallet: "Phantom" });
  expect(kept.retry).toBe(retry);
  line.clear();
  expect(line.get().state).toBeNull();
});

test("H101: the line names the wallet and offers Try again", () => {
  // Nachtrag 24: no number of seconds. H104 (draft 34): the button is found through its line, never by an id
  // that the page and the dialog could both carry.
  expect(waitLineView({ kind: "slow", wallet: "Phantom" })).toEqual({
    html: 'Phantom has not answered yet. Unlock it or answer in its window, or try again. <button type="button" class="lightbtn tryagain">Try again</button>',
    cls: "waitline note",
  });
});

// ---- Auftrag H20 (SPEC 8 "Controls answer", line 143, draft 34) ----

function harness() {
  const t = fakeTimers();
  const c = createConnections(t.timers);
  const log: string[] = [];
  const retries: (() => void)[] = [];
  const on = (tag: string) => ({
    slow: (r: () => void) => (log.push(`${tag} slow`), retries.push(r)),
    waiting: () => log.push(`${tag} waiting`),
    done: (v: string) => log.push(`${tag} done ${v}`),
    failed: (e: unknown) => log.push(`${tag} failed ${String(e)}`),
  });
  return { t, c, log, retries, on };
}

test("H104: a newer attempt makes the older one's answer change nothing", async () => {
  const h = harness();
  const a = deferred<string>(), b = deferred<string>();
  h.c.start(() => a.promise, h.on("A"));
  h.c.start(() => b.promise, h.on("B"));
  a.resolve("first wallet");
  await tick();
  expect(h.log).toEqual([]);
  b.resolve("second wallet");
  await tick();
  expect(h.log).toEqual(["B done second wallet"]);
});

test("H104: a newer attempt makes the older one's failure and its timer change nothing", async () => {
  const h = harness();
  const a = deferred<string>(), b = deferred<string>();
  h.c.start(() => a.promise, h.on("A"));
  h.c.start(() => b.promise, h.on("B"));
  h.t.fire(); // both timers run out: only the current attempt shows its line
  expect(h.log).toEqual(["B slow"]);
  a.reject(new Error("closed"));
  await tick();
  expect(h.log).toEqual(["B slow"]);
});

test("H104: opening the dialog again makes every earlier attempt change nothing", async () => {
  const h = harness();
  const a = deferred<string>();
  h.c.start(() => a.promise, h.on("A"));
  h.c.supersede();
  h.t.fire();
  a.resolve("late");
  await tick();
  expect(h.log).toEqual([]);
});

test("H104/H106: within one attempt, Try again says it is waiting, asks again, and the first answer counts", async () => {
  const h = harness();
  const first = deferred<string>(), second = deferred<string>();
  const queue = [first, second];
  h.c.start(() => queue.shift()!.promise, h.on("A"));
  h.t.fire();
  h.retries[0]!();
  expect(queue.length).toBe(0);
  expect(h.log).toEqual(["A slow", "A waiting"]);
  first.resolve("first");
  await tick();
  expect(h.log).toEqual(["A slow", "A waiting", "A done first"]);
});

test("H104: Try again of an older attempt does nothing", () => {
  const h = harness();
  const queue = [deferred<string>(), deferred<string>()];
  h.c.start(() => queue.shift()!.promise, h.on("A"));
  h.t.fire();
  h.c.supersede();
  h.retries[0]!();
  expect(queue.length).toBe(1);
  expect(h.log).toEqual(["A slow"]);
});

test("H105: a wallet that declines without a reason is said as such", () => {
  const plain = "Phantom did not connect. Nothing was signed.";
  expect(connectFailureText("Phantom", undefined)).toBe(plain);
  expect(connectFailureText("Phantom", "User rejected")).toBe(plain);
  expect(connectFailureText("Phantom", null)).toBe(plain);
  expect(connectFailureText("Phantom", {})).toBe(plain);
  expect(connectFailureText("Phantom", { message: "  " })).toBe(plain);
  expect(connectFailureText("Phantom", new Error(""))).toBe(plain);
  // A reason the wallet gives is said, from an Error or from a plain {code, message} object.
  expect(connectFailureText("Phantom", new Error("User rejected the request."))).toBe("User rejected the request.");
  expect(connectFailureText("Phantom", { code: 4001, message: "User rejected the request." })).toBe("User rejected the request.");
});

test("H106: waiting after Try again, and a failure, each in their own style", () => {
  expect(waitLineView({ kind: "waiting", wallet: "Phantom" })).toEqual({ html: "Waiting for Phantom…", cls: "waitline note" });
  expect(waitLineView({ kind: "failed", wallet: "Phantom", text: "Phantom did not connect. Nothing was signed." })).toEqual({
    html: "Phantom did not connect. Nothing was signed.",
    cls: "waitline error",
  });
  expect(waitLineView({ kind: "slow", wallet: "<b>" })!.html.startsWith("&#60;b&#62; has not answered yet.")).toBe(true);
  expect(waitLineView(null)).toBeNull();
});

test("H106: the page's line stands in its own slot, right after the control", () => {
  expect(PAGE_WAITLINE).toBe('<p class="waitline" id="connectwait" role="status" aria-live="polite" hidden></p>');
});

function fakeLine() {
  const clicks: (() => void)[] = [];
  const button = { focused: false, addEventListener: (_: string, fn: () => void) => clicks.push(fn), focus() { this.focused = true; } };
  const el = {
    innerHTML: "",
    className: "",
    hidden: true,
    querySelector: (sel: string) => (sel === ".tryagain" && el.innerHTML.includes("tryagain") ? button : null),
  };
  return { el, button, clicks };
}

test("H104/H107: the line binds Try again through its own element and can give the focus back after a redraw", () => {
  const f = fakeLine();
  let retried = 0;
  paintWaitLine(f.el, { kind: "slow", wallet: "Phantom" }, () => retried++, true);
  expect(f.el.hidden).toBe(false);
  expect(f.el.className).toBe("waitline note");
  expect(f.button.focused).toBe(true);
  f.clicks[0]!();
  expect(retried).toBe(1);
  const g = fakeLine();
  paintWaitLine(g.el, { kind: "slow", wallet: "Phantom" }, () => {}, false);
  expect(g.button.focused).toBe(false);
  paintWaitLine(g.el, null, () => {});
  expect(g.el.hidden).toBe(true);
  expect(g.el.innerHTML).toBe("");
});

// H106 (Auftrag H20, arm dialog at 390x844, read-only browser run): the line in the arm dialog stood below the
// dialog's visible part (y 815-901, the dialog ends at 832). A line that is shown brings itself into view
// within its scrolling box ("nearest": no move when it is visible already); a cleared line does not move.
test("H106: a line that is shown brings itself into view; a cleared one does not", () => {
  const f = fakeLine();
  const calls: unknown[] = [];
  const el = Object.assign(f.el, { scrollIntoView: (o: unknown) => calls.push(o) });
  paintWaitLine(el, { kind: "slow", wallet: "Phantom" }, () => {});
  expect(calls).toEqual([{ block: "nearest" }]);
  paintWaitLine(el, { kind: "failed", wallet: "Phantom", text: "Phantom did not connect. Nothing was signed." }, () => {});
  expect(calls.length).toBe(2);
  paintWaitLine(el, null, () => {});
  expect(calls.length).toBe(2);
});

// H106 (Auftrag H20, on review): a redraw of the activity page repaints the kept line; that repaint must not
// pull the page back to it (wallet-check.mjs at 390x844: y 775 -> 483 after the stale-snapshot redraw).
test("H106: a repaint that does not reveal leaves the scroll alone", () => {
  const f = fakeLine();
  const calls: unknown[] = [];
  const el = Object.assign(f.el, { scrollIntoView: (o: unknown) => calls.push(o) });
  paintWaitLine(el, { kind: "slow", wallet: "Phantom" }, () => {}, false, false);
  expect(el.hidden).toBe(false);
  expect(calls).toEqual([]);
});
