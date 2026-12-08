// "Disarm and revoke" and "Revoke permission" (SPEC.md section 5, 8.3, 8c), taken out of main.ts (Auftrag H36) so
// that their waiting message can be tested in every way the action ends. main.ts gives the reads, the transaction
// (built, simulated, signed and sent through the frozen modules) and the confirmation; this module only orders them.

import type { RuleOnChain } from "./chain";
import { revokeDecision } from "./activity";
import { outcomeOf, type SendPhase } from "./send-outcome";

export interface Sent {
  signature: string;
  lastValidBlockHeight: bigint;
}

export interface RevokeSteps {
  /** Disarm only: the rule read again before the transaction is built (SPEC 5). */
  readRule(): Promise<RuleOnChain>;
  /** Builds, simulates and signs the transaction for this nonce and sends it; `waiting` words the wallet's wait. */
  send(nonce: bigint, waiting: (note: string) => void): Promise<Sent>;
  confirm(sent: Sent): Promise<void>;
}

export interface RevokeHooks {
  setBusy(text: string): void;
  setNotice(text: string): void;
  render(): void;
  /** The screen still shows the account the action started on. */
  current(): boolean;
  /** The rule on chain is not the one the page showed: it is put on screen and read again. */
  changed(fresh: RuleOnChain): void;
  /** The transaction is confirmed: the rule is read again. */
  confirmed(): void;
  /** H147 (SPEC 8d): after an error that came after sending, the rule counts as unknown and is read again. */
  reread(): void;
}

const waitingFor = (h: RevokeHooks) => (note: string) => {
  h.setBusy(note ? `${note} Waiting for the wallet…` : "Waiting for the wallet…");
  h.render();
};

/** B2b (SPEC 8d draft 61): how far the transaction got, for the wording of an error. */
interface Progress {
  phase: SendPhase;
}

/** After sending: the confirmation, then the rule is read again. */
async function confirmThenReread(sent: Sent, steps: RevokeSteps, h: RevokeHooks, p: Progress): Promise<void> {
  h.setBusy("Waiting for confirmation…");
  h.render();
  await steps.confirm(sent);
  p.phase = "confirmed";
  h.setBusy("");
  if (!h.current()) return;
  h.confirmed();
  h.render();
}

function failed(e: unknown, h: RevokeHooks, phase: SendPhase): void {
  h.setBusy("");
  if (!h.current()) return;
  // H147 (SPEC 8d): declined, failed on chain, the wallet's other error, not confirmed, or (B2b, draft 61) confirmed and
  // the page failed (send-outcome.ts). The notice is set first; a failing read-again neither skips the redraw nor is
  // swallowed.
  const o = outcomeOf(e, "revoke", phase);
  h.setNotice(o.message);
  try {
    if (o.reread) h.reread();
  } finally {
    h.render();
  }
}

/** H141 (SPEC 8c): the waiting line is cleared on every way out, also when another account was chosen meanwhile. */
async function clearingBusy(h: RevokeHooks, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } finally {
    h.setBusy("");
    h.render();
  }
}

/** "Disarm and revoke": read the rule again and act on the nonce found on chain (SPEC 5). */
export const disarmFlow = (shown: bigint | null, steps: RevokeSteps, h: RevokeHooks): Promise<void> => clearingBusy(h, () => disarm(shown, steps, h));

async function disarm(shown: bigint | null, steps: RevokeSteps, h: RevokeHooks): Promise<void> {
  const p: Progress = { phase: "before" };
  try {
    h.setBusy("Reading the rule from chain…");
    h.setNotice("");
    h.render();
    const fresh = await steps.readRule();
    if (!h.current()) return;
    const d = revokeDecision(shown, fresh.rule);
    if (d.kind !== "revoke") {
      h.setBusy("");
      h.setNotice(d.message);
      h.changed(fresh);
      h.render();
      return;
    }
    h.setBusy("Waiting for the wallet…");
    h.render();
    const sent = await steps.send(d.nonce, waitingFor(h));
    p.phase = "sent";
    await confirmThenReread(sent, steps, h, p);
  } catch (e) {
    failed(e, h, p.phase);
  }
}

/** "Revoke permission": no rule left, an earlier arming's permission is still granted (SPEC 5). */
export const revokeLeftoverFlow = (nonce: bigint, steps: RevokeSteps, h: RevokeHooks): Promise<void> => clearingBusy(h, () => revokeLeftover(nonce, steps, h));

async function revokeLeftover(nonce: bigint, steps: RevokeSteps, h: RevokeHooks): Promise<void> {
  const p: Progress = { phase: "before" };
  try {
    h.setBusy("Waiting for the wallet…");
    h.setNotice("");
    h.render();
    const sent = await steps.send(nonce, waitingFor(h));
    p.phase = "sent";
    await confirmThenReread(sent, steps, h, p);
  } catch (e) {
    failed(e, h, p.phase);
  }
}
