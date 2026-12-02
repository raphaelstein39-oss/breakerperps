// The reference scenario of SPEC.md section 10, used by the demo link and its
// walkthrough. A fixed sample, not an account on chain: every number derived
// from it is simulated.

import type { Scenario, StressAccount } from "./stress";

const NVDA = { symbol: "NVDA", units: 350, mark: 150.84, maintenanceRate: 1 / (2 * 20) };
const SOL = { symbol: "SOL", units: 400, mark: 72.07, maintenanceRate: 1 / (2 * 25) };

export const DEMO_ACCOUNT: StressAccount = {
  ec: 5900,
  mm: [NVDA, SOL].reduce((sum, p) => sum + p.maintenanceRate * p.units * p.mark, 0),
  positions: [SOL, NVDA],
};

/** Both positions have stops 8% below the starting marks. */
export const DEMO_STOP_FALL = 8;

/** The risk-off day moves NVDA 5% while SOL moves 7%. */
export const DEMO_SCENARIOS: Scenario[] = [
  { id: "paired", label: "Both markets fall", primary: "SOL", factors: { SOL: 1, NVDA: 5 / 7 } },
  { id: "SOL", label: "SOL only", primary: "SOL", factors: { SOL: 1 } },
  { id: "NVDA", label: "NVDA only", primary: "NVDA", factors: { NVDA: 1 } },
];

/** The demo rule: the SOL leg under the v1 allowlist (SPEC.md section 10). */
export const DEMO_RULE = { symbol: "SOL", threshold: 2.2, maxUnits: 400, minUnits: 320, limitBps: 150, days: 7 };

/** The walkthrough's four fixed slider positions (SOL move, percent). */
export const WALKTHROUGH = [
  { s: 2, rule: false },
  { s: 4.2, rule: false },
  { s: 6.2, rule: false },
  { s: 6.2, rule: true },
] as const;
