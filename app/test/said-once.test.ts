import { expect, test } from "bun:test";
import { sourceFiles } from "./src-files";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { comparePageHtml } from "../src/compare-view";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// REPORT-H15 task 2 (H78), SPEC 8 "Said once" and 8.1 (draft 29): what the page says in one place is
// not repeated beside it. The sample's buffer now carries no note (main.ts passes none; the header says
// "Sample account, simulated" on every page), and "Liquidation on Phoenix" does not repeat the 1.00×
// sentence the chart carries. Simulated single values keep their label.
const paired = DEMO_SCENARIOS[0]!;
const input = (over: Partial<StressPageInput> = {}): StressPageInput => ({
  kind: "demo", trail: "", action: "", snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, true), shock: 4.2, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "", ...over,
});
const card = (html: string) => html.split('<section class="card buffernow"')[1]!.split("</section>")[0]!;

// H25 ledger (SPEC 8b "Try a fall": its buffer labelled "buffer at SOL −4.2%, without a rule"): the label of the
// simulated single value is the 8b label and keeps "(simulated)" (section 8 "Said once": labels on single values
// that are simulated stay), replacing "Buffer in this scenario (simulated)".
test("H78: without a source note the buffer now card has no empty note", () => {
  expect(card(stressPageHtml(input()))).not.toContain('class="note"');
  expect(stressPageHtml(input())).toContain("buffer at SOL −4.2%, without a rule (simulated)");
});

test("H78: a loaded account keeps the note on where the buffer comes from", () => {
  expect(card(stressPageHtml(input({ kind: "account", nowSource: "From a Hawkeye simulation at load." })))).toContain('<p class="note">From a Hawkeye simulation at load.</p>');
});

test("H78: main.ts passes no note for the sample account", () => {
  // B9: every file of app/src, so that the place that passes the note is read wherever it stands.
  const files = sourceFiles("src");
  for (const { name, text } of files) expect({ name, has: text.includes('"Sample account, simulated."') }).toEqual({ name, has: false });
  // positive check: the place that passes the note is among the files read
  expect(files.filter((f) => f.text.includes("nowSource:")).map((f) => f.name)).toContain("src/main.ts");
});

test("H78: Liquidation on Phoenix keeps heading, rate and date, and the sentence on dollar amounts, without the 1.00× sentence", () => {
  const html = comparePageHtml({ step: "outcome", nvdaTest: false });
  // H25 ledger (SPEC 8b): the block is the row "How Phoenix liquidates" (was the heading "Liquidation on Phoenix").
  const block = html.split('<section aria-label="How Phoenix liquidates" class="card liqcost">')[1]!.split("</section>")[0]!;
  expect(block).toContain("<summary>How Phoenix liquidates</summary>");
  expect(block).not.toContain("Below 1.00×");
  expect(block).toMatch(/Read from chain on \d+ December 2026\./);
  expect(block).toContain("No dollar amount is given for a liquidation");
});
