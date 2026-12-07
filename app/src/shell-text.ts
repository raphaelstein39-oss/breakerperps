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

/**
 * H136 (Auftrag H28, SPEC 8b draft 42): the indicator breaks only at a space, never inside "read-only" or inside the
 * shortened wallet address; each is one piece that styles.css keeps on its line (.env .nobr).
 */
export const MAINNET_INDICATOR = 'Mainnet, <span class="nobr">read-only</span>';

/** The indicator once a wallet is connected; shortAddress comes escaped, as "Cy2k…YETU". */
export const walletIndicator = (shortAddress: string): string => `Wallet <span class="nobr">${shortAddress}</span>`;

/**
 * The indicator in the header (not while loading): on the sample always the sample's text (H155, SPEC 8c); on an
 * account the connected wallet, else mainnet read-only.
 */
export const indicatorFor = (kind: "demo" | "account", walletShort: string | null): string =>
  kind === "demo" ? SAMPLE_INDICATOR : walletShort ? walletIndicator(walletShort) : MAINNET_INDICATOR;
