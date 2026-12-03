import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import type { BoundEvent } from "../src/chain";
import { liveActivityHtml, type LiveInput } from "../src/live-activity";
import { refusalText } from "../src/refusals";

// Review H19, SPEC 8.3 (draft 14): for a refused attempt the app shows its own
// sentence for each of the program's error codes; the program's log text only
// for a code the app does not know. The codes are read from the program
// source (read only), so a new code without a sentence fails here.

const source = readFileSync(new URL("../../programs/breaker/src/errors.rs", import.meta.url), "utf8");
const codes = [...source.matchAll(/pub const (\w+): u32 = (\d+);/g)].map((m) => ({ name: m[1]!, code: Number(m[2]) }));
const logTexts = new Map<number, string[]>();
const srcDir = new URL("../../programs/breaker/src/", import.meta.url);
for (const file of readdirSync(srcDir)) {
  const rs = readFileSync(new URL(file, srcDir), "utf8");
  for (const m of rs.matchAll(/fail\(\s*code::(\w+),\s*"([^"]*)"/g)) {
    const c = codes.find((x) => x.name === m[1]);
    if (c) logTexts.set(c.code, [...(logTexts.get(c.code) ?? []), m[2]!]);
  }
}

test("H19: the program source lists the codes this test expects", () => {
  expect(codes.length).toBe(34);
  expect(codes.find((c) => c.name === "ABOVE_THRESHOLD")?.code).toBe(7042);
});

test("H19: every error code of the program has its own sentence, without the word trip and without the log text", () => {
  const seen = new Set<string>();
  for (const { code, name } of codes) {
    const s = refusalText(code, "LOG TEXT");
    expect(s, name).not.toContain("LOG TEXT");
    expect(s, name).not.toMatch(/\btrip\w*/i);
    expect(s, name).toMatch(/^[A-Z].*\.$/);
    for (const log of logTexts.get(code) ?? []) expect(s, name).not.toContain(log);
    expect(seen.has(s), `${name} shares its sentence`).toBe(false);
    seen.add(s);
  }
});

test("H19: a code the app does not know shows the program's log text and the code", () => {
  expect(refusalText(7999, "something new")).toBe("something new (error 7999).");
});

const input = (events: BoundEvent[]): LiveInput => ({
  heading: "",
  snapshotBar: "",
  footer: "",
  rule: { traderAccount: "T", authority: "W", rentRecipient: "W", nonce: 7n, assetId: 0, side: "long", status: "armed", thresholdBps: 22_000, maxSlippageBps: 150, maxBaseLots: 20_000n, minBaseLots: 16_000n, expiresAt: 1_800_604_800n } as never,
  state: "armed",
  ruleReading: false,
  events,
  eventsStatus: "ok",
  permission: "granted",
  leftover: null,
  markets: [{ symbol: "SOL", assetId: 0, tickSize: 1, baseLotsDecimals: 2 }],
  risks: null,
  bufferNow: 2.53,
  bufferNote: "Hawkeye, at load",
  owner: "owner",
  busy: "",
  revokeNotice: "",
});
const refused = (code: number, reason: string): BoundEvent => ({ signature: "F1", blockTime: 1_800_000_000, failed: true, instruction: "trip", log: { kind: "refused", code, reason }, nonce: null, delegate: "D", arming: 7n });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("H19: the activity page shows the app's sentence for a known code, not the log text", () => {
  const t = text(liveActivityHtml(input([refused(7042, "account is not below the threshold")])));
  expect(t).toContain("Execution refused · nothing changed");
  expect(t).toContain(refusalText(7042, ""));
  expect(t).not.toContain("account is not below the threshold");
  const shrank = text(liveActivityHtml(input([refused(7046, "position shrank less than the minimum")])));
  expect(shrank).not.toContain("position shrank less than the minimum");
});
