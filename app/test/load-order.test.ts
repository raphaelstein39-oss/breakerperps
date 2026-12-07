import { expect, test } from "bun:test";
import { createLatest, runLoad } from "../src/load-flow";

// H140 (SPEC 8c "A newer choice wins", Auftrag H36): the result of loading an account is applied only if, since that
// request started, the visitor has not chosen another account or the sample. The loads below are main.ts's order of
// a load (load-flow.ts runLoad) with reads that answer when the test says; the answers are opaque tokens, nothing
// stands in for the Phoenix API or Hawkeye. main.ts's hooks: start shows "Loading account", apply puts the account on
// screen and rewrites the address, fail shows "Could not load", end leaves the loading state.

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

function screen() {
  const log: string[] = [];
  let loadingFor: string | null = null;
  let onScreen = "sample";
  let error = "";
  const load = (latest: ReturnType<typeof createLatest>, name: string, read: Promise<string>) =>
    runLoad(
      {
        start: () => {
          loadingFor = name;
          error = "";
          log.push(`start ${name}`);
        },
        read: () => read,
        apply: (r) => {
          onScreen = r;
          log.push(`apply ${r}`);
        },
        fail: (m) => {
          error = m;
          log.push(`fail ${name}`);
        },
        end: () => {
          loadingFor = null;
          log.push(`end ${name}`);
        },
      },
      latest,
    );
  return { log, load, get: () => ({ loadingFor, onScreen, error }) };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("A, then B; B answers first, A late: B stays on screen and A changes nothing", async () => {
  const latest = createLatest();
  const s = screen();
  const a = deferred<string>();
  const b = deferred<string>();
  const la = s.load(latest, "A", a.promise);
  const lb = s.load(latest, "B", b.promise);
  b.resolve("B");
  await lb;
  a.resolve("A");
  await la;
  expect(s.get().onScreen).toBe("B");
  expect(s.log).not.toContain("apply A");
  expect(s.get().loadingFor).toBeNull();
});

test("A, then B; A answers while B still loads: nothing of A, B keeps loading", async () => {
  const latest = createLatest();
  const s = screen();
  const a = deferred<string>();
  const b = deferred<string>();
  const la = s.load(latest, "A", a.promise);
  void s.load(latest, "B", b.promise);
  a.resolve("A");
  await la;
  expect(s.get().onScreen).toBe("sample");
  expect(s.get().loadingFor).toBe("B");
});

test("A fails late while B loads: no \"Could not load\" for A, B keeps loading", async () => {
  const latest = createLatest();
  const s = screen();
  const a = deferred<string>();
  const b = deferred<string>();
  const la = s.load(latest, "A", a.promise);
  void s.load(latest, "B", b.promise);
  a.reject(new Error("Phoenix API answered 429"));
  await la;
  expect(s.get().error).toBe("");
  expect(s.get().loadingFor).toBe("B");
});

test("the sample chosen while A loads: A's answer is not applied", async () => {
  const latest = createLatest();
  const s = screen();
  const a = deferred<string>();
  const la = s.load(latest, "A", a.promise);
  latest.supersede(); // useSample
  a.resolve("A");
  await la;
  expect(s.get().onScreen).toBe("sample");
  expect(s.log).not.toContain("apply A");
});

test("A, B, A again: only the last request is applied", async () => {
  const latest = createLatest();
  const s = screen();
  const a1 = deferred<string>();
  const b = deferred<string>();
  const a2 = deferred<string>();
  const l1 = s.load(latest, "A", a1.promise);
  const lb = s.load(latest, "B", b.promise);
  const l2 = s.load(latest, "A", a2.promise);
  a1.resolve("A (first)");
  b.resolve("B");
  await Promise.all([l1, lb]);
  await tick();
  expect(s.get().onScreen).toBe("sample");
  a2.resolve("A (second)");
  await l2;
  expect(s.get().onScreen).toBe("A (second)");
  expect(s.get().loadingFor).toBeNull();
});

test("a single load is applied and ends as before", async () => {
  const latest = createLatest();
  const s = screen();
  const a = deferred<string>();
  const la = s.load(latest, "A", a.promise);
  expect(s.get().loadingFor).toBe("A");
  a.resolve("A");
  await la;
  expect(s.log).toEqual(["start A", "apply A", "end A"]);
});
