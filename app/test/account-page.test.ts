import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { comparison, DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { comparePageHtml, compareSteps } from "../src/compare-view";
import { stressFinding } from "../src/findings";
import { ruleAction } from "../src/html";
import {
  bufferScale,
  greenCard,
  HOW_WORKS,
  levelRows,
  levelsTitle,
  scenarioInfo,
  tryLabel,
  withBreakerLine,
} from "../src/account-page";
import { accountChart, finding, OPEN_ACCOUNT, stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// Auftrag H25, SPEC 8b "Account page (the stress test)" (owner decision, 6 December, draft 39). Values come from
// the model (packages/core) through the functions the comparison uses; texts are SPEC's.
const paired = DEMO_SCENARIOS[0]!;
const MOTTO = "Stops watch one price. Breaker watches the whole account.";
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "Phoenix / Account", action: OPEN_ACCOUNT, snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
// Visible text: the no-wrap spans that keep a market with its value (keep) are not word breaks.
const text = (html: string) =>
  html.replace(/<span class="nw">(.*?)<\/span>/g, "$1").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("8b: the way to the rule page reads Preview a rule, or Protect with a rule where the account can be armed", () => {
  expect(ruleAction(false)).toBe("Preview a rule");
  expect(ruleAction(true)).toBe("Protect with a rule");
  expect(stressPageHtml(input())).toContain(">Preview a rule</button>");
  const armable = stressPageHtml(input({ kind: "account", canArm: true }));
  expect(armable).toContain(">Protect with a rule</button>");
  expect(armable).not.toContain("Set up a rule");
});

test("8b head: the finding is the heading, the line below it on the sample, the rule button at the head", () => {
  const html = stressPageHtml(input());
  expect(html).toMatch(new RegExp(`<h1 id="finding" class="finding">This account can be liquidated before either stop triggers\\.</h1><p class="findingline" id="findingline">${MOTTO}</p>`));
  // From 900 px the way to the rule page stands at the right of the head (CSS); one button in the head.
  expect(html).toMatch(/<div class="accthead">[^]*?<button class="darkbtn torule headrule" data-nav="rule">Preview a rule<\/button><\/div>/);
  // The chip above the heading while the sample is on screen (from 900 px, CSS).
  expect(html).toContain('<p class="samplechip">Sample account, simulated</p>');
  const acct = stressPageHtml(input({ kind: "account" }));
  expect(acct).not.toContain(MOTTO);
  expect(acct).not.toContain("samplechip");
  expect(acct).toContain('<div class="trail">Phoenix / Account</div>');
});

test("8b head: no compare button below the finding, no How it works link, no checkbox for the rule's effect", () => {
  for (const kind of ["demo", "account"] as const) {
    const html = stressPageHtml(input({ kind }));
    for (const gone of ["howbelow", 'id="ruleeffect"', "Show the effect of the proposed rule"]) expect({ kind, gone, found: html.includes(gone) }).toEqual({ kind, gone, found: false });
    // The head holds the finding, its line and the rule button; the comparison's ways are the row "With Breaker"
    // and the green card's link.
    const head = html.split('<div class="accthead">')[1]!.split('<section class="levels"')[0]!;
    expect(head).not.toContain('data-nav="compare"');
  }
});

test("8b levels card: titled after the scenario, its info, the move's label, the events in order", () => {
  expect(levelsTitle(paired, true)).toBe("As SOL and NVDA fall");
  expect(levelsTitle(DEMO_SCENARIOS[1]!, true)).toBe("As SOL falls");
  expect(levelsTitle(DEMO_SCENARIOS[2]!, true)).toBe("As NVDA falls");
  expect(levelsTitle({ id: "fall", label: "Markets fall", primary: "SOL", factors: { SOL: 1, BTC: 1 } }, false)).toBe("Markets fall, simulated");
  expect(scenarioInfo(paired, true)).toBe("Both markets fall: NVDA moves 5/7 as much as SOL. Simulated.");
  const f = finding(input());
  expect(levelRows(f.events)).toEqual([
    { n: 1, kind: "liq", name: "Liquidation level", at: "SOL −6.2%" },
    { n: 2, kind: "stop", name: "NVDA stop $143.30", at: "SOL −7.0%", note: "0.8 percentage points after the liquidation level" },
    { n: 3, kind: "stop", name: "SOL stop $66.30", at: "SOL −8.0%", note: "1.8 percentage points after the liquidation level" },
  ]);
  const html = stressPageHtml(input());
  const card = html.split('<section class="levels"')[1]!.split("</section>")[0]!;
  expect(text(card)).toContain("As SOL and NVDA fall");
  expect(text(card)).toContain("SOL move");
  expect(card).toContain('popovertarget="levelsinfo"');
  expect(text(html.match(/<div popover id="levelsinfo"[^>]*>(.*?)<\/div>/)![1]!)).toBe("Both markets fall: NVDA moves 5/7 as much as SOL. Simulated.");
  const rows = [...card.matchAll(/<li class="level (\w+)">(.*?)<\/li>/g)].map((m) => text(m[2]!));
  // Number, name and move (SPEC 8b). The stops' notes stand in the legend from 900 px (below).
  expect(rows).toEqual(["1 Liquidation level SOL −6.2%", "2 NVDA stop $143.30 SOL −7.0%", "3 SOL stop $66.30 SOL −8.0%"]);
  const legend = html.split('<ol class="events" id="events"')[1]!.split("</ol>")[0]!;
  expect([...legend.matchAll(/<li class="ev (\w+)">(.*?)<\/li>/g)].map((m) => text(m[2]!))).toEqual([
    "1 Liquidation level SOL −6.2%",
    "2 NVDA stop $143.30 SOL −7.0% 0.8 percentage points after the liquidation level",
    "3 SOL stop $66.30 SOL −8.0% 1.8 percentage points after the liquidation level",
  ]);
});

test("8b levels card: the row With Breaker has the comparison's values and leads to it; only where there is a comparison", () => {
  const [, sale, outcome] = comparison();
  const line = `Sells ${sale!.soldUnits} SOL at SOL −${sale!.sol.toFixed(1)}%; the liquidation level moves to SOL −${outcome!.withLiquidationAt!.toFixed(1)}%.`;
  expect(withBreakerLine()).toBe(line);
  expect(line).toBe("Sells 200 SOL at SOL −2.8%; the liquidation level moves to SOL −7.6%.");
  // The same sale as the comparison's step "Sale".
  expect(compareSteps()[1]!.line).toBe("SOL −2.8%: Breaker sells 200 SOL");
  const card = stressPageHtml(input()).split('<section class="levels"')[1]!.split("</section>")[0]!;
  const row = card.match(/<button type="button" class="withbreaker" data-nav="compare">(.*)<\/button>$/)?.[1];
  expect(row).toBeDefined();
  // Last in the card, with its title and the comparison's values.
  expect(text(row!)).toBe("With Breaker Sells 200 SOL at SOL −2.8%; the liquidation level moves to SOL −7.6%.");
  // A loaded account has no comparison: no row.
  expect(stressPageHtml(input({ kind: "account" }))).not.toContain("withbreaker");
});

test("8b How Breaker works: three steps in both lengths and the sentence it cannot withdraw", () => {
  const steps = [...HOW_WORKS.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]!);
  expect(steps.length).toBe(3);
  const parts = steps.map((s) => [s.match(/<b>(.*?)<\/b>/)![1], s.match(/<span class="short">(.*?)<\/span>/)![1], s.match(/<span class="long">(.*?)<\/span>/)![1]]);
  expect(parts).toEqual([
    ["You sign one rule", "On Phoenix: trigger, position, maximum.", "For your Phoenix cross-margin account: a trigger for its buffer, the position to reduce and how much at most."],
    ["Breaker watches the whole account", "Buffer: collateral ÷ maintenance margin.", "Its buffer is the collateral value divided by the maintenance margin of all positions together. Breaker's keeper checks it."],
    ["Below your trigger, it sells once", "One reduce-only order, placed on-chain.", "An on-chain program places one reduce-only order within your limits. If it would not raise the buffer, nothing changes."],
  ]);
  expect(HOW_WORKS).toMatch(/<h2[^>]*>How Breaker works<\/h2>/);
  expect(HOW_WORKS).toMatch(/<p class="cannot"><svg[^>]*aria-hidden="true"[^>]*>.*?<\/svg>It cannot withdraw or open positions\.<\/p>/);
  // On the sample and on a loaded account.
  for (const kind of ["demo", "account"] as const) expect(stressPageHtml(input({ kind }))).toContain(HOW_WORKS);
});

test("8b green card: With a rule at 2.20x, the comparison's difference and levels, the link to the comparison", () => {
  const [, , outcome] = comparison();
  const d = Math.round(outcome!.withEc) - Math.round(outcome!.withoutEc);
  // The difference as the comparison's difference card names it (SPEC 8b; the headline sentence is gone).
  expect(comparePageHtml({ step: "outcome", nvdaTest: false })).toContain(`<p class="diffvalue"><b>+$${d}</b></p>`);
  const g = greenCard();
  expect(text(g)).toBe(
    `With a rule at 2.20× +$${d} more collateral value at SOL −6.4% than without a rule, in this simulation. The account is still open there, and the liquidation level moves from SOL −6.2% to SOL −7.6%. Compare with and without Breaker`,
  );
  expect(d).toBe(486);
  expect(g).toContain('<button type="button" class="linkbtn" id="comparebtn" data-nav="compare">Compare with and without Breaker</button>');
  expect(stressPageHtml(input())).toContain(g);
  expect(stressPageHtml(input({ kind: "account" }))).not.toContain("greencard");
});

test("8b Buffer now below 900 px: a scale from 0x to 4x with the zone, the trigger and the buffer now", () => {
  const s = bufferScale(3.11, 2.2, "proposed");
  expect(s).toContain('<i class="scalezone" style="width:25%"></i>');
  expect(s).toContain('<i class="scaletrig" style="left:55%"></i>');
  expect(s).toContain('<i class="scaledot" style="left:77.75%"></i>');
  // "Liquidation level", not "Liquidation": the page names the level, never a liquidation as an event (SPEC 8.1).
  expect(text(s)).toBe("Proposed trigger 2.20× Liquidation level 1.00× 4×");
  expect(text(bufferScale(3.11, 2.2, "armed"))).toBe("Your trigger 2.20× Liquidation level 1.00× 4×");
  // Above 4x the dot stands at the end.
  expect(bufferScale(7.5, 2.2, "proposed")).toContain('<i class="scaledot" style="left:100%"></i>');
  const html = stressPageHtml(input());
  const card = html.split('<section class="card buffernow"')[1]!.split("</section>")[0]!;
  expect(card).toContain('<b class="valuefit" id="b0">3.11×</b>');
  expect(card).toContain("The collateral value is 3.11 times the maintenance margin.");
  expect(card).toContain(bufferScale(3.11, 2.2, "proposed"));
});

test("8b Try a fall: today's controls, the buffer labelled with its move and without a rule", () => {
  expect(tryLabel(paired, 4.2)).toBe("buffer at SOL −4.2%, without a rule (simulated)");
  expect(tryLabel({ id: "fall", label: "Markets fall", primary: "SOL", factors: { SOL: 1, BTC: 1 } }, 17.3)).toBe("buffer at markets −17.3%, without a rule (simulated)");
  const html = stressPageHtml(input());
  const tryCard = html.split('<section class="card scenariocard')[1]!.split("</section>")[0]!;
  expect(tryCard).toMatch(/<h2 id="sctitle">Try a fall<\/h2>/);
  for (const id of ["mode", "shock", "out", "rangelabel", "moves", "b1", "inlabel", "chip", "verdict"]) expect(tryCard).toContain(`id="${id}"`);
  expect(tryCard).toContain("In this sample NVDA falls 5/7 as far as SOL.");
});

test("8b chart: both lines at every visit, the rule-off events numbered, the sale and the level with the rule labelled", () => {
  const i = input();
  const c = accountChart(i);
  expect(c.lines.map((l) => l.cls)).toEqual(["l-without", "l-past", "l-with"]);
  // No label inside the plot for the two lines: the legend below the chart names them.
  expect(c.lines.every((l) => !l.label)).toBe(true);
  expect(c.markers!.map((m) => [m.n, m.cls])).toEqual([[1, "liq"], [2, "stop"], [3, "stop"]]);
  expect(c.vline).toBeUndefined();
  expect(c.notes!.map((n) => n.text)).toEqual(["Breaker sells 200 SOL at SOL −2.8%", "With the rule: SOL −7.6%"]);
  // The finding stays the rule-off finding.
  expect(finding(i).sentence).toBe("This account can be liquidated before either stop triggers.");
  // Height: 0.40 of the card's width; the card is the chart's width and 2 x 24 px padding.
  expect(c.heightOf!(600)).toBe(Math.round(0.4 * 648));
  const html = stressPageHtml(i);
  expect(html).toMatch(/<ul class="linelegend"[^>]*><li><i class="lg l-without"[^>]*><\/i>Without a rule<\/li><li><i class="lg l-with"[^>]*><\/i>With the proposed rule \(trigger 2\.20×\)<\/li><\/ul>/);
  expect(html).toContain("Simulated, with and without the proposed rule");
  expect(html).toContain('popovertarget="chartinfo"');
});

test("8b chart: the comparison's chart is unchanged (vertical marker, numbered sale and level with the rule)", () => {
  const f = stressFinding({ account: DEMO_ACCOUNT, scenario: paired, legs: demoLegs(), max: 9, rule: input().rule, ruleOn: true, opts: DEMO_RULE_OPTIONS });
  expect(f.events.map((e) => e.kind)).toEqual(["sale", "liq", "stop", "liqWith", "stop"]);
});

test("8b: every id the refresh fills is on the page, for both kinds", () => {
  for (const kind of ["demo", "account"] as const) {
    const html = stressPageHtml(input({ kind }));
    for (const id of ["b0", "b1", "chip", "verdict", "moves", "rangelabel", "out", "shock", "rows", "stopcount", "scline", "stline", "margins", "chart", "events", "inlabel"])
      expect({ kind, id, found: html.includes(`id="${id}"`) }).toEqual({ kind, id, found: true });
  }
});

test("8b look: no new colours in the app layout's rules", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const at = css.indexOf("App layout (SPEC 8b");
  expect(at).toBeGreaterThan(0);
  const tokens = new Set([...css.slice(0, at).matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((m) => m[0].toUpperCase()));
  const used = [...css.slice(at).matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((m) => m[0].toUpperCase());
  expect(used.filter((c) => !tokens.has(c))).toEqual([]);
});
