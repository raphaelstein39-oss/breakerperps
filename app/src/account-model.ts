// The stress model of a loaded account: positions from the Phoenix API legs,
// collateral and maintenance from Hawkeye, the scenarios and where the
// stress test opens.

import { accountScenarios, openingScenario, sliderMax } from "../../packages/core/src/scenarios";
import type { Scenario, StressAccount } from "../../packages/core/src/stress";
import type { Leg } from "./account";

export interface AccountModel {
  account: StressAccount;
  scenarios: Scenario[];
  opening: Scenario;
  sliderMax: number;
}

export function accountModel(legs: Leg[], margin: { ec: number; mm: number }): AccountModel {
  const account: StressAccount = {
    ec: margin.ec,
    mm: margin.mm,
    positions: legs.map((l) => ({ symbol: l.symbol, units: l.units, mark: l.mark, maintenanceRate: l.maintenanceRate })),
  };
  const scenarios = accountScenarios(account.positions);
  const opening = openingScenario(account, scenarios);
  return { account, scenarios, opening, sliderMax: sliderMax(account, opening) };
}
