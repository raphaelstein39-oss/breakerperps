import { expect, test } from "bun:test";
import { waitForConfirmation, type SignatureStatus } from "../src/confirm";

function chain(statuses: (SignatureStatus | null)[], heights: bigint[]) {
  let s = 0;
  let h = 0;
  const calls = { status: 0, height: 0, sleeps: 0, slept: [] as number[] };
  return {
    calls,
    getStatus: async () => {
      calls.status++;
      return statuses[Math.min(s++, statuses.length - 1)] ?? null;
    },
    getBlockHeight: async () => {
      calls.height++;
      return heights[Math.min(h++, heights.length - 1)]!;
    },
    sleep: async (ms: number) => {
      calls.sleeps++;
      calls.slept.push(ms);
    },
  };
}

const base = { signature: "sig", lastValidBlockHeight: 100n };

test("confirmed after a few polls", async () => {
  const c = chain([null, { err: null, confirmationStatus: "processed" }, { err: null, confirmationStatus: "confirmed" }], [90n]);
  expect(await waitForConfirmation({ ...base, ...c })).toEqual({ status: "confirmed" });
  expect(c.calls.status).toBe(3);
});

test("finalized counts as confirmed", async () => {
  const c = chain([{ err: null, confirmationStatus: "finalized" }], [90n]);
  expect(await waitForConfirmation({ ...base, ...c })).toEqual({ status: "confirmed" });
});

test("a transaction that failed on chain is reported as failed with its error", async () => {
  const c = chain([{ err: { InstructionError: [0, { Custom: 7031 }] }, confirmationStatus: "confirmed" }], [90n]);
  expect(await waitForConfirmation({ ...base, ...c })).toEqual({ status: "failed", err: { InstructionError: [0, { Custom: 7031 }] } });
});

test("expired only once the block height passes the blockhash's last valid height, not after a time limit", async () => {
  // 200 polls without a status and a height still inside the window: keeps waiting.
  const heights = [...Array(200).fill(100n), 101n];
  const c = chain([null], heights);
  expect(await waitForConfirmation({ ...base, ...c })).toEqual({ status: "expired" });
  expect(c.calls.height).toBe(201);
});

test("a confirmation that lands at the expiry check still counts", async () => {
  const c = chain([null, { err: null, confirmationStatus: "confirmed" }], [101n]);
  expect(await waitForConfirmation({ ...base, ...c })).toEqual({ status: "confirmed" });
});

// Review finding F3: a transaction can land in the last valid block and show
// up in the status a moment after the height check, so keep asking for about
// 15 seconds after expiry before saying "expired".
test("after the block height passes the last valid height, polling goes on for 15 s before expired", async () => {
  const c = chain([null], [101n]);
  expect(await waitForConfirmation({ ...base, ...c, pollMs: 2000 })).toEqual({ status: "expired" });
  expect(c.calls.slept).toEqual([2000, 2000, 2000, 2000, 2000, 2000, 2000, 1000]);
  // Once before the height check, once right after it, then once per sleep.
  expect(c.calls.status).toBe(2 + 8);
  expect(c.calls.height).toBe(1);
});

test("a transaction that shows up 10 s after expiry is confirmed, not expired", async () => {
  const c = chain([null, null, null, null, null, null, { err: null, confirmationStatus: "confirmed" }], [101n]);
  expect(await waitForConfirmation({ ...base, ...c, pollMs: 2000 })).toEqual({ status: "confirmed" });
  expect(c.calls.slept.reduce((a, b) => a + b, 0)).toBe(10_000);
});

test("a failure that shows up after expiry is reported as failed", async () => {
  const err = { InstructionError: [1, { Custom: 7040 }] };
  const c = chain([null, null, null, { err, confirmationStatus: "confirmed" }], [101n]);
  expect(await waitForConfirmation({ ...base, ...c, pollMs: 2000 })).toEqual({ status: "failed", err });
});
