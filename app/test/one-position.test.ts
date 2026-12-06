import { expect, test } from "bun:test";
import type { Leg } from "../src/account";
import { consequence, parseWithField } from "../src/rule-view";
import { helpNotes, ruleScreenHtml, type RuleScreenInput } from "../src/rule-screen";
import { accountScenarios, openingScenario } from "../../packages/core/src/scenarios";
import { tripPoint, withRule, type StressAccount } from "../../packages/core/src/stress";

// Review H14, SPEC 8.2 draft 13: one rule reduces one position; the screen
// says so, names the other positions and shows, per choosable position, the
// buffer after selling half at the trigger in the opening scenario.

const leg = (symbol: string, assetId: number, lots: bigint, decimals: number, mark: number, reducible = true): Leg => {
  const units = Number(lots) / 10 ** decimals;
  return { symbol, assetId, side: lots < 0n ? "short" : "long", lots, units, baseLotsDecimals: decimals, mark, maintenanceRate: 0.02, notional: Math.abs(units) * mark, stops: [], reducible };
};
const risk = (assetId: number) => ({ assetId, maxLeverage: 25n, maintenanceFactorBps: 5000 });
const SOL = leg("SOL", 0, 226n, 2, 67.02);
const ETH = leg("ETH", 2, 96n, 3, 1600.2);
const BTC = leg("BTC", 1, -5405n, 4, 90_000);
const NVDA = leg("NVDA", 39, 350_000n, 3, 150, false);
const XAU = leg("XAU", 40, 2_000n, 3, 2600, false);
const ethRule = () => parseWithField({ threshold: "2.2", symbol: "ETH", max: "0.048", min: "0.039", limit: "1.50", days: 7 }, ETH, risk(2)).ok!;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c))).replace(/\s+/g, " ");

test("H14b: the consequence names each other open position, long and short", () => {
  const one = consequence(ethRule(), [SOL]).join(" ");
  expect(one).toContain("Your 2.26 SOL long stays as it is.");
  const three = consequence(ethRule(), [SOL, BTC, NVDA]).join(" ");
  expect(three).toContain("Your 2.26 SOL long stays as it is.");
  expect(three).toContain("Your 0.5405 BTC short stays as it is.");
  expect(three).toContain("Your 350 NVDA long stays as it is.");
});

test("H14b: no sentence without other positions; more than three are counted", () => {
  expect(consequence(ethRule(), []).join(" ")).not.toContain("stays as it is");
  const four = consequence(ethRule(), [SOL, BTC, NVDA, XAU]).join(" ");
  expect(four).toContain("Your other 4 positions stay as they are.");
  expect(four).not.toContain("stays as it is");
});

const account = (legs: Leg[], ec: number): StressAccount => ({
  ec,
  mm: legs.reduce((s, l) => s + l.maintenanceRate * l.notional, 0),
  positions: legs.map((l) => ({ symbol: l.symbol, units: l.units, mark: l.mark, maintenanceRate: l.maintenanceRate })),
});
function screen(legs: Leg[], threshold: string, ec = 53.32, symbol = "ETH"): { html: string; input: RuleScreenInput } {
  const acct = account(legs, ec);
  const scenarios = accountScenarios(acct.positions);
  const opening = openingScenario(acct, scenarios);
  const l = legs.find((x) => x.symbol === symbol)!;
  const draft = { threshold, symbol, max: String(Math.abs(l.units)), min: String(Math.abs(l.units)), limit: "1.50", days: 7 };
  const input: RuleScreenInput = {
    kind: "account",
    heading: (name) => `<h1>${name}</h1>`,
    snapshot: "",
    footer: "",
    legs,
    draft,
    form: parseWithField(draft, l, risk(l.assetId)),
    blocker: "",
    busy: "",
    risk: risk(l.assetId),
    risksLoading: false,
    account: acct,
    opening,
    opts: {},
    accountName: "Fixture",
    deployment: "",
  };
  return { html: ruleScreenHtml(input), input };
}

test("H14a: the sentence stands at the field Position to reduce", () => {
  const { html } = screen([SOL, ETH], "2.2");
  const field = html.slice(html.indexOf('id="symbol"'), html.indexOf('id="max"'));
  expect(text(field)).toContain("One rule reduces one position, once. Your other positions are not touched and still count toward the buffer.");
});

