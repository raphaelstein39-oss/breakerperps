import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { LIQUIDATION_FEE, type LiquidationCharges } from "../../packages/core/src/liquidation-fee";

// H96: nothing read for the account's markets.
const NOT_READ: LiquidationCharges = { fee: null, haircut: null, readOn: null };
import { comparison, saleCost } from "../../packages/core/src/demo";
import { compareChart, compareHeadline, comparePageHtml as compareMarkup, compareSteps, nvdaAtStop, type CompareStepId } from "../src/compare-view";

// REPORT-H14 task 5 (H75): the page keeps each market with its value in a no-wrap span. These tests
// read the text, so the spans are taken out before matching; every expectation is unchanged.
const unkeep = (h: string) => h.replace(/<span class="nw">([^<]*)<\/span>/g, "$1");
const comparePageHtml = (i: Parameters<typeof compareMarkup>[0]) => unkeep(compareMarkup(i));

// REPORT-H6 H33, SPEC 8.1 and 10 (draft 17), design/wide/compare-1920-outcome.png:
// the guided comparison in money values. The page leads with the outcome in
// dollars, the steps are three numbered buttons, the chart is the stress
// test's chart with the rule's effect on, and every dollar value comes from
// packages/core's model; a difference is the difference of the values shown.

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c))).replace(/\s+/g, " ").trim();
const page = (step: CompareStepId, fee: LiquidationCharges = NOT_READ) => comparePageHtml({ step, nvdaTest: false, fee });
const block = (html: string, cls: string) => text((html.split(`class="${cls}"`)[1] ?? "").replace(/^[^>]*>/, "").split("</section>")[0]!);
const STEPS: CompareStepId[] = ["start", "sale", "outcome"];

test("H33: the page leads with the outcome in money, and the sentence stays in every step", () => {
  for (const step of STEPS) {
    const h1 = page(step).match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];
    expect([step, h1]).toEqual([step, "With the rule, the account is still open at SOL −6.4% and holds $486 more in this simulation."]);
  }
});

test("H33: the headline is formed from the two values shown at the end of the path and the buffer with the rule there", () => {
  // REPORT-H11 task 9 (H62), SPEC 8.1 (draft 25): named as a result of the simulation, with the place.
  expect(compareHeadline(1641.57, 2127.56, 1.39, "SOL −6.4%")).toBe("With the rule, the account is still open at SOL −6.4% and holds $486 more in this simulation.");
  expect(compareHeadline(1641.57, 2127.56, 0.97, "SOL −6.4%")).toBe("With the rule, the account is below the liquidation level at SOL −6.4% and holds $486 more in this simulation.");
  expect(compareHeadline(2127.56, 1641.57, 1.2, "SOL −6.4%")).toBe("With the rule, the account is still open at SOL −6.4% and holds $486 less in this simulation.");
  // Shown values, not exact ones: $1,642 and $2,129 shown give $487.
  expect(compareHeadline(1641.5, 2128.5, 1.4, "SOL −6.4%")).toBe("With the rule, the account is still open at SOL −6.4% and holds $487 more in this simulation.");
  // The place comes from the model's end of the path, as the outcome step names it.
  expect(page("outcome")).toContain(`<h1 id="finding" class="finding">With the rule, the account is still open at SOL −6.4% and holds $486 more in this simulation.</h1>`);
  expect(compareSteps()[2]!.line.startsWith("SOL −6.4%:")).toBe(true);
});

test("H33: three numbered step buttons, each with its name and one line; the chosen one carries aria-current=step", () => {
  expect(compareSteps().map((s) => [s.n, s.name, s.line])).toEqual([
    [1, "Start", "Both positions open, buffer 3.11×"],
    [2, "Sale", "SOL −2.8%: Breaker sells 200 SOL"],
    [3, "Outcome", "SOL −6.4%: with and without the rule"],
  ]);
  for (const step of STEPS) {
    const html = page(step);
    const buttons = [...html.matchAll(/<button[^>]*data-step="(\w+)"[^>]*>/g)];
    expect(buttons.map((b) => b[1])).toEqual(STEPS);
    expect(buttons.filter((b) => b[0].includes('aria-current="step"')).map((b) => b[1])).toEqual([step]);
    // Below 700 px the chosen step's line stands below the row (CSS shows one of the two).
    expect(text((html.split('class="stepnow note"')[1] ?? "").replace(/^[^>]*>/, "").split("</p>")[0]!)).toBe(compareSteps().find((s) => s.id === step)!.line);
  }
});

