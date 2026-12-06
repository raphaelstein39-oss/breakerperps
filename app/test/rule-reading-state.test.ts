import { expect, test } from "bun:test";
import type { RuleAccount } from "../../packages/core/src/accounts";
import { readActivity, ruleView } from "../src/activity";
import type { BoundEvent, RuleOnChain } from "../src/chain";
import { liveActivityHtml, ruleBeingRead, ruleNotKnown, type LiveInput } from "../src/live-activity";

// H138 (Auftrag H32; SPEC 8.1, last paragraph, draft 46): when the rule is "being read", taken from the states main.ts
// holds. The activity read (readActivity) reads the rule and the rule's transactions and applies them together; until
// it has, the rule main.ts holds is the one of the read before, or none:
//   - after loading and after "Refresh" main.ts starts over with an empty state ({});
//   - after arming, disarming or revoking it clears the events and keeps the rule of the read before;
//   - while the read runs, loadingActivity is set.
// The delayed read below is the real readActivity with a rule read that has not answered yet; nothing stands in for
// Phoenix or Hawkeye (permissionFor fails the test if it is called).

interface ChainLike {
  rule?: RuleOnChain | "error";
  events?: BoundEvent[] | "error";
  loadingActivity?: boolean;
  ruleStale?: boolean;
}

const armed = { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 2, side: "long", status: "armed", thresholdBps: 30_000, maxSlippageBps: 150, maxBaseLots: 5n, minBaseLots: 4n, expiresAt: 1_900_000_000n } as RuleAccount;
const onChain = (rule: RuleAccount | null): RuleOnChain => ({ ruleAddress: "R", traderAccount: "T", rule }) as RuleOnChain;
/** A state as main.ts holds it (typed as such, so that its rule is part of the input). */
const being = (c: ChainLike) => ruleBeingRead(c);

test("being read: after loading or Refresh (an empty state), after arming, disarming or revoking (events cleared, the rule of the read before), and while a read runs", () => {
  expect(being({})).toBe(true);
  expect(being({ rule: onChain(null), events: undefined })).toBe(true);
  expect(being({ rule: onChain(armed), events: undefined })).toBe(true);
  expect(being({ rule: onChain(armed), events: [], loadingActivity: true })).toBe(true);
});

test("not being read once a read has ended: with its rule, or with its failure (the log says so)", () => {
  expect(being({ rule: onChain(null), events: [] })).toBe(false);
  expect(being({ rule: onChain(armed), events: [] })).toBe(false);
  expect(being({ rule: onChain(null), events: "error" })).toBe(false);
});

const page = (c: ChainLike) => {
  const r = c.rule && c.rule !== "error" ? c.rule.rule : null;
  const input: LiveInput = {
    canArm: true, heading: "", snapshotBar: "", footer: "",
    rule: r, state: ruleView(r, 1_800_000_000n), ruleReading: ruleBeingRead(c),
    events: Array.isArray(c.events) ? c.events : [], eventsStatus: c.events === "error" ? "error" : c.loadingActivity ? "loading" : "ok",
    permission: "none", leftover: null, markets: [{ symbol: "ETH", assetId: 2, tickSize: 1, baseLotsDecimals: 3 }], risks: null,
    bufferNow: 2.27, bufferNote: "Hawkeye, at load", owner: "owner", busy: "", revokeNotice: "",
  };
  return liveActivityHtml(input).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
};

test('a delayed rule read: "Reading the rule…" until it answers, then "No rule armed"', async () => {
  // Right after arming: the events are cleared, the rule is the one of the read before arming (none).
  const c: ChainLike = { rule: onChain(null), events: undefined };
  let answer!: (r: RuleOnChain) => void;
  const ruleRead = new Promise<RuleOnChain>((res) => (answer = res));
  c.loadingActivity = true;
  const done = readActivity(
    {
      ruleOnChain: () => ruleRead,
      activity: async () => [],
      bind: async () => [],
      permissionFor: () => {
        throw new Error("no rule and no earlier arming: no permission is read");
      },
      now: () => 1_800_000_000n,
    },
    "W",
    () => true,
    (res) => {
      if (res.kind === "error") return void (c.events = "error");
      c.rule = res.rule;
      c.events = res.events;
    },
  );
  await Promise.resolve();
  expect(page(c)).toContain("Reading the rule…");
  expect(page(c)).not.toContain("No rule armed");
  answer(onChain(null));
  await done;
  c.loadingActivity = false;
  expect(page(c)).toContain("No rule armed");
  expect(page(c)).not.toContain("Reading the rule…");
});

test("not known: no rule read yet, a rule read that failed, or the rule of the read before a transaction", () => {
  const known = (c: ChainLike) => ruleNotKnown(c);
  expect(known({})).toBe(true);
  expect(known({ rule: "error", events: "error" })).toBe(true);
  expect(known({ rule: onChain(null), events: "error", ruleStale: true })).toBe(true);
  expect(known({ rule: onChain(null), events: [] })).toBe(false);
  expect(known({ rule: onChain(null), events: "error" })).toBe(false);
});
