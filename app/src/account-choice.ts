// What the page keeps when an account or the sample is put on screen (SPEC 8c, Auftrag H36). main.ts holds the
// state; this decides it, so that it can be tested.

export interface Kept<W> {
  wallet: W | null;
  revokeNotice: string;
}

/**
 * `before`: the account on screen before (null: the sample); `now`: the one put on screen (null: the sample).
 * Returns what is kept, and whether the wallet's connection attempts still running end.
 */
export function onAccountShown<W>(_before: string | null, _now: string | null, s: Kept<W>): Kept<W> & { endConnections: boolean } {
  return { wallet: s.wallet, revokeNotice: s.revokeNotice, endConnections: false };
}
