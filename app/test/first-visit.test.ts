import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { stressFinding } from "../src/findings";
import { chartMaxHeight, OPEN_ACCOUNT, stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// H108 (SPEC 8 "First visit" and "First screen", lines 147-156, draft 34): the stress test opens without
// an introduction. While the sample is on screen the line stands directly below the finding; below the
// finding and its line no further sentence (for every account); no line on the sample above the finding;
// no note beside the button; below 1200 px a plain link "How it works" directly below the buttons, for
// the sample and for a loaded account.
const MOTTO = "Stops watch one price. Breaker watches the whole account.";
const paired = DEMO_SCENARIOS[0]!;
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "Phoenix / Account", action: OPEN_ACCOUNT, snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
const HOWLINK = '<p class="howbelow"><button type="button" class="howlink" data-howitworks>How it works</button></p>';

test("H108: for the sample the line stands directly below the finding, then the buttons, then the link", () => {
  const html = stressPageHtml(input());
  expect(html).toMatch(
    new RegExp(`<div class="heading stresshead"><div><h1 id="finding" class="finding">[\\s\\S]*?</h1><p class="findingline" id="findingline">${MOTTO}</p><div class="findactions"><button class="darkbtn" id="comparebtn" data-nav="compare">Compare with and without Breaker</button>${OPEN_ACCOUNT}</div>${HOWLINK}</div></div>`),
  );
  expect(html.split(MOTTO).length - 1).toBe(1);
});

test("H108: a loaded account has no line, keeps its breadcrumb, and the link stands below its button", () => {
  const html = stressPageHtml(input({ kind: "account" }));
  expect(html).not.toContain(MOTTO);
  expect(html).toContain('<div class="trail">Phoenix / Account</div><h1 id="finding" class="finding">');
  expect(html).toMatch(/<\/h1><\/div><div class="headact">([^]*?)<\/div><\/div>/);
  expect(html).toContain(`<div class="headact">${OPEN_ACCOUNT}${HOWLINK}</div>`);
});

test("H108: no band, no sample line, no sentence on places, no note beside the button, for every account", () => {
  for (const kind of ["demo", "account"] as const)
    for (const ruleOn of [false, true]) {
      const html = stressPageHtml(input({ kind, ruleOn }));
      for (const s of ['class="intro', "samplenote", 'id="places"', "hasband", "readonly", "The account below is a sample", "The account reaches the liquidation level"])
        expect({ kind, ruleOn, s, found: html.includes(s) }).toEqual({ kind, ruleOn, s, found: false });
    }
  // The finding carries no places sentence either.
  const f = stressFinding({ account: DEMO_ACCOUNT, scenario: paired, legs: demoLegs(), max: 9, rule: input().rule, ruleOn: false, opts: DEMO_RULE_OPTIONS });
  expect("places" in f).toBe(false);
});

test("H108: from 1200 px Buffer now says what the buffer is; the sentence on 1.00x stays below that", () => {
  for (const kind of ["demo", "account"] as const) {
    const html = stressPageHtml(input({ kind }));
    expect(html).toContain('<p class="nowtext"><span class="nowdef">The collateral value is 3.11 times the maintenance margin.</span> <span class="nowliq">At 1.00× the account can be liquidated.</span></p>');
  }
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  expect(css).toMatch(/@media \(min-width:1200px\)\{[^}]*\.buffernow \.nowliq\{display:none\}/);
});

test("H108: from 1200 px the chart is the window's height minus 440, never below 320", () => {
  expect(chartMaxHeight(880)).toBe(440);
  expect(chartMaxHeight(945)).toBe(505);
  expect(chartMaxHeight(780)).toBe(340);
  expect(chartMaxHeight(700)).toBe(320);
});

test("H108: the link shows below 1200 px only", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  expect(css).toMatch(/@media \(min-width:1200px\)\{[^}]*\.howbelow\{display:none\}/);
});
