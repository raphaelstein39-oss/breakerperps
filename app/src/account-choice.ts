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
export function onAccountShown<W>(before: string | null, now: string | null, s: Kept<W>): Kept<W> & { endConnections: boolean } {
  // H155: the wallet belongs to the account it was connected for; a Refresh of that account keeps it.
  const same = before !== null && before === now;
  // H151: the message of a failed revoke is about the state before this load.
  return { wallet: same ? s.wallet : null, revokeNotice: "", endConnections: !same };
}
