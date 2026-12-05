import { expect, test } from "bun:test";
import { outsideVerdict } from "../scripts/outside.mjs";

// H113 (Auftrag H21, Nachtrag 27): in the browser checks only the one known request, Phoenix's exchange snapshot,
// is listed instead of counted; any other request leaving the machine makes the check fail. Exact URL, no
// substring or prefix.
test("H113: only the exact snapshot URL is listed", () => {
  expect(outsideVerdict("https://perp-api.phoenix.trade/v1/exchange/snapshot")).toBe("listed");
});

test("H113: anything else leaving the machine fails the check", () => {
  for (const u of [
    "https://perp-api.phoenix.trade/v1/exchange/snapshot?x=1",
    "https://perp-api.phoenix.trade/v1/exchange/snapshot/extra",
    "https://perp-api.phoenix.trade/v1/exchange",
    "http://perp-api.phoenix.trade/v1/exchange/snapshot",
    "https://evil.example/https://perp-api.phoenix.trade/v1/exchange/snapshot",
    "https://api.mainnet-beta.solana.com/",
    "https://fonts.googleapis.com/css",
  ])
    expect(outsideVerdict(u)).toBe("fail");
});
