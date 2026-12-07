import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import { DEMO_ACCOUNT, DEMO_RULE, DEMO_RULE_OPTIONS, DEMO_SCENARIOS } from "../../packages/core/src/demo";
import type { DeploymentRecord } from "../../packages/core/src/deployment";
import { ruleWayFor } from "../src/chain-state";
import { usedUpHtml } from "../src/activity-page";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";
import { stressPageHtml, type StressPageInput } from "../src/stress-page";
import { demoLegs, scenarioSlider } from "../src/stress-view";

// H152 (SPEC 8c "Deployment not read", Auftrag H36): until the deployment has been read for a loaded account, the page
// shows no way to the rule page in the header, among the phone's buttons and in the block "No rule armed". "Preview
// a rule" stands only on the sample or after a read that found the program not deployed; after a read that failed,
// no way until "Refresh". The navigation's entry stays (it is the frame's, not drawn here).

const RECORD = { programId: "FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro" } as unknown as DeploymentRecord;

test("the way to the rule page: none while the deployment is unread or its read failed; preview on the sample", () => {
  expect(ruleWayFor("account", RECORD, undefined)).toBe("none");
  expect(ruleWayFor("account", RECORD, "error")).toBe("none");
  expect(ruleWayFor("demo", RECORD, undefined)).toBe("preview");
  expect(ruleWayFor("demo", null, undefined)).toBe("preview");
});

const paired = DEMO_SCENARIOS[0]!;
const stress = (over: Partial<StressPageInput>): StressPageInput => ({
  kind: "account", trail: "Phoenix", action: '<button class="lightbtn" id="openyouraccount">Load your account</button>', snapshot: "", footer: "",
  account: DEMO_ACCOUNT, legs: demoLegs(), scenarios: DEMO_SCENARIOS, scenario: paired,
  max: scenarioSlider(DEMO_ACCOUNT, paired, false), shock: 0, ruleOn: false,
  rule: { symbol: "SOL", maxUnits: DEMO_RULE.maxUnits, threshold: DEMO_RULE.threshold },
  phase: "proposed", threshold: DEMO_RULE.threshold, opts: DEMO_RULE_OPTIONS, nowSource: "From a Hawkeye simulation at load.", ...over,
});
const ruleButtons = (html: string) => (html.match(/data-nav="rule"/g) ?? []).length;

test("account page of a loaded account: no way to the rule page in the head or among the phone's buttons while unread", () => {
  const html = stressPageHtml(stress({ canArm: false, ruleWay: "none" }));
  expect(ruleButtons(html)).toBe(0);
  expect(html).not.toContain("Preview a rule");
  // "Load your account" stays among the phone's buttons.
  expect(html).toContain("Load your account");
});

test("account page once read: \"Protect with a rule\" when deployed, \"Preview a rule\" when the read found it not deployed", () => {
  expect(stressPageHtml(stress({ canArm: true, ruleWay: "arm" }))).toContain("Protect with a rule");
  const notDeployed = stressPageHtml(stress({ canArm: false, ruleWay: "preview" }));
  expect(notDeployed).toContain("Preview a rule");
  expect(ruleButtons(notDeployed)).toBe(2);
});

const live = (over: Partial<LiveInput>): LiveInput => ({
  canArm: false, heading: "", snapshotBar: "", footer: "", rule: null, state: "none", ruleReading: false, events: [], eventsStatus: "ok",
  permission: "none", leftover: null, markets: [{ symbol: "ETH", assetId: 2, tickSize: 1, baseLotsDecimals: 3 }], risks: null,
  bufferNow: 2.27, bufferNote: "Hawkeye, at load", owner: "none", busy: "", revokeNotice: "", ...over,
});
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("activity page, \"No rule armed\": no button to the rule page while the deployment is unread", () => {
  const html = liveActivityHtml(live({ ruleWay: "none" }));
  expect(text(html)).toContain("No rule armed");
  expect(ruleButtons(html)).toBe(0);
  expect(text(html)).not.toContain("Preview a rule");
});

test("activity page, \"No rule armed\" once read: the way as before", () => {
  expect(text(liveActivityHtml(live({ canArm: true, ruleWay: "arm" })))).toContain("Protect with a rule");
  expect(text(liveActivityHtml(live({ canArm: false, ruleWay: "preview" })))).toContain("Preview a rule");
});

const expired = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1n } as RuleAccount;

test("my reading beyond the three places: the expired rule's button and the used-up button follow the same rule", () => {
  const html = liveActivityHtml(live({ rule: expired, state: "expired", ruleWay: "none" }));
  expect(text(html)).toContain("Rule expired");
  expect(ruleButtons(html)).toBe(0);
  // The used-up sentence keeps its text and loses its button while the deployment is unread.
  expect(usedUpHtml(true, "none")).toContain("The rule is used up.");
  expect(ruleButtons(usedUpHtml(true, "none"))).toBe(0);
  expect(ruleButtons(usedUpHtml(true, "arm"))).toBe(1);
});
