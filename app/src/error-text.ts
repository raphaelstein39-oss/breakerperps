// B8 (review\i3\REVIEW-GESAMT.md): a wallet or a request can throw a value that is not an Error and has no message.
// Every place that shows an error's reason takes it through errorText, after the pattern of connectFailureText
// (wallet-wait.ts): an Error's or an object's message, a thrown string as it is, else "".

/** Shown where a request failed and its error gave no reason, and the place has no sentence of its own. */
export const NO_REASON = "The request failed and gave no reason.";

// SPEC 8d "Texts for errors without a reason of their own" (draft 55): NO_REASON only ever follows the sentence that
// says what is known about the account. Where no other sentence says it, these do.

/** Under "Could not load", after a failed load or "Refresh". */
export const LOAD_UNREAD = "The page could not read this account from chain. Nothing on the account was changed.";
/** The notice of arming, disarming or revoking when the error came before the wallet was asked. */
export const BEFORE_WALLET = "Nothing was signed or sent. The rule and the permission are as before.";
/** A missing or unusable RPC address in the build. */
export const NOT_SET_UP = "This page is not set up to read from Solana. Nothing was read or sent.";

/** The reason a failed load shows under "Could not load". */
export const loadErrorText = (e: unknown): string => errorText(e) || `${LOAD_UNREAD} ${NO_REASON}`;
/** The notice for an error of arming, disarming or revoking before the wallet was asked. B2 (Auftrag Stufe D 2,
 * SPEC 8d draft 60): the state sentence comes first also when the error has a reason of its own. */
export const beforeWalletText = (e: unknown): string => {
  // SPEC 8d (draft 61): a reason that ends with "Nothing was signed." (wallet.ts line 73) does not repeat it.
  const own = errorText(e);
  const reason = own.replace(/(^|\s+)Nothing was signed\.$/, "");
  if (reason) return `${BEFORE_WALLET} ${reason}`;
  return own ? BEFORE_WALLET : `${BEFORE_WALLET} ${NO_REASON}`;
};
/** The page's error for the RPC address of the build. */
export const configErrorText = (e: unknown): string => errorText(e) || `${NOT_SET_UP} ${NO_REASON}`;

/** The reason an error gives, trimmed; "" if it gives none. */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e.trim();
  const m = e !== null && typeof e === "object" ? (e as { message?: unknown }).message : undefined;
  return typeof m === "string" ? m.trim() : "";
}
