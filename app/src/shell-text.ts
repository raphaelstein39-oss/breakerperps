/**
 * Auftrag H26, SPEC 8b "Navigation" (draft 40): the texts of the app's frame.
 *
 * H133: each page's document title is "Breaker — " and its name.
 * H132: the account indicator's text is never cut. On the sample it reads "Sample account, simulated", below 400 px
 * "Sample, simulated": the word "account" is its own span, which styles.css hides below 400 px. The text follows
 * the window's width without a redraw.
 */
export type PageName = "stress" | "compare" | "rule" | "activity";

export const PAGE_NAMES: Record<PageName, string> = {
  stress: "Account",
  compare: "With and without a rule",
  rule: "Your rule",
  activity: "Activity",
};

export const pageTitle = (page: PageName): string => `Breaker — ${PAGE_NAMES[page]}`;

export const SAMPLE_INDICATOR = 'Sample<span class="envlong"> account</span>, simulated';
