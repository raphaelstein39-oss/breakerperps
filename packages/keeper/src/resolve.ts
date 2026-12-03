// The accounts `trip` needs for one rule, read from chain:
// - delegate and permission from the rule (packages/core derivations);
// - perp asset map and arena header keys from Phoenix's global configuration;
// - the rule's market from the perp asset map (asset id -> market account);
// - the spline from the market (Phoenix SDK PDA, checked against the
//   program tests' fixture in test/chain.test.ts);
// - arenas from each header's num_arenas (packages/core trip.ts, not the
//   TypeScript SDK, whose arena seeds differ from the program's).
// The perp asset map is 1.6 MB and market accounts do not move, so it is read
// once per process; the global configuration and headers every time.

import { decodeGlobalConfiguration, decodePerpAssetMap, getPhoenixSplineCollectionAddress } from "@ellipsis-labs/rise";
import type { RuleAccount } from "../../core/src/accounts";
import { delegateAddress, permissionAddress } from "../../core/src/instructions";
import { PHOENIX_GLOBAL_CONFIGURATION } from "../../core/src/phoenix";
import { arenaGroup, type TripAccounts } from "../../core/src/trip";
import { getAccount, type Rpc } from "./rpc";

const HEADER_SLICE = { offset: 0, length: 56 };

interface GlobalConfigKeys {
  perpAssetMapKey: string;
  globalTraderIndexHeaderKey: string;
  activeTraderBufferHeaderKey: string;
}

interface PerpAssetEntries {
  metadata: { entries: { value: { staticMarketParams: { assetId: number; marketAccount: string } } }[] };
}

export class Resolver {
  private markets: { perpAssetMap: string; byAsset: Map<number, string> } | null = null;

  constructor(private readonly rpc: Rpc) {}

  private async required(address: string, what: string, slice?: typeof HEADER_SLICE): Promise<Uint8Array> {
    const a = await getAccount(this.rpc, address, slice);
    if (!a) throw new Error(`${what} ${address} not found on chain`);
    return a.data;
  }

  private async marketFor(perpAssetMap: string, assetId: number): Promise<string> {
    if (!this.markets || this.markets.perpAssetMap !== perpAssetMap || !this.markets.byAsset.has(assetId)) {
      const map = decodePerpAssetMap(await this.required(perpAssetMap, "perp asset map")) as unknown as PerpAssetEntries;
      const byAsset = new Map<number, string>();
      for (const e of map.metadata.entries) byAsset.set(Number(e.value.staticMarketParams.assetId), String(e.value.staticMarketParams.marketAccount));
      this.markets = { perpAssetMap, byAsset };
    }
    const market = this.markets.byAsset.get(assetId);
    if (!market) throw new Error(`asset id ${assetId} is not in the perp asset map`);
    return market;
  }

  async resolve(ruleAddress: string, rule: RuleAccount): Promise<TripAccounts> {
    const gc = decodeGlobalConfiguration(await this.required(PHOENIX_GLOBAL_CONFIGURATION, "global configuration")) as unknown as GlobalConfigKeys;
    const perpAssetMap = String(gc.perpAssetMapKey);
    const orderbook = await this.marketFor(perpAssetMap, rule.assetId);
    const gtiHeader = String(gc.globalTraderIndexHeaderKey);
    const atbHeader = String(gc.activeTraderBufferHeaderKey);
    const delegate = await delegateAddress(rule.traderAccount, rule.nonce);
    return {
      rule: ruleAddress,
      delegate,
      permission: await permissionAddress(rule.authority, delegate),
      traderAccount: rule.traderAccount,
      perpAssetMap,
      orderbook,
      spline: await getPhoenixSplineCollectionAddress(orderbook as never),
      gti: await arenaGroup("global_trader_index", gtiHeader, await this.required(gtiHeader, "global trader index header", HEADER_SLICE)),
      atb: await arenaGroup("active_trader_buffer", atbHeader, await this.required(atbHeader, "active trader buffer header", HEADER_SLICE)),
    };
  }
}