test("H33: collateral value without and with the rule, buffer and state in words, and the difference, per step", () => {
  expect(block(page("start"), "card collateral")).toBe(
    "Collateral value at SOL 0.0% (simulated) Without the rule $5,900 Buffer 3.11×. Both positions are open. With the rule $5,900 Buffer 3.11×. Both positions are open. No difference at this step",
  );
  expect(block(page("sale"), "card collateral")).toBe(
    "Collateral value at SOL −2.8% (simulated) Without the rule $4,037 Buffer 2.18×. Nothing is sold. With the rule $4,004 Buffer 2.54×. Breaker sold 200 SOL. $33 less with the rule at this moment",
  );
  expect(block(page("outcome"), "card collateral")).toBe(
    "Collateral value at SOL −6.4% (simulated) Without the rule $1,642 Buffer 0.91×. The liquidation level was reached at SOL −6.2%. With the rule $2,128 Buffer 1.39×. The account is still open. $486 more with the rule on this path " +
      "$1,642 is a calculated continuation with unchanged positions. The rule buys room; it does not rule out liquidation. With the rule the account reaches the liquidation level at SOL −7.6%.",
  );
  // The value without the rule is set apart only while its buffer is at or below 1.00×.
  expect(page("outcome")).toContain('<b class="dollars critical">$1,642</b>');
  expect(page("sale")).not.toContain("dollars critical");
});

test("H33: a difference is the difference of the two values as shown, from the model", () => {
  const [, sale, outcome] = comparison();
  const shown = (n: number) => Math.round(n);
  expect(shown(sale!.withoutEc) - shown(sale!.withEc)).toBe(33);
  expect(shown(outcome!.withEc) - shown(outcome!.withoutEc)).toBe(486);
});

test("H33: what the sale cost, from the model", () => {
  expect(block(page("outcome"), "card salecost")).toBe(
    "What the sale cost Taker fee $4.89 Sold below the mark $28 (99.8% of the mark) Minimum sale price 98.5% of the mark You no longer hold the 200 SOL. If SOL returned to its starting price after the sale, the account with the rule would hold $437 less than without it.",
  );
  const c = saleCost();
  expect(Math.round(c.backAtStart.without) - Math.round(c.backAtStart.with)).toBe(437);
});

// H96 (SPEC 8.1 and 9, draft 32; was REPORT-H7 task 5, H45): the market-order fee and the haircut's lowest
// and highest tier, with the date of the read; at 0 the fee is named as 0 and not as charged; a value not
// read for every market is not named; the observation sentence; never a dollar amount.
const ENDING = "No dollar amount is given for a liquidation: how much Phoenix closes, and at what price, is not modelled.";
const OBSERVED = "Phoenix's public source does not say what the haircut applies to; in three transfers on 4 December 2026 it was 1% of the loss realised by the transfer.";
const HAIRCUT = { lowBps: 100, highBps: 400, low: "1%", high: "4%" };
test("H96: fee 0 and the haircut's tiers, read for every market (the SPEC's sample)", () => {
  const t = block(page("outcome", { fee: { bps: 0, percent: "0%" }, haircut: HAIRCUT, readOn: "4 December 2026" }), "card liqcost");
  expect(t).toBe(`Liquidation on Phoenix By market order: fee 0%. By transfer to the backstop: haircut 1% in the lowest size tier, up to 4% in the highest. Read from chain on 4 December 2026. ${OBSERVED} ${ENDING}`);
  expect(t).not.toMatch(/charge|fee on|\$|prevent/);
});

test("H96: a market-order fee above 0", () => {
  const t = block(page("outcome", { fee: { bps: 250, percent: "2.5%" }, haircut: HAIRCUT, readOn: "4 December 2026" }), "card liqcost");
  expect(t).toStartWith("Liquidation on Phoenix By market order: fee 2.5% of the liquidated value. By transfer to the backstop:");
  expect(t).not.toMatch(/charge|\$/);
});

test("H96: a value not read for every market is not named", () => {
  const t = block(page("outcome"), "card liqcost");
  expect(t).toBe(`Liquidation on Phoenix No fee for a liquidation by market order is named here: it was not read from chain for every market in this account. No haircut on a transfer to the backstop is named here: it was not read from chain for every market in this account. ${ENDING}`);
  expect(t).not.toMatch(/charge|\d%|\$|Read from chain/);
  const feeOnly = block(page("outcome", { fee: { bps: 0, percent: "0%" }, haircut: null, readOn: "4 December 2026" }), "card liqcost");
  expect(feeOnly).toBe(`Liquidation on Phoenix By market order: fee 0%. No haircut on a transfer to the backstop is named here: it was not read from chain for every market in this account. Read from chain on 4 December 2026. ${ENDING}`);
});

