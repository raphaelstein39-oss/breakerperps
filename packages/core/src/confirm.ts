// Waits for a sent transaction's outcome. Ends on confirmed, failed, or
// expired: the block height passed the blockhash's last valid height, so the
// transaction can no longer land. A transaction in the last valid block can
// still show up in the status a moment later, so after that point the status
// is asked for another EXPIRY_GRACE_MS before "expired" (review finding F3).
// Before it there is no wall-clock timeout, because a timeout says nothing
// about whether the transaction still lands.

export const EXPIRY_GRACE_MS = 15_000;

export interface SignatureStatus {
  err: unknown;
  confirmationStatus: string | null;
}

export type ConfirmOutcome = { status: "confirmed" } | { status: "failed"; err: unknown } | { status: "expired" };

export async function waitForConfirmation(o: {
  signature: string;
  lastValidBlockHeight: bigint;
  getStatus: (signature: string) => Promise<SignatureStatus | null>;
  getBlockHeight: () => Promise<bigint>;
  sleep: (ms: number) => Promise<void>;
  pollMs?: number;
}): Promise<ConfirmOutcome> {
  const read = async (): Promise<ConfirmOutcome | null> => {
    const s = await o.getStatus(o.signature);
    if (s?.err) return { status: "failed", err: s.err };
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return { status: "confirmed" };
    return null;
  };
  const pollMs = o.pollMs ?? 2000;
  for (;;) {
    const outcome = await read();
    if (outcome) return outcome;
    if ((await o.getBlockHeight()) > o.lastValidBlockHeight) {
      for (let waited = 0; ; ) {
        const late = await read();
        if (late) return late;
        if (waited >= EXPIRY_GRACE_MS) return { status: "expired" };
        const step = Math.min(pollMs, EXPIRY_GRACE_MS - waited);
        await o.sleep(step);
        waited += step;
      }
    }
    await o.sleep(pollMs);
  }
}
