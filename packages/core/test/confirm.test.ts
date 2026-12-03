import { expect, test } from "bun:test";
import { waitForConfirmation, type SignatureStatus } from "../src/confirm";

function chain(statuses: (SignatureStatus | null)[], heights: bigint[]) {
  let s = 0;
  let h = 0;
  const calls = { status: 0, height: 0, sleeps: 0 };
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
    sleep: async () => void calls.sleeps++,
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
