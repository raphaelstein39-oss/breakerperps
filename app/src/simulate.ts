// H98 (SPEC 8 "Controls answer", draft 32; owner, 5 December, after review/REPORT-PHANTOM.md): before the
// app asks a wallet to sign, it simulates exactly the transaction it hands over (rpc.ts simulateTransaction:
// sigVerify false, replaceRecentBlockhash false). If the simulation fails the wallet is not opened and the page
// says why, in the sentences of screen 3 (refusals.ts) for the program's error codes, and what state the
// account is in. A simulation that cannot be run is said as such and does not block signing.

import { refusalText } from "./refusals";

export interface Simulation {
  err: unknown;
  logs: string[];
  unitsConsumed: number | null;
}

export type SignedAction = "arm" | "disarm" | "revoke";

const STATE: Record<SignedAction, string> = {
  arm: "Your wallet was not asked to sign; no rule was armed and the account is unchanged.",
  disarm: "Your wallet was not asked to sign; the rule stays armed and the permission stays granted.",
  revoke: "Your wallet was not asked to sign; the permission stays granted.",
};

export const NO_SIMULATION = "The transaction could not be simulated first: the RPC did not answer.";

/**
 * Not enough SOL. Observed on mainnet (review/h98/sim-no-sol.txt): a fee payer with no account answers
 * "AccountNotFound". Not observed, from Agave's TransactionError and the System program: "InsufficientFundsForFee",
 * { InsufficientFundsForRent }, and a failed transfer that logs "insufficient lamports".
 */
function noSol(s: Simulation): boolean {
  if (s.err === "AccountNotFound" || s.err === "InsufficientFundsForFee") return true;
  if (typeof s.err === "object" && s.err !== null && "InsufficientFundsForRent" in s.err) return true;
  return s.logs.some((l) => /insufficient lamports/i.test(l));
}

/** The sentence shown instead of opening the wallet; null if the simulation ran without error. */
export function simulationRefusal(s: Simulation, action: SignedAction): string | null {
  if (s.err === null || s.err === undefined) return null;
  let why: string;
  const breaker = s.logs.map((l) => l.match(/breaker: error (\d+): (.*)$/)).find((m) => m);
  if (breaker) why = refusalText(Number(breaker[1]), breaker[2]!);
  else if (noSol(s))
    why = action === "arm"
      ? "this wallet does not have enough SOL. Arming needs SOL for the transaction fee and the rule account's rent."
      : "this wallet does not have enough SOL for the transaction fee.";
  else why = `the simulation returned ${JSON.stringify(s.err)}.`;
  return `The transaction would fail: ${why} ${STATE[action]}`;
}

/**
 * Simulates `tx`, then hands the same bytes to the wallet. A failing simulation throws its sentence and the
 * wallet is not called; a simulation that cannot be run is passed to `waiting` as a note, and signing goes on.
 */
export async function simulateThenSign(
  tx: Uint8Array,
  action: SignedAction,
  deps: { simulate(tx: Uint8Array): Promise<Simulation>; waiting(note: string): void; sign(tx: Uint8Array): Promise<string> },
): Promise<string> {
  let s: Simulation | null = null;
  try {
    s = await deps.simulate(tx);
  } catch {
    s = null;
  }
  if (s) {
    const refusal = simulationRefusal(s, action);
    if (refusal) throw new Error(refusal);
  }
  deps.waiting(s ? "" : NO_SIMULATION);
  return deps.sign(tx);
}
