import { expect, test } from "bun:test";
import { connectAttempts, createWaitLine, slowLineHtml, WALLET_WAIT_MS, type Timers } from "../src/wallet-wait";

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
  expect(line.paint({ innerHTML: "" })).toBeNull();
  line.set("slow line", retry);
  const first = { innerHTML: "" };
  expect(line.paint(first)).toBe(retry);
  const rerendered = { innerHTML: "" };
  expect(line.paint(rerendered)).toBe(retry);
  expect(rerendered.innerHTML).toBe("slow line");
  expect(line.paint(null)).toBeNull();
  line.clear();
  const after = { innerHTML: "notice" };
  expect(line.paint(after)).toBeNull();
  expect(after.innerHTML).toBe("notice");
});

test("H101: the line names the wallet and offers Try again", () => {
  expect(slowLineHtml("Phantom")).toBe(
    // Nachtrag 24: no number of seconds, which stops being true while the page keeps waiting.
    'Phantom has not answered yet. Unlock it or answer in its window, or try again. <button class="lightbtn" id="tryagain">Try again</button>',
  );
});
