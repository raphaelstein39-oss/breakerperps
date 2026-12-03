import { expect, test } from "bun:test";
import { withRetry } from "../src/retry";

class Limited extends Error {
  status = 429;
}
const retryable = (e: unknown) => e instanceof Limited;

function recorder() {
  const slept: number[] = [];
  return { slept, sleep: async (ms: number) => void slept.push(ms) };
}

test("retries a rate-limited call with growing delays, then returns", async () => {
  const r = recorder();
  let calls = 0;
  const out = await withRetry(
    async () => {
      calls++;
      if (calls < 3) throw new Limited("429");
      return "ok";
    },
    { retryable, sleep: r.sleep },
  );
  expect(out).toBe("ok");
  expect(calls).toBe(3);
  expect(r.slept).toEqual([500, 1000]);
});

test("gives up after four attempts and rethrows the last error", async () => {
  const r = recorder();
  let calls = 0;
  const run = withRetry(
    async () => {
      calls++;
      throw new Limited(`429 #${calls}`);
    },
    { retryable, sleep: r.sleep },
  );
  await expect(run).rejects.toThrow("429 #4");
  expect(calls).toBe(4);
  expect(r.slept).toEqual([500, 1000, 2000]);
});

test("other errors are not retried", async () => {
  const r = recorder();
  let calls = 0;
  const run = withRetry(
    async () => {
      calls++;
      throw new Error("HTTP 500");
    },
    { retryable, sleep: r.sleep },
  );
  await expect(run).rejects.toThrow("HTTP 500");
  expect(calls).toBe(1);
  expect(r.slept).toEqual([]);
});