test("H14c: per choosable position, the buffer after selling half at the trigger in the opening scenario, simulated", () => {
  // A small NVDA leg, so the account starts above the trigger (4.4x) and the trigger point matters.
  const { html, input } = screen([SOL, ETH, leg("NVDA", 39, 2_000n, 3, 150, false)], "2.2");
  const t = text(html);
  const expected = (symbol: string, units: number) => {
    const rule = { symbol, maxUnits: units, threshold: 2.2 };
    const at = tripPoint(input.account, input.opening, rule)!;
    expect(at).toBeGreaterThan(0);
    return withRule(input.account, input.opening, at, rule, at, {})!.bufferAfterTrip.toFixed(2) + "×";
  };
  expect(t).toContain(`“${input.opening.label}”`);
  expect(t).toContain("simulated");
  expect(t).toContain(`SOL long: selling half, 1.13 SOL → ${expected("SOL", 1.13)}`);
  expect(t).toContain(`ETH long: selling half, 0.048 ETH → ${expected("ETH", 0.048)}`);
  expect(t).not.toContain("NVDA long: selling");
});

test("H14c: half under one lot sells the whole position, and says so", () => {
  const tiny = leg("SOL", 0, 1n, 2, 67.02);
  const t = text(screen([tiny, ETH], "2.2").html);
  expect(t).toContain("SOL long: selling all, 0.01 SOL →");
  expect(t).not.toContain("SOL long: selling half");
});

test("H14c: a trigger the opening scenario never reaches, and an invalid trigger, show no number", () => {
  const never = text(screen([SOL, ETH], "2.2", 100_000).html);
  expect(never).toContain("SOL long: the scenario does not reach the trigger.");
  expect(never).toContain("ETH long: the scenario does not reach the trigger.");
  const invalid = text(screen([SOL, ETH], "1").html);
  expect(invalid).toContain("Enter a trigger above 1.00× to see the buffer after the sale.");
  expect(invalid).not.toMatch(/selling (half|all), .* → /);
});

test("H14b: a position with nothing open is not named; the screen leaves out the position the rule reduces", () => {
  expect(consequence(ethRule(), [SOL, leg("BTC", 1, 0n, 4, 90_000)]).join(" ")).not.toContain("BTC");
  const html = screen([SOL, ETH], "2.2").html;
  // H25 ledger (SPEC 8b "Rule page"): the consequence is the page's dark area without the caption "Consequence";
  // the slice is its #summary (was the text from "Consequence" to "Worst accepted fill").
  expect(html).toContain('<div id="summary">');
  const summary = text(html.split('<div id="summary">')[1]!.split('</div><div id="rulescale">')[0]!);
  expect(summary).toContain("Your 2.26 SOL long stays as it is.");
  expect(summary).not.toContain("ETH long stays as it is");
});

test("H17: at Position to reduce, still count toward the buffer appears once; the markets note keeps its first part", () => {
  const { html } = screen([SOL, ETH], "2.2");
  const t = text(html);
  expect(t.split("still count toward the buffer").length - 1).toBe(1);
  expect(t).toContain("Only crypto positions (SOL, BTC, ETH) can be reduced in v1.");
});

// REPORT-H6 H31, SPEC 8.2 draft 17: Permission and Deployment stand in the right
// column under "Worst accepted fill" (named "Worst accepted outcome" until H11); the bar with the button spans both.
/** The element that opens at `from`, up to its own closing tag (div nesting counted). */
const element = (html: string, from: number): string => {
  const re = /<(\/?)div\b[^>]*>/g;
  re.lastIndex = from;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(from, m.index + m[0].length);
  }
  throw new Error("unclosed element");
};
// H25 ledger (SPEC 8b "Rule page", replaces H31's two columns of panels): "What you sign" holds the signed rows,
// the permission and the deployment row, after the cards "After a sale" and "Worst accepted fill"; from 1100 px it
// stands in the right column (CSS), below 900 px it opens as a sheet. Nothing of it stands in the form.
test("H31, H25: What you sign after the worst accepted fill, with the permission before the deployment, outside the form", () => {
  const { html } = screen([SOL, ETH], "2.2");
  const worst = html.indexOf("<h2>Worst accepted fill</h2>");
  const sign = html.indexOf('<h2 id="signtitle">What you sign</h2>');
  const perm = html.indexOf("<h3>Permission you grant on Phoenix</h3>");
  const dep = html.indexOf("<summary>Deployment</summary>");
  expect(worst).toBeGreaterThan(-1);
  expect(sign).toBeGreaterThan(worst);
  expect(perm).toBeGreaterThan(sign);
  expect(dep).toBeGreaterThan(perm);
  expect(html.split('<form id="ruleform"')[1]!.split("</form>")[0]).not.toContain("Permission you grant on Phoenix");
});

