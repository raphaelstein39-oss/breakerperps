import { expect, test } from "bun:test";
import { DEMO_ACCOUNT, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import { evaluate, tripPoint, withRule } from "../../packages/core/src/stress";
import { afterSaleHtml, CANNOT_PREVENT, DEPLOYMENT_LEAD, permissionLinesHtml, ruleScaleHtml, ruleScreenHtml, type RuleScreenInput } from "../src/rule-screen";
import { fieldOf, parseWithField, PHOENIX_GRANTS, stepThreshold } from "../src/rule-view";
import { demoLegs } from "../src/stress-view";

// Auftrag H25, SPEC 8b "Rule page" (owner decision 6 December, draft 39; design/app-2026-12-06/): the form keeps
// every field, default, hint, check and rule of screen 2 and changes only its layout. These tests pin the parts
// 8b adds or rearranges: the trigger's − and + buttons (steps of 0.05×, through the field), the expiry as three
// segments that still count as the field "days", the head, the dark area with the scale, the two cards, "What you
// sign" with today's words split into lines, and the sample's main button.

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c))).replace(/\s+/g, " ").trim();
const SOL_RISK = { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 };
const opening = DEMO_SCENARIOS[0]!;
const sol = demoLegs().find((l) => l.symbol === "SOL")!;
const draft = { threshold: "2.2", symbol: "SOL", max: "200", min: "160", limit: "1.50", days: 7 };
const input = (over: Partial<RuleScreenInput> = {}): RuleScreenInput => ({
  kind: "demo",
  heading: (name, action = "") => `<div class="heading"><h1>${name}</h1>${action}</div>`,
  snapshot: "",
  footer: "",
  legs: demoLegs(),
  draft,
  form: parseWithField(draft, sol, SOL_RISK),
  blocker: "",
  busy: "",
  risk: SOL_RISK,
  risksLoading: false,
  account: DEMO_ACCOUNT,
  opening,
  opts: DEMO_RULE_OPTIONS,
  accountName: "Sample account (simulated)",
  deployment: '<div class="pair"><dt>Program ID</dt><dd>X</dd></div>',
  ...over,
});
const between = (html: string, a: string, b: string) => html.split(a)[1]!.split(b)[0]!;

test("8b stepper: steps of 0.05x in whole hundredths, from what is typed; nothing for a value that is not a number", () => {
  expect(stepThreshold("2.20", 1)).toBe("2.25");
  expect(stepThreshold("2.20", -1)).toBe("2.15");
  expect(stepThreshold("2.2", 1)).toBe("2.25");
  expect(stepThreshold("2.35", 1)).toBe("2.40");
  expect(stepThreshold("2.23", 1)).toBe("2.28");
  expect(stepThreshold(" 3 ", -1)).toBe("2.95");
  // No clamp of its own: the form's check reports a trigger at or below 1.00x as today.
  expect(stepThreshold("1.00", -1)).toBe("0.95");
  for (const bad of ["", "abc", "2,2x", "NaN", "Infinity"]) expect([bad, stepThreshold(bad, 1)]).toEqual([bad, null]);
});

// Added after the change (advisor review, H25): the label holds the − and + buttons, so without for= it would name the − button.
test("8b stepper: the trigger's label names the field, not the − button", () => {
  const html = ruleScreenHtml(input());
  expect(html).toContain('<label for="threshold" class="">Trigger (buffer below, × maintenance)<div class="stepper">');
  for (const k of ["symbol", "max", "min", "limit"]) expect(html).toContain(`<label for="${k}" `);
});

test("8b stepper: two 44 px buttons beside the trigger's field, which stays a text field the trader can type in", () => {
  const html = ruleScreenHtml(input());
  const field = between(html, '<div class="stepper">', "</div>");
  expect(field).toContain('<button type="button" class="stepbtn" data-threshold-step="-1" aria-label="Lower the trigger by 0.05">−</button>');
  expect(field).toContain('<button type="button" class="stepbtn" data-threshold-step="1" aria-label="Raise the trigger by 0.05">+</button>');
  expect(field).toContain('<input id="threshold" name="threshold" type="text" inputmode="decimal"');
  expect(field.indexOf('data-threshold-step="-1"')).toBeLessThan(field.indexOf('id="threshold"'));
  expect(field.indexOf('id="threshold"')).toBeLessThan(field.indexOf('data-threshold-step="1"'));
});

test("8b expiry: three segments named days in a group with the id days; the chosen one checked; the field is days", () => {
  const html = ruleScreenHtml(input());
  const group = between(html, '<div class="segments" id="days" role="radiogroup"', "</div>");
  const radios = [...group.matchAll(/<input type="radio" name="days" id="days-(\d)" value="(\d)"( checked)?>/g)].map((m) => [m[1], m[2], !!m[3]]);
  expect(radios).toEqual([["1", "1", false], ["3", "3", false], ["7", "7", true]]);
  expect(text(group.replace(/^[^>]*>/, ""))).toBe("1 day 3 days 7 days");
  // The form's input handler marks the field the trader changed by its name, so a segment counts as "days" and
  // survives a Refresh as a typed value (REPORT-H4 item 2), as the select did.
  expect(fieldOf({ id: "days-3", name: "days" })).toBe("days");
  expect(fieldOf({ id: "threshold", name: "threshold" })).toBe("threshold");
  expect(fieldOf({ id: "symbol", name: "symbol" })).toBe("symbol");
  expect(fieldOf({ id: "other", name: "" })).toBe(null);
});

