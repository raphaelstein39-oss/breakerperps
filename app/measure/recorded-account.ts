// Measurement only. The owner's demo account from the recorded Phoenix API
// response (fixtures/demo-trader-state.json: GET /v1/trader/state of wallet
// Cy2k…YETU, body only, with the time and the slot of the recording).
//
// Recorded: positions, marks (position value over size) and maintenance per
// position, and the account's effective collateral and maintenance margin as
// the API reports them. The app itself takes collateral and margin from a
// Hawkeye simulation at load; that simulation is not recorded.
// Lot decimals: from the recorded market responses (recorded-markets.ts,
// REPORT-H5 H23), no longer set.

import raw from "./fixtures/demo-trader-state.json?raw";
import rawSol from "./fixtures/demo-market-SOL.json?raw";
import rawEth from "./fixtures/demo-market-ETH.json?raw";
import { marketInfo, marketsNote, type MarketRecording } from "./recorded-markets";
import type { StressAccount } from "../../packages/core/src/stress";
import { legsFromTraderState, type Leg } from "../src/account";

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
const marketRecs = [rawSol, rawEth].map((x) => JSON.parse(x) as MarketRecording);
const MARKETS = marketRecs.map(marketInfo);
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
/** `set`: what the page sets rather than records, "" if nothing. */
export const recordedNote = (set: string) =>
  `Recorded from the Phoenix API (/v1/trader/state of the owner's demo account) at ${rec.recordedAtUtc.replace("T", " ").replace("Z", " UTC")}, slot ${rec.slot}: ${sizes}, effective collateral ${recordedAccount.ec.toFixed(2)} USD and maintenance margin ${recordedAccount.mm.toFixed(2)} USD as the API reports them. ${marketsNote(marketRecs)}${set ? ` Set, not recorded: ${set}.` : ""} Not a Hawkeye simulation.`;
