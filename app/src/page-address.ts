// H161 (SPEC 8c "Address and page", S1): the page follows the address. A hash edited by hand shows that page; an
// unknown hash shows the account page and is replaced by the account page's own address, which has no hash. Moving
// between Breaker's pages replaces the address and adds no history entry, so "Back" leaves Breaker (v1).

export type Page = "stress" | "compare" | "rule" | "activity";

const NAMED: readonly Page[] = ["rule", "activity", "compare"];

/** The page an address's hash shows; `known` is false for a hash that names no page. */
export function pageFromHash(hash: string): { page: Page; known: boolean } {
  const h = hash.replace(/^#/, "");
  if (h === "") return { page: "stress", known: true };
  const named = NAMED.find((p) => p === h);
  return named ? { page: named, known: true } : { page: "stress", known: false };
}

/** A page's own hash: none for the account page. */
export const hashFor = (p: Page): string => (p === "stress" ? "" : p);