test("H96: the sample's comparison names both values with the date of the read in core", () => {
  const t = block(comparePageHtml({ step: "outcome", nvdaTest: false }), "card liqcost");
  expect(t).toMatch(/^Liquidation on Phoenix By market order: fee 0%\. By transfer to the backstop: haircut 1% in the lowest size tier, up to 4% in the highest\. Read from chain on \d{1,2} December 2026\. /);
  expect(t).toContain(`Read from chain on ${Number(LIQUIDATION_FEE!.readOn.slice(8))} December 2026.`);
});


test("H45: no page says that Phoenix charges a fee", () => {
  const src = new URL("../src/", import.meta.url);
  for (const f of (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.(ts|css|svg)$/.test(f))) {
    const t = readFileSync(new URL(f, src), "utf8");
    expect([f, /charg(e|es|ed|ing)\b[^.]{0,80}\bfee/i.test(t)]).toEqual([f, false]);
  }
  expect(/charg(e|es|ed|ing)\b[^.]{0,80}\bfee/i.test(readFileSync(new URL("../index.html", import.meta.url), "utf8"))).toBe(false);
});

test("H33: the chart is the stress test's, with the rule's effect: the whole path in every step and a marker at the step", () => {
  const sol = { start: 0, sale: 2.8, outcome: 6.4 };
  for (const step of STEPS) {
    const c = compareChart(step);
    expect(c.max).toBe(9);
    expect(c.vline!.s).toBeCloseTo(sol[step], 9);
    expect(c.lines.some((l) => l.cls === "l-with")).toBe(true);
    expect(c.markers!.map((m) => m.n)).toEqual([1, 2, 3, 4, 5]);
  }
  expect(compareChart("outcome").vline!.label).toBe("Outcome: SOL −6.4%");
  expect(compareChart("sale").vline!.label).toBe("Sale: SOL −2.8%");
  expect(compareChart("start").vline!.label).toBe("Start: SOL 0.0%");
});

test("H33: below the chart the numbered events as on the stress test, the line on the dashed part, and the stops in words", () => {
  const html = page("outcome");
  expect([...html.matchAll(/<li class="ev[^"]*">([\s\S]*?)<\/li>/g)].map((m) => text(m[1]!))).toEqual([
    "1 SOL −2.8% Breaker sells 200 SOL: buffer 2.18× to 2.54×.",
    "2 SOL −6.2% Liquidation level without the rule. The buffer reaches 1.00×.",
    "3 SOL −7.0% NVDA stop at $143.30 is reached.",
    "4 SOL −7.6% Liquidation level with the rule, instead of SOL −6.2%.",
    "5 SOL −8.0% SOL stop at $66.30, 0.4 percentage points after the liquidation level with the rule.",
  ]);
  expect(text(html)).toContain("The dashed part below 1.00× is a calculated continuation with unchanged positions.");
  const stops = [...html.matchAll(/<div class="card stopstate">([\s\S]*?)<\/div><\/div>/g)].map((m) => text(m[1]!));
  expect(stops).toEqual([
    "NVDA stop at $143.30 Not reached at this step (NVDA −4.6%). Its level is reached at SOL −7.0%.",
    "SOL stop at $66.30 Not reached at this step (SOL −6.4%). Its level is reached at SOL −8.0%.",
  ]);
  expect(text(page("sale"))).toContain("Not reached at this step (NVDA −2.0%). Its level is reached at SOL −7.0%.");
  expect(text(html)).toContain("Test NVDA at its stop");
  expect(text(html)).toContain("Simulation assumptions");
});

test("Test NVDA at its stop: NVDA −5.0%, SOL unchanged, exactly one stop level reached, no fill", () => {
  const t = nvdaAtStop();
  expect(t.stops.map((r) => [r.symbol, r.move, r.status])).toEqual([
    ["SOL", "0.0%", "Stop not reached"],
    ["NVDA", "−5.0%", "Stop level reached"],
  ]);
  expect(t.sentence).toBe("NVDA reaches its stop level at NVDA −5.0%; SOL's stop is not reached. A reached level is not a fill: the model does not simulate stop fills.");
});

test("the NVDA stop test is its own state: its own context, heading and readings, no chart of the path", () => {
  const t = nvdaAtStop();
  expect(t.context).toBe("NVDA −5.0% / SOL 0.0%, simulated");
  expect(t.heading).toBe("NVDA reaches its stop level; SOL does not");
  // NVDA alone also takes the buffer below 2.20×: the rule sells 200 SOL at NVDA −3.5%.
  expect([t.without.value, t.without.text]).toEqual(["1.78×", "Below the trigger, nothing sold"]);
  expect([t.with.value, t.with.text]).toEqual(["2.09×", "After selling 200 of 400 SOL at NVDA −3.5%"]);
  const html = comparePageHtml({ step: "outcome", nvdaTest: true, fee: NOT_READ });
  expect(html).not.toContain('id="cchart"');
  for (const stale of ["0.91×", "1.39×", "$1,642", "$2,128"]) expect(text(html)).not.toContain(stale);
  for (const want of ["NVDA −5.0% / SOL 0.0%", "NVDA reaches its stop level; SOL does not", "1.78×", "2.09×", "Stop level reached"]) expect(text(html)).toContain(want);
});

