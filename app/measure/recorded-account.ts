// Measurement only. The owner's demo account from the recorded Phoenix API
// response (fixtures/demo-trader-state.json: GET /v1/trader/state of wallet
// Cy2k…YETU, body only, with the time and the slot of the recording).
//
// Recorded: positions, marks (position value over size) and maintenance per
// position, and the account's effective collateral and maintenance margin as
// the API reports them. The app itself takes collateral and margin from a
// Hawkeye simulation at load; that simulation is not recorded.
// Set, not recorded: lot decimals (SOL 2, ETH 3; the markets list is not part
// of the response).

import raw from "./fixtures/demo-trader-state.json?raw";
import type { StressAccount } from "../../packages/core/src/stress";
import { legsFromTraderState, type Leg, type MarketInfo } from "../src/account";

interface Amount {
  value: number;
  decimals: number;
}
interface Recording {
  recordedAtUtc: string;
  slot: number;
  body: { snapshot: { subaccounts: { subaccountIndex: number; margin: { effectiveCollateral: Amount; maintenanceMargin: Amount } }[] } };
}

const rec = JSON.parse(raw) as Recording;
const MARKETS: MarketInfo[] = [
  { symbol: "SOL", assetId: 0, tickSize: 100, baseLotsDecimals: 2 },
  { symbol: "ETH", assetId: 2, tickSize: 100, baseLotsDecimals: 3 },
];
const amount = (a: Amount) => a.value / 10 ** a.decimals;
const cross = rec.body.snapshot.subaccounts.find((s) => s.subaccountIndex === 0)!;

export const recordedLegs: Leg[] = legsFromTraderState(rec.body, MARKETS).legs;
export const recordedAccount: StressAccount = {
  ec: amount(cross.margin.effectiveCollateral),
  mm: amount(cross.margin.maintenanceMargin),
  positions: recordedLegs.map((l) => ({ symbol: l.symbol, units: l.units, mark: l.mark, maintenanceRate: l.maintenanceRate })),
};
const sizes = recordedLegs.map((l) => `${Math.abs(l.units)} ${l.symbol} ${l.side}`).join(" and ");
export const RECORDED_TITLE = "Recorded fixture, not a live account";
export const recordedNote = (extraSet: string) =>
  `Recorded from the Phoenix API (/v1/trader/state of the owner's demo account) at ${rec.recordedAtUtc.replace("T", " ").replace("Z", " UTC")}, slot ${rec.slot}: ${sizes}, effective collateral ${recordedAccount.ec.toFixed(2)} USD and maintenance margin ${recordedAccount.mm.toFixed(2)} USD as the API reports them. Set, not recorded: lot decimals${extraSet}. Not a Hawkeye simulation.`;
