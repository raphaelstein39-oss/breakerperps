// H147, SPEC 8d "Errors after the wallet was asked". The wallet signs and sends in one call (wallet.ts line 64,
// frozen), so the page can tell only four outcomes apart:
//   1. Nothing was sent, for certain: an error before the wallet is called (its message as today), or an error the
//      wallet marks as a refusal by the user (DECLINED).
//   2. Sent and failed on chain (rpc.ts ChainFailure): the sentences of 8c, then the chain's reason.
//   3. The wallet returned any other error (WalletFailed): WALLET_UNKNOWN, then the wallet's reason.
//   4. Sent, and not confirmed while the page waited, whatever the reason (NotConfirmed): NOT_CONFIRMED. The page does
//      not say that an expired transaction can no longer take effect: the wallet may have sent it with another
//      blockhash than the page's.
// After 2, 3 and 4 the rule counts as unknown and is read again (8c: after any error that came after sending; 8d).
// B2b (SPEC 8d draft 61): the caller says how far the transaction got (SendPhase). Once the wallet returned a
// signature, no error is worded as before the wallet: an error of the page before the confirmation is outcome 4, one
// after it the fifth outcome (CONFIRMED_PAGE_FAILED), then the page's reason; after both the rule is read again.
// main.ts wraps the wallet's call in askWallet and the confirmation in awaitConfirmation, for arming and for both
// revokes, and words the error with outcomeOf.

import { beforeWalletText, errorText } from "./error-text";
import { ChainFailure } from "./rpc";

export const DECLINED = "Declined in the wallet. Nothing was sent.";
export const CHAIN_FAILED_ARM = "The transaction failed on chain. No rule was armed and no permission was granted.";
export const CHAIN_FAILED_REVOKE = "The transaction failed on chain. The rule and the permission are as before.";
export const WALLET_UNKNOWN =
  "The wallet returned an error and did not say whether the transaction was sent. Whether the rule is armed is unknown until the next read.";
export const NOT_CONFIRMED =
  "The transaction was sent, but it was not confirmed while the page waited. Whether the rule is armed is unknown until the next read.";
/** SPEC 8d (draft 61): the fifth outcome, confirmed, and the page failed afterwards. */
export const CONFIRMED_PAGE_FAILED =
  "The transaction was confirmed. The page failed while showing the result. Reload the page to read the rule again.";

/** How far a transaction got: "sent" once the wallet returned a signature, "confirmed" once the confirmation returned. */
export type SendPhase = "before" | "sent" | "confirmed";

/** The wallet was asked to sign and send, and answered with an error (outcome 1 if it marks a refusal, else 3). */
export class WalletFailed extends Error {
  constructor(readonly original: unknown) {
    super(errorText(original));
    this.name = "WalletFailed";
  }
}

/** The transaction was sent and the page stopped waiting before it was confirmed (outcome 4). */
export class NotConfirmed extends Error {
  constructor(readonly original: unknown) {
    super(errorText(original));
    this.name = "NotConfirmed";
  }
}

/**
 * Whether the wallet marked the error as a refusal by the user. Only the documented marks count; any other error,
 * also one whose text speaks of a rejection, is outcome 3.
 * - Phantom: code 4001, "User Rejected Request", "The user rejected the request through Phantom."
 *   (https://docs.phantom.com/solana/errors, read 7 December 2026).
 * - Solflare: code 4001, "User Rejected Request", "The user rejected the request through Solflare."
 *   (https://docs.solflare.com/solflare/technical/deeplinks/limitations, read 7 December 2026).
 * - Wallet Standard: WALLET_STANDARD_ERROR__USER__REQUEST_REJECTED = 4001000, "The user rejected the request"
 *   (github.com/wallet-standard/wallet-standard, packages/core/errors/src/codes.ts and messages.ts); a
 *   WalletStandardError has the name "WalletStandardError" and keeps its code in `context.__code`
 *   (packages/core/errors/src/error.ts, isWalletStandardError), read 7 December 2026.
 * None of these pages ties the code to signAndSendTransaction by name; the feature's definition
 * (anza-xyz/wallet-standard, packages/core/features/src/signAndSendTransaction.ts) names no errors.
 */
export function isWalletRefusal(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const o = e as { code?: unknown; name?: unknown; context?: { __code?: unknown } | null };
  if (o.code === 4001) return true;
  return e instanceof Error && o.name === "WalletStandardError" && o.context?.__code === 4001000;
}

/** wallet.ts line 73: thrown before the wallet is asked to sign ("Nothing was signed."), so outcome 1. */
const NOT_CONNECTED = / is not connected to \S+\. Nothing was signed\.$/;

/** The wallet's sign-and-send call; any error from it is WalletFailed, except wallet.ts's own before the call. */
export async function askWallet<T>(sign: () => Promise<T>): Promise<T> {
  try {
    return await sign();
  } catch (e) {
    if (e instanceof Error && NOT_CONNECTED.test(e.message)) throw e;
    throw new WalletFailed(e);
  }
}

/** The wait for the confirmation of a sent transaction; any error but a failure on chain is NotConfirmed. */
export async function awaitConfirmation(confirm: () => Promise<void>): Promise<void> {
  try {
    await confirm();
  } catch (e) {
    if (e instanceof ChainFailure) throw e;
    throw new NotConfirmed(e);
  }
}

/** The message for an error of arming or of a revoke, and whether the rule is read again. */
export function outcomeOf(e: unknown, action: "arm" | "revoke", phase: SendPhase): { message: string; reread: boolean } {
  if (phase === "confirmed") {
    const reason = errorText(e);
    return { message: reason ? `${CONFIRMED_PAGE_FAILED} ${reason}` : CONFIRMED_PAGE_FAILED, reread: true };
  }
  if (e instanceof WalletFailed) {
    if (isWalletRefusal(e.original)) return { message: DECLINED, reread: false };
    // B8: a wallet error without a reason gets the sentence alone.
    return { message: e.message ? `${WALLET_UNKNOWN} ${e.message}` : WALLET_UNKNOWN, reread: true };
  }
  if (e instanceof ChainFailure) return { message: `${action === "arm" ? CHAIN_FAILED_ARM : CHAIN_FAILED_REVOKE} ${JSON.stringify(e.err)}`, reread: true };
  if (e instanceof NotConfirmed) return { message: NOT_CONFIRMED, reread: true };
  // SPEC 8d (draft 61): an error of the page between the wallet's answer and the confirmation.
  if (phase === "sent") return { message: NOT_CONFIRMED, reread: true };
  return { message: beforeWalletText(e), reread: false };
}
