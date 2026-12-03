import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { getPhoenixSplineCollectionAddress } from "@ellipsis-labs/rise";
import vectors from "../../core/test/vectors.json";
import { decodeRule } from "../../core/src/accounts";
import { BREAKER_PROGRAM_ID } from "../../core/src/program-id";
import { findArmedRules } from "../src/discover";
import { Resolver } from "../src/resolve";
import { fakeChain } from "./fake-chain";

const fromHex = (h: string) => new Uint8Array(Buffer.from(h, "hex"));
const armed = vectors.cases.find((c) => c.ruleStatus === 1)!;
const tripped = vectors.cases.find((c) => c.ruleStatus === 2)!;

test("armed rules are found by reading rule accounts of the Breaker program, filtered by size, discriminator and status", async () => {
  const chain = fakeChain({
    programAccounts: [
      { pubkey: armed.rule, data: fromHex(armed.ruleAccountData) },
      { pubkey: tripped.rule, data: fromHex(tripped.ruleAccountData) },
      { pubkey: "Junk111111111111111111111111111111111111111", data: new Uint8Array(152) },
    ],
  });
  const rules = await findArmedRules(chain.rpc);
  expect(rules.map((r) => r.address)).toEqual([armed.rule]);
  expect(rules[0]!.rule.nonce).toBe(BigInt(armed.params.nonce));
  const [programId, config] = chain.requests.find((r) => r.method === "getProgramAccounts")!.params as [string, { filters: unknown[] }];
  expect(programId).toBe(BREAKER_PROGRAM_ID);
  // RULE_LEN 152, the rule discriminator at 0, status byte 117 = 1 (armed).
  expect(config.filters).toEqual([
    { dataSize: 152 },
    { memcmp: { offset: 0, bytes: "HYhU3ZrE2Gr", encoding: "base58" } },
    { memcmp: { offset: 117, bytes: "2", encoding: "base58" } },
  ]);
});

test("the spline address from the Phoenix SDK equals the one the program tests use", async () => {
  for (const c of vectors.cases) expect(await getPhoenixSplineCollectionAddress(c.trip.orderbook as never)).toBe(c.trip.spline as never);
});

test("trip accounts are resolved from mainnet's global configuration and perp asset map; arenas from the headers", async () => {
  const gc = new Uint8Array(readFileSync(new URL("./fixtures/global-configuration.mainnet.bin", import.meta.url)));
  const pam = new Uint8Array(gunzipSync(readFileSync(new URL("../../../app/test/fixtures/perp-asset-map.mainnet.bin.gz", import.meta.url))));
  const header = (n: number) => {
    const d = new Uint8Array(56);
    new DataView(d.buffer).setUint16(52, n, true);
    return d;
  };
  const chain = fakeChain({ accounts: { "2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ": gc, "2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC": pam }, header });
  const resolver = new Resolver(chain.rpc);
  const rule = decodeRule(fromHex(armed.ruleAccountData)); // asset id 1: BTC on mainnet
  const a = await resolver.resolve(armed.rule, rule);
  expect(a.rule).toBe(armed.rule);
  expect(a.delegate).toBe(armed.delegate);
  expect(a.permission).toBe(armed.permission);
  expect(a.traderAccount).toBe(armed.traderAccount);
  expect(a.perpAssetMap).toBe("2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC");
  expect(a.orderbook).toBe("AXFz1MuzMUBHi5UKJuK3FDCQ73o3rSzubGU2mPr4LLU7"); // BTC, asset id 1
  expect(a.spline).toBe(await getPhoenixSplineCollectionAddress(a.orderbook as never));
  expect(a.gti).toEqual(["HCrPXLByGqRh2szQi3gj7oRdRVBNi1gccAyn4CQCT3HK"]);
  expect(a.atb).toEqual(["2U32rSzzrQS3eVmGHsnbw5kcqKF3wQXpHGd3hMq5YJok"]);
  // Arena headers are read with a 56-byte data slice, not whole.
  const slices = chain.requests.filter((r) => r.method === "getAccountInfo" && JSON.stringify(r.params).includes("dataSlice"));
  expect(slices.length).toBe(2);
  // The perp asset map (1.6 MB) is read once and cached; the global configuration every time.
  await resolver.resolve(armed.rule, rule);
  const reads = (addr: string) => chain.requests.filter((r) => r.method === "getAccountInfo" && (r.params as string[])[0] === addr).length;
  expect(reads("2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC")).toBe(1);
  expect(reads("2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ")).toBe(2);
  // An asset id the perp asset map does not have is an error, not a guess.
  await expect(resolver.resolve(armed.rule, { ...rule, assetId: 99 })).rejects.toThrow("asset id 99");
});
