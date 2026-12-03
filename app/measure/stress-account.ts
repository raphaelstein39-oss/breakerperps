// Measurement only (measure/vite.config.ts). The stress test's result area
// (stressHero, the same function main.ts uses) for a real account, without
// network: review H10.
//
// "owner": the owner's demo account as documented in REVIEW-app-keeper.md
// ("Erstes echtes Konto im Stresstest", 3 December): 2.26 SOL long at 67.02
// and 0.096 ETH long at 1,600.20, 2% maintenance each, 53.32 USD effective
// collateral; the app showed 8.74x from Hawkeye. These are the documented
// values, not a recording of the Phoenix API or of Hawkeye; there is no
// recorded real-account fixture in the repo (test/fixtures/trader-state.json
// is synthetic, commit 51f1a91).
// "long": six-character values (12.34x), "wide": seven (150.25x), set to test the width.

import "../src/styles.css";
import markSvg from "../src/assets/breaker-mark.svg?raw";
import { evaluate, type StressAccount } from "../../packages/core/src/stress";
import { accountScenarios, openingScenario } from "../../packages/core/src/scenarios";
import { fitReadings, stressHero } from "../src/stress-view";

const ratio = (n: number) => (!Number.isFinite(n) || n > 999 ? ">999×" : n.toFixed(2) + "×");

const OWNER: StressAccount = {
  ec: 53.32,
  mm: 0.02 * (2.26 * 67.02 + 0.096 * 1600.2),
  positions: [
    { symbol: "SOL", units: 2.26, mark: 67.02, maintenanceRate: 0.02 },
    { symbol: "ETH", units: 0.096, mark: 1600.2, maintenanceRate: 0.02 },
  ],
};
const LONG: StressAccount = { ...OWNER, ec: OWNER.mm * 12.34 };
const WIDE: StressAccount = { ...OWNER, ec: OWNER.mm * 150.25 };

function render(): void {
  const state = location.hash.slice(1) || "owner";
  const account = state === "long" ? LONG : state === "wide" ? WIDE : OWNER;
  const sc = openingScenario(account, accountScenarios(account.positions));
  const start = evaluate(account, sc, 0).buffer;
  const source =
    state === "owner"
      ? "Values of the owner's demo account as documented in REVIEW-app-keeper.md (3 December): 2.26 SOL and 0.096 ETH long, effective collateral 53.32 USD. Not a recording of the Phoenix API or Hawkeye."
      : state === "wide"
        ? "Seven-character buffer values, set to test the width."
        : "Six-character buffer values, set to test the width.";
  document.getElementById("main")!.innerHTML =
    `<div class="heading"><div><div class="trail">Phoenix <span>/</span> <button class="accountlink" id="accountlink">Fixture account</button></div><h1>Account stress test</h1></div><button class="lightbtn">Open your account</button></div>` +
    `<div class="snapshot warn"><div><strong>Fixture, not a live account</strong><small class="note">${source}</small></div></div>` +
    stressHero(ratio(start), false);
  document.getElementById("b1")!.textContent = ratio(evaluate(account, sc, 0).buffer);
  fitReadings(document.querySelector(".readings"));
  document.body.dataset.ready = state;
}

document.getElementById("brandmark")!.innerHTML = markSvg;
window.addEventListener("hashchange", render);
render();
