// Measurement only (measure/vite.config.ts). The rule screen (ruleScreenHtml,
// the same function main.ts uses) for a real account, without network:
// review H11 to H14.
//
// Values of the owner's demo account as documented in REVIEW-app-keeper.md
// ("Erstes echtes Konto im Stresstest", 3 December): 2.26 SOL long at 67.02
// and 0.096 ETH long at 1,600.20, 2% maintenance each, 53.32 USD effective
// collateral. Set, not recorded: lot decimals (SOL 2, ETH 3), the trader
// account check as passed (the review says it passed), no deployment record
// (as in the repo today). Market risks from docs/MAINNET-FACTS.md (SOL and
// ETH: 25x, maintenance factor 5000). The arming gate is the real one
// (reviewBlocker); the page makes no request.

import "../src/styles.css";
import markSvg from "../src/assets/breaker-mark.svg?raw";
import { accountScenarios, openingScenario } from "../../packages/core/src/scenarios";
import type { StressAccount } from "../../packages/core/src/stress";
import type { Leg } from "../src/account";
import type { MarketRisk } from "../src/chain";
import { accountDraft, deploymentRowsHtml, limitWhenRisksRead, ruleScreenHtml } from "../src/rule-screen";
import { gateInputFor, parseWithField, reviewBlocker } from "../src/rule-view";
import { esc } from "../src/html";

const leg = (symbol: string, assetId: number, lots: bigint, decimals: number, mark: number): Leg => {
  const units = Number(lots) / 10 ** decimals;
  return { symbol, assetId, side: "long", lots, units, baseLotsDecimals: decimals, mark, maintenanceRate: 0.02, notional: units * mark, stops: [], reducible: true };
};
const legs: Leg[] = [leg("SOL", 0, 226n, 2, 67.02), leg("ETH", 2, 96n, 3, 1600.2)];
const account: StressAccount = {
  ec: 53.32,
  mm: legs.reduce((s, l) => s + l.maintenanceRate * l.notional, 0),
  positions: legs.map((l) => ({ symbol: l.symbol, units: l.units, mark: l.mark, maintenanceRate: l.maintenanceRate })),
};
const risks = new Map<string, MarketRisk>([
  ["SOL", { assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 }],
  ["ETH", { assetId: 2, maxLeverage: 25n, maintenanceFactorBps: 5000 }],
]);
const opening = openingScenario(account, accountScenarios(account.positions));
// As main.ts: the first values, then the price limit default once the risks are read.
const draft = limitWhenRisksRead(accountDraft(legs), risks, false);
const selected = legs.find((l) => l.symbol === draft.symbol);
const risk = selected ? (risks.get(selected.symbol) ?? null) : null;
const form = parseWithField(draft, selected, risk);
const blocker = form.error
  ? ""
  : reviewBlocker(
      gateInputFor({
        kind: "account",
        stale: false,
        parsed: form.ok,
        record: null,
        deployment: undefined,
        rule: null,
        now: BigInt(Math.floor(Date.now() / 1000)),
        walletAddress: null,
        authority: "Fixture",
        traderCheck: { ok: true, displayed: null, armed: "", reason: "" },
      }),
    );

const heading = (name: string, action = "", lede = "") =>
  `<div class="heading"><div><div class="trail">Phoenix <span>/</span> <button class="accountlink" id="accountlink">Fixture account</button></div><h1>${name}</h1>${lede ? `<p class="lede">${esc(lede)}</p>` : ""}</div>${action}</div>`;
const snapshot = `<div class="snapshot warn"><div><strong>Fixture, not a live account</strong><small class="note">Values of the owner's demo account as documented in REVIEW-app-keeper.md (3 December): 2.26 SOL and 0.096 ETH long, effective collateral 53.32 USD. Set, not recorded: lot decimals, the trader account check, no deployment. Not a recording of the Phoenix API or Hawkeye.</small></div></div>`;

document.getElementById("brandmark")!.innerHTML = markSvg;
document.getElementById("main")!.innerHTML = ruleScreenHtml({
  kind: "account",
  heading,
  snapshot,
  footer: "",
  legs,
  draft,
  form,
  blocker,
  busy: "",
  risk,
  risksLoading: false,
  account,
  scenario: opening,
  opening,
  opts: {},
  accountName: "Fixture account",
  deployment: deploymentRowsHtml("account", null, undefined),
});
document.body.dataset.ready = "owner";
