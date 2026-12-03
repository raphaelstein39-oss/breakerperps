// Review H19, SPEC 8.3 (draft 14): a refused attempt in the app's own words,
// one sentence per error code of the program (programs/breaker/src/errors.rs,
// which also logs `breaker: error <code>: <what>`). The program's log text is
// shown only for a code this list does not know.

const SENTENCES: Record<number, string> = {
  // Accounts and addresses (read against programs/breaker/src, file and line per code in review/REPORT-H4.md).
  7000: "The transaction passed the wrong number of accounts.",
  7001: "A program address in the transaction was not the expected one.",
  7002: "A Phoenix account in the transaction had the wrong address, owner or data.",
  7003: "The same account was passed in two roles.",
  7004: "The rule account had the wrong address or owner, or was not writable.",
  7005: "The rule account's data had the wrong size or format.",
  7006: "The trader account was not the rule's, or not the signing wallet's own Phoenix trader account.",
  7007: "The trader account was not the cross-margin account.",
  7008: "The delegate address was not the rule's.",
  7009: "The Phoenix permission account was not the one for this wallet and the rule's delegate.",
  7010: "The order book or its spline collection was not the rule's market.",
  7011: "Only the wallet that armed the rule can disarm it.",
  7012: "The rent recipient was not the one set when the rule was armed.",
  // Arming.
  7020: "A rule that is armed and not yet expired is never replaced.",
  7021: "Breaker cannot reduce a position in this market in v1.",
  7022: "The trigger must be above 1.00×.",
  7023: "The minimum fill must be above zero and at most the maximum sale.",
  7024: "The price limit was at or above the market's cap.",
  7025: "The expiry time was not later than the time the transaction ran.",
  7026: "The Phoenix permission must be position authority and nothing else.",
  7027: "The Phoenix permission expires at a different time than the rule.",
  7028: "The Phoenix permission did not have exactly one action left.",
  7029: "The market is not in Phoenix's perp asset map, or it has no leverage tier.",
  // Execution (checked against programs/breaker/src/trip.rs: checks 1 to 10 and post_check).
  7040: "The rule was not armed, or it changed while the order ran.",
  7041: "The rule had expired.",
  7042: "The account buffer was not below the trigger.",
  7043: "There was no position in the rule's direction.",
  7044: "The position was smaller than the minimum fill.",
  7045: "Hawkeye returned no usable margin or position data.",
  7046: "The position got smaller by less than the minimum fill.",
  7047: "The position got smaller by more than the signed maximum.",
  7048: "The position ended up on the other side: a long became a short or the reverse.",
  7049: "After the order the account buffer was no better than before.",
  7050: "A calculation in the program would overflow, or the order price bound came out as zero.",
};

export function refusalText(code: number, log: string): string {
  return SENTENCES[code] ?? `${log} (error ${code}).`;
}