// REPORT-H7 task 3 (H39), SPEC 8.1 (draft 19): a difference in favour of the rule stands on the pale green
// surface, a difference against it on a neutral one. The surface follows the sign from the model, not the step.
test("H39: the difference's surface follows the sign of the model's values", () => {
  const steps = comparison();
  const want = (d: number) => (d > 0 ? "diff favour" : d < 0 ? "diff against" : "diff none");
  const ids: CompareStepId[] = ["start", "sale", "outcome"];
  ids.forEach((id, k) => {
    const s = steps[k]!;
    const d = Math.round(s.withEc) - Math.round(s.withoutEc);
    const cls = page(id).match(/<div class="(diff[^"]*)"/)?.[1];
    expect([id, cls]).toEqual([id, want(d)]);
  });
  // The sale step: $33 less with the rule, so not on green.
  expect(page("sale")).toContain('<div class="diff against"><b>$33 less</b>');
  expect(page("outcome")).toContain('<div class="diff favour"><b>$486 more</b>');
});

test("H39: only a difference in favour of the rule has the pale green surface", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const rule = (sel: string) => css.match(new RegExp(`(^|\n)${sel.replace(/\./g, "\.")}\{([^}]*)\}`))?.[2] ?? "";
  expect(rule(".diff")).not.toContain("--diff-bg");
  expect(rule(".diff.favour")).toContain("background:var(--diff-bg)");
  for (const sel of [".diff.against", ".diff.none"]) expect([sel, rule(sel)]).toEqual([sel, expect.stringContaining("background:var(--workspace)")]);
});

// REPORT-H8 task 2 (H48): the third block is headed "Liquidation on Phoenix".
test("H48: the third block's heading", () => {
  expect(page("outcome")).toContain('<h2 id="liqtitle">Liquidation on Phoenix</h2>');
  expect(page("outcome")).not.toContain("What a liquidation costs");
});

// REPORT-H11 task 4 (H57), SPEC 8.1 (draft 25): in the start step the block speaks of a sale that has
// not happened yet; in Sale and Outcome it stays as it is.
test("H57: the start step's cost block is worded for a sale still to come", () => {
  expect(block(page("start"), "card salecost")).toBe(
    "What the sale will cost Taker fee $4.89 Sells below the mark $28 (99.8% of the mark) Minimum sale price 98.5% of the mark The rule sells 200 SOL at SOL −2.8%. If SOL returned to its starting price after the sale, the account with the rule would hold $437 less than without it.",
  );
  expect(block(page("start"), "card salecost")).not.toMatch(/\bsold\b|no longer hold|sale cost\b/i);
  const done = "What the sale cost Taker fee $4.89 Sold below the mark $28 (99.8% of the mark) Minimum sale price 98.5% of the mark You no longer hold the 200 SOL. If SOL returned to its starting price after the sale, the account with the rule would hold $437 less than without it.";
  for (const step of ["sale", "outcome"] as const) expect(block(page(step), "card salecost")).toBe(done);
});

// REPORT-H14 task 6 (H76), SPEC 8.1 (draft 28): the NVDA test does not show the block on what the sale
// cost: the sale it shows happens at another point than the comparison's sale and has other costs.
// Reverses H57's "the NVDA test keeps the cost block as it was"; the comparison's steps keep it.
test("H76: the NVDA test has no block on what the sale cost, whichever step it was opened from", () => {
  for (const step of STEPS) {
    const html = comparePageHtml({ step, nvdaTest: true, fee: NOT_READ });
    expect(html).not.toContain("salecost");
    expect(text(html)).not.toMatch(/What the sale (will )?cost/);
    expect(html).toContain('class="card liqcost"');
    expect(comparePageHtml({ step, nvdaTest: false, fee: NOT_READ })).toContain('class="card salecost"');
  }
});

// REPORT-H15 task 5 (H81), SPEC 8.1 (draft 29): the line below the headline says that the page opens on
// the outcome, in every step and in the NVDA test.
test("H81: the line below the headline says the page opens on the outcome", () => {
  const want = '<p class="lede">The same fall in SOL and NVDA, with and without one sale of 200 SOL. The page opens on the outcome; steps 1 and 2 show how it got there.</p>';
  for (const step of STEPS) for (const nvdaTest of [false, true]) expect(comparePageHtml({ step, nvdaTest })).toContain(want);
});