// REPORT-H11 task 7 (H60), SPEC 8.2 (draft 25): the permission block opens with one plain sentence,
// then Phoenix's own terms; "Phoenix calls this position authority." replaces the note line. These
// sentences are body text (16 px): paragraphs without the note class.
test("H60: the permission block opens with the plain sentence", () => {
  const { html } = screen([SOL, ETH], "2.2");
  // H25 ledger (SPEC 8b): the permission is a part of "What you sign" under an h3 (was a panel with an h2); its
  // terms are lines with a check or caution mark, and the deployment row follows it.
  const block = html.slice(html.indexOf("<h3>Permission you grant on Phoenix</h3>"));
  const body = block.slice(0, block.indexOf("</section>"));
  expect(body).toMatch(
    /^<h3>Permission you grant on Phoenix<\/h3><p class="permtext">You allow an address that only the Breaker program can sign for to place one order for this wallet, until the rule expires\.<\/p><ul class="signlines">(<li class="(yes|caution)"><svg[^]*?<\/svg><span>[^<]*<\/span><\/li>)+<\/ul><p class="permtext">Phoenix calls this position authority\.<\/p><details class="deployrow">/,
  );
  expect(html).not.toContain("Position authority for a one-time delegate address");
  expect(body).not.toContain('class="note"');
});

// REPORT-H11 task 3 (H56), SPEC 8.2 (draft 25): "Worst accepted fill"; at the field only the cap; the
// derivation under "About these limits" with leverage, maintenance factor, taker fee and read date; no
// sentence says a fill raises the dollar buffer without those values. Owner, H11: the worst accepted
// fill is computed at the trigger in the opening scenario, whatever scenario the stress test shows.
const paragraphs = (html: string) => [...html.matchAll(/<(p|small|li|div)[^>]*>([^<]*(?:<(?!\/?(p|small|li|div)\b)[^>]*>[^<]*)*)<\/\1>/g)].map((m) => text(m[2]!).trim());
test("H56: the worst accepted fill, under that name, in the opening scenario", () => {
  const { html, input } = screen([SOL, ETH], "2.2");
  // H25 ledger (SPEC 8b): the card "Worst accepted fill" (an h2; was a bold caption in the warning block).
  expect(html).toContain("<h2>Worst accepted fill</h2>");
  expect(html).not.toContain("Worst accepted outcome");
  const worst = text(html.slice(html.indexOf('<div id="worst">'), html.indexOf("</div></section>", html.indexOf('<div id="worst">'))));
  expect(worst).toContain(`Scenario: “${input.opening.label}”.`);
});

test("H56: at the field only the cap, from the values read", () => {
  const { html } = screen([SOL, ETH], "2.2", 53.32, "SOL");
  const hint = text(html.slice(html.indexOf('id="hint-limit"'), html.indexOf("</small>", html.indexOf('id="hint-limit"'))));
  expect(hint).toContain("For SOL the price limit can be at most 1.96%.");
  expect(hint).not.toMatch(/dollar buffer|leverage|maintenance factor/);
});

test("H56: the derivation under About these limits names leverage, maintenance factor, taker fee and read date", () => {
  for (const kind of ["demo", "account"] as const) {
    const n = helpNotes(SOL, risk(0), kind, false, Date.UTC(2026, 11, 4, 15, 36) );
    expect(n.cap).toBe("For SOL the price limit can be at most 1.96%.");
    expect(n.why).toContain("25× leverage");
    expect(n.why).toContain("maintenance factor 50%");
    expect(n.why).toContain("a taker fee of 0.035% (a fixed value in the Breaker program, not read from chain)");
    expect(n.why).toContain(kind === "demo" ? "read from chain on 2 December 2026" : "read from the perp asset map on chain at 2026-12-04 15:36 UTC");
    expect(n.why).toContain("With these values a fill at the price limit still raises the dollar buffer.");
  }
  const { html } = screen([SOL, ETH], "2.2", 53.32, "SOL");
  const about = html.slice(html.indexOf("<summary>About these limits</summary>"), html.indexOf("</details>", html.indexOf("<summary>About these limits</summary>")));
  expect(about).toContain("a taker fee of 0.035% (a fixed value in the Breaker program, not read from chain)");
  // Every paragraph that says the dollar buffer rises carries the values it was calculated with.
  for (const t of paragraphs(html).filter((t) => /dollar buffer/i.test(t))) {
    expect(t).toMatch(/\d+× leverage/);
    expect(t).toMatch(/maintenance factor \d+%/);
    expect(t).toMatch(/taker fee of 0\.035% \(a fixed value in the Breaker program, not read from chain\)/);
    expect(t).toMatch(/read from/);
  }
});