test("8b head: Your rule, the chip on the sample; the sample's main button loads an account, the local example stays", () => {
  const html = ruleScreenHtml(input());
  expect(html).toContain("<h1>Your rule</h1>");
  expect(html).toContain('<p class="samplechip">Preview with the sample</p>');
  expect(html).toContain('<button type="button" class="darkbtn" id="loadtoarm">Load your account to arm</button>');
  expect(html).toContain('<button class="lightbtn" id="arm" >Arm demo rule</button>');
  const acct = ruleScreenHtml(input({ kind: "account" }));
  expect(acct).not.toContain("samplechip");
  expect(acct).not.toContain("loadtoarm");
  expect(acct).toContain('<button class="darkbtn" id="arm" >Review rule</button>');
});

test("8b dark area: the consequence sentence, the scale with Your trigger and Now, and the sentence on liquidation once", () => {
  const html = ruleScreenHtml(input());
  const dark = between(html, '<section class="rulesum"', "</section>");
  expect(text(dark)).toContain("If your buffer falls below 2.20×, Breaker can sell 160–200 of your 400 SOL once.");
  expect(dark).toContain('id="rulescale"');
  expect(text(dark)).toContain("Your trigger 2.20×");
  expect(text(dark)).toContain(`Now ${evaluate(DEMO_ACCOUNT, opening, 0).buffer.toFixed(2)}×`);
  expect(text(dark).endsWith(CANNOT_PREVENT)).toBe(true);
  expect(CANNOT_PREVENT).toBe("A rule cannot prevent liquidation in every price path.");
  expect(text(html)).not.toContain("An armed rule cannot prevent liquidation");
  expect(text(ruleScaleHtml(null, DEMO_ACCOUNT, opening))).toBe("");
});

test("8b cards: After a sale (the buffer right after the sale at the trigger, from what value) and Worst accepted fill", () => {
  const p = parseWithField(draft, sol, SOL_RISK).ok!;
  const rule = { symbol: "SOL", maxUnits: p.maxUnits, threshold: p.thresholdBps / 10_000 };
  const at = tripPoint(DEMO_ACCOUNT, opening, rule, DEMO_RULE_OPTIONS.step)!;
  const w = withRule(DEMO_ACCOUNT, opening, at, rule, at, DEMO_RULE_OPTIONS)!;
  const before = evaluate(DEMO_ACCOUNT, opening, at).buffer;
  expect(text(afterSaleHtml(p, DEMO_ACCOUNT, opening, DEMO_RULE_OPTIONS, "demo"))).toBe(`${w.bufferAfterTrip.toFixed(2)}× from ${before.toFixed(2)}× at the trigger (simulated)`);
  expect(text(afterSaleHtml(p, DEMO_ACCOUNT, opening, DEMO_RULE_OPTIONS, "demo"))).toBe("2.54× from 2.18× at the trigger (simulated)");
  const html = ruleScreenHtml(input());
  const cards = between(html, '<div class="rulecards">', '<section class="whatsign"');
  expect(cards).toContain('<h2>After a sale</h2><div id="aftersale">');
  expect(cards).toContain('<h2>Worst accepted fill</h2><div id="worst">');
  expect(afterSaleHtml(null, DEMO_ACCOUNT, opening, DEMO_RULE_OPTIONS, "demo")).toBe("");
});

test("8b What you sign: the signed rows, today's permission text split into lines with the same words, the deployment row", () => {
  const html = ruleScreenHtml(input());
  const sign = between(html, '<section class="whatsign"', "</section>");
  expect(sign).toContain('<h2 id="signtitle">What you sign</h2>');
  expect(sign).toContain('<h3>Limits enforced by Breaker</h3><div id="limits">');
  expect(sign).toContain("<h3>Permission you grant on Phoenix</h3>");
  // The lines joined are today's words, unchanged: the lead sentence, Phoenix's terms, the closing sentence.
  const lines = [...permissionLinesHtml("SOL").matchAll(/<(?:li|p)[^>]*>([\s\S]*?)<\/(?:li|p)>/g)].map((m) => text(m[1]!));
  expect(lines).toEqual([
    "You allow an address that only the Breaker program can sign for to place one order for this wallet, until the rule expires.",
    ...PHOENIX_GRANTS("SOL"),
    "Phoenix calls this position authority.",
  ]);
  // Protections with a check mark, limits with a caution mark.
  const marks = [...permissionLinesHtml("SOL").matchAll(/<li class="(yes|caution)">/g)].map((m) => m[1]);
  expect(marks).toEqual(["yes", "caution", "caution", "caution", "caution"]);
  expect(sign).toContain(`<details class="deployrow"><summary>Deployment</summary><p class="permtext">${DEPLOYMENT_LEAD}</p>`);
  // Below 900 px a row opens the same text as a sheet (CSS hides the section there).
  expect(html).toContain('<button type="button" class="signrowbtn" id="whatyousign">What you sign</button>');
});

test("8b: the texts at the button stay as in screen 2", () => {
  const acct = ruleScreenHtml(input({ kind: "account" }));
  const bar = acct.slice(acct.indexOf('<div class="signrow signbar">'));
  expect(bar).toContain('<small class="reason" id="reason">Your wallet is asked only when you confirm.</small>');
  expect(bar.indexOf('<p class="note armcost">Besides the transaction fee, arming pays rent')).toBeGreaterThan(bar.indexOf('id="arm"'));
  const demo = ruleScreenHtml(input());
  expect(demo.slice(demo.indexOf('<div class="signrow signbar">'))).toContain('<small class="reason" id="reason">A local example: nothing is signed or sent.</small>');
});
