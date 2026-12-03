// Review H19, SPEC 8.3 (draft 14): a refused attempt in the app's own words,
// one sentence per error code of the program (programs/breaker/src/errors.rs,
// which also logs `breaker: error <code>: <what>`). The program's log text is
// shown only for a code this list does not know.

const SENTENCES: Record<number, string> = {
  // Accounts and addresses.
  7000: "The transaction did not pass the accounts Breaker needs.",
  7001: "A program address in the transaction was not the expected one.",
  7002: "A Phoenix account in the transaction was not the expected one.",
  7003: "The same account was passed in two roles.",
  7004: "The rule account was not the rule of this trader account.",
  7005: "The rule account's data could not be read.",
  7006: "The trader account was not the one the rule belongs to.",
  7007: "The trader account was not the cross-margin account.",
  7008: "The delegate address was not the rule's.",
  7009: "The Phoenix permission was not the one granted for this rule.",
  7010: "The order book was not the rule's market.",
  7011: "Only the wallet that armed the rule can disarm it.",
  7012: "The rent recipient was not the one set when the rule was armed.",
  // Arming.
  7020: "A rule is still armed, and an armed rule is never replaced.",
  7021: "Breaker cannot reduce a position in this market in v1.",
  7022: "The trigger must be above 1.00×.",
  7023: "The minimum fill must be above zero and at most the maximum sale.",
  7024: "The price limit was at or above the market's cap.",
  7025: "The expiry time had already passed when the rule was armed.",
  7026: "The Phoenix permission must be position authority and nothing else.",
  7027: "The Phoenix permission expires at a different time than the rule.",
  7028: "The Phoenix permission must allow exactly one order.",
  7029: "The market is not in Phoenix's list of perp markets.",
  // Execution (checked against programs/breaker/src/trip.rs: checks 1 to 10 and post_check).
  7040: "The rule was not armed, or it changed while the order ran.",
  7041: "The rule had expired.",
  7042: "The account buffer was not below the trigger.",
  7043: "There was no position in the rule's direction.",
  7044: "The position was smaller than the minimum fill.",
  7045: "The Hawkeye margin check did not return a usable result.",
  7046: "The position got smaller by less than the minimum fill.",
  7047: "The position got smaller by more than the signed maximum.",
  7048: "The position ended up on the other side: a long became a short or the reverse.",
  7049: "After the order the account buffer was no better than before.",
  7050: "A calculation in the program was out of range.",
};

export function refusalText(code: number, log: string): string {
  return SENTENCES[code] ?? `${log} (error ${code}).`;
}
