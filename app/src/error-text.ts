// B8 (review\i3\REVIEW-GESAMT.md): a wallet or a request can throw a value that is not an Error and has no message.
// Every place that shows an error's reason takes it through errorText, after the pattern of connectFailureText
// (wallet-wait.ts): an Error's or an object's message, a thrown string as it is, else "".

/** Shown where a request failed and its error gave no reason, and the place has no sentence of its own. */
export const NO_REASON = "The request failed and gave no reason.";

/** The reason an error gives, trimmed; "" if it gives none. */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e.trim();
  const m = e !== null && typeof e === "object" ? (e as { message?: unknown }).message : undefined;
  return typeof m === "string" ? m.trim() : "";
}
