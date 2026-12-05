// Shared wording for the rule and the demo: no imports, so the demo path
// can use it without touching the gate.

const trimPct = (n: number) => String(Number(n.toFixed(2)));

/** SPEC 5, trip step 6: a long sells no lower than mark × (1 − limit), a short buys no higher than mark × (1 + limit). */
export function priceLimitLine(side: "long" | "short", limitBps: number): string {
  return side === "long"
    ? `Minimum sale price: ${trimPct(100 - limitBps / 100)}% of the mark at execution.`
    : `Maximum buy price: ${trimPct(100 + limitBps / 100)}% of the mark at execution.`;
}

export const utc = (unix: number) => new Date(unix * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";

/**
 * H120 (SPEC 8.3, draft 35): Phoenix's risk tier is Phoenix's own word with its source, written as
 * words, without an explanation of the page's own ("Phoenix risk tier: cancellable"; at_risk "at risk").
 */
export const riskTierText = (label: string): string => (label ? `Phoenix risk tier: ${label.replace(/_/g, " ")}` : "");
