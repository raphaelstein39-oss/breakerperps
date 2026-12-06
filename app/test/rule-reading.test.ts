import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import type { MarketInfo } from "../src/account";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";

// H138 (Auftrag H32; SPEC 8.1, last paragraph, draft 46): while the rule account is being read (after loading,
// after "Refresh", after arming, disarming or revoking) the activity page says "Reading the rule…" in place of the
// rule's state and shows no button to the rule page; "No rule armed" stands only after a read that found no rule.
// The owner's recording of 6 December: right after arming and again after "Refresh" the page said "No rule armed.
// There is no Breaker rule for this account on chain." for up to a second while the row "Rule" said "Reading…".
// While reading, main.ts may still hold the rule of the read before (after arming: none; after disarming: the armed
// rule), so every earlier state is tried here.

const MARKETS: MarketInfo[] = [{ symbol: "ETH", assetId: 2, tickSize: 1, baseLotsDecimals: 3 }];
const rule = (over: Partial<RuleAccount> = {}): RuleAccount =>
  ({
    traderAccount: "T",
    authority: "W",
    rentRecipient: "W",
    nonce: 7n,
    assetId: 2,
    side: "long",
    status: "armed",
    thresholdBps: 30_000,
    maxSlippageBps: 150,
    maxBaseLots: 5n,
    minBaseLots: 4n,
    expiresAt: 1_900_000_000n,
    ...over,
  }) as RuleAccount;
const input = (over: Partial<LiveInput> = {}): LiveInput => ({
  canArm: true,
  heading: "",
  snapshotBar: "",
  footer: "",
  rule: null,
  state: "none",
  ruleReading: false,
  events: [],
  eventsStatus: "ok",
  permission: "none",
  leftover: null,
  markets: MARKETS,
  risks: null,
  bufferNow: 2.27,
  bufferNote: "Hawkeye, at load",
  owner: "owner",
  busy: "",
  revokeNotice: "",
  ...over,
});
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const EARLIER: [string, Partial<LiveInput>][] = [
  ["no rule (none read yet after loading or Refresh, or the read before arming found none)", { rule: null, state: "none" }],
  ["an armed rule from before disarming", { rule: rule(), state: "armed" }],
  ["an expired rule from before", { rule: rule({ expiresAt: 1n }), state: "expired" }],
  ["an executed rule from before arming again", { rule: rule({ status: "tripped" }), state: "tripped" }],
];

for (const [name, over] of EARLIER)
  test(`while the rule is read, with ${name}: "Reading the rule…", no rule state and no button to the rule page`, () => {
    const html = liveActivityHtml(input({ ...over, ruleReading: true, eventsStatus: "loading" }));
    const t = text(html);
    expect(t).toContain("Reading the rule…");
    for (const state of ["No rule armed", "There is no Breaker rule", "Rule armed", "Rule expired", "Executed once", "The rule is used up"]) expect(t).not.toContain(state);
    expect(html).not.toContain('data-nav="rule"');
  });

test('after a read that found no rule: "No rule armed" with its way to the rule page, and no "Reading the rule…"', () => {
  const html = liveActivityHtml(input({ ruleReading: false }));
  expect(text(html)).toContain("No rule armed");
  expect(text(html)).toContain("There is no Breaker rule for this account on chain.");
  expect(html).toContain('data-nav="rule"');
  expect(text(html)).not.toContain("Reading the rule…");
});

test("after a read that found an armed rule: the rule, and no \"Reading the rule…\"", () => {
  const t = text(liveActivityHtml(input({ rule: rule(), state: "armed", permission: "granted" })));
  expect(t).toContain("Rule armed");
  expect(t).not.toContain("Reading the rule…");
});

// H138, a read that failed (Auftrag H32, advisor's review): the rule is not known (the read after arming, disarming
// or revoking failed, or the rule account could not be read), so "No rule armed" may not stand, nor its button; the
// log says the read failed. No new wording: the panel is left out.
for (const [name, over] of EARLIER)
  test(`a failed read, with ${name} from before: no rule state and no button to the rule page`, () => {
    const html = liveActivityHtml(input({ ...over, ruleUnknown: true, eventsStatus: "error" }));
    const t = text(html);
    for (const state of ["No rule armed", "There is no Breaker rule", "Rule armed", "Rule expired", "Reading the rule…"]) expect(t).not.toContain(state);
    expect(html).not.toContain('data-nav="rule"');
  });