test("H56: no source sentence says every fill raises the dollar buffer", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../src/", import.meta.url).pathname;
  for (const f of readdirSync(dir).filter((x: string) => x.endsWith(".ts"))) {
    const src = readFileSync(dir + f, "utf8");
    expect([f, /every (accepted )?fill raises/i.test(src)]).toEqual([f, false]);
  }
});

// REPORT-H12 task 5 (H69), SPEC 8.2 and 9 (draft 27): leverage and maintenance factor are read from
// chain, with the date; the taker fee is not. The dated parenthesis qualifies leverage and factor
// only, and the fee carries its own parenthesis.
test("H69: the read date does not stand in the same parenthesis as the taker fee", () => {
  for (const kind of ["demo", "account"] as const) {
    const why = helpNotes(SOL, risk(0), kind, false, Date.UTC(2026, 11, 4, 15, 36)).why;
    const start = why.indexOf("With ");
    const groups = [...why.slice(start).matchAll(/([^()]*)\(([^()]*)\)/g)].map((m) => ({ before: m[1]!, inside: m[2]! }));
    const dated = groups.filter((g) => /read from (chain on|the perp asset map)/.test(g.inside));
    expect(dated.length).toBe(1);
    // What the dated parenthesis qualifies: leverage and maintenance factor, no fee.
    expect(dated[0]!.before).toMatch(/\d+× leverage and maintenance factor \d+% $/);
    expect(dated[0]!.before).not.toMatch(/fee/);
    expect(dated[0]!.inside).not.toMatch(/fee/);
    // The fee's own parenthesis.
    const fee = groups.find((g) => /taker fee of 0\.035% $/.test(g.before))!;
    expect(fee.inside).toBe("a fixed value in the Breaker program, not read from chain");
  }
  expect(helpNotes(SOL, risk(0), "demo", false).why).toContain(
    "With 25× leverage and maintenance factor 50% (mainnet values, read from chain on 2 December 2026) and a taker fee of 0.035% (a fixed value in the Breaker program, not read from chain), a sale of SOL lowers",
  );
});

// REPORT-H14 task 4 (H74), SPEC 8.2 (draft 28): where the chain stores a maintenance factor above 50%,
// the page names 50% as the factor the cap uses and says so in the same bracket as the date, with this
// wording. On mainnet SOL, BTC and ETH store 50% (read 2 December), so only a stored 67% shows it.
test("H74: a stored factor above 50% is named in the dated bracket, the cap uses 50%", () => {
  const high = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 6700 };
  const account = helpNotes(SOL, high, "account", false, Date.UTC(2026, 11, 4, 15, 36)).why;
  expect(account).toContain(
    "With 25× leverage and maintenance factor 50% (read from the perp asset map on chain at 2026-12-04 15:36 UTC; stored 67%, the cap uses at most 50%) and a taker fee of 0.035%",
  );
  const demo = helpNotes(SOL, high, "demo", false).why;
  expect(demo).toContain("maintenance factor 50% (mainnet values, read from chain on 2 December 2026; stored 67%, the cap uses at most 50%)");
  // The cap is the one for 50%: 2.00% of the value sold, 1.96% after the fee.
  expect(demo).toContain("lowers the maintenance margin by 2.00% of the value sold");
  expect(demo).toContain("for SOL the cap is 1.96%");
  // At 50% stored there is no note.
  expect(helpNotes(SOL, risk(0), "demo", false).why).not.toContain("stored");
});

// H94 (SPEC 8.2, draft 31): the Deployment block opens with the sentence on wallet warnings.
// H97 (SPEC 8.2, draft 32): at the button, the cost of arming; on the account page only.
test("H94/H97: the Deployment block opens with the warning sentence; the arming cost stands at the button", () => {
  const { html, input } = screen([SOL, ETH], "2.2");
  // H25 ledger (SPEC 8b): the deployment block is a row in "What you sign" that opens it (was a panel).
  expect(html).toContain("<summary>Deployment</summary><p class=\"permtext\">This site and this program are new, so your wallet may show a warning before you sign.");
  const bar = html.slice(html.indexOf('<div class="signrow signbar">'));
  expect(bar.indexOf('<p class="note armcost">Besides the transaction fee, arming pays rent')).toBeGreaterThan(bar.indexOf('id="arm"'));
  const demo = ruleScreenHtml({ ...input, kind: "demo" });
  expect(demo).not.toContain("armcost");
});
