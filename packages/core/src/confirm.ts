// Waits for a sent transaction's outcome. Ends on confirmed, failed, or
// expired: the block height passed the blockhash's last valid height, so the
// transaction can no longer land. There is no wall-clock timeout, because a
// timeout says nothing about whether the transaction still lands.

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
  for (;;) {
    const outcome = await read();
    if (outcome) return outcome;
    if ((await o.getBlockHeight()) > o.lastValidBlockHeight) return (await read()) ?? { status: "expired" };
    await o.sleep(o.pollMs ?? 2000);
  }
}
