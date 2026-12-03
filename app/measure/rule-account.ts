// Measurement only (measure/vite.config.ts). The rule screen (ruleScreenHtml,
// the same function main.ts uses) for a real account, without network:
// review H11 to H14.
//
// The owner's demo account from the recorded Phoenix API response
// (recorded-account.ts, REPORT-H4 item 5; lot decimals recorded, REPORT-H5 H23). Set, not recorded:
// the trader account check as passed, no deployment record (as in the repo
// today). Market risks from docs/MAINNET-FACTS.md (SOL and ETH: 25x,
// maintenance factor 5000). The arming gate is the real one (reviewBlocker);
// the page makes no request.

import "../src/styles.css";
import markSvg from "../src/assets/breaker-mark.svg?raw";
import { accountScenarios, openingScenario } from "../../packages/core/src/scenarios";
import { recordedAccount, recordedLegs, recordedNote, RECORDED_TITLE } from "./recorded-account";
import type { MarketRisk } from "../src/chain";
import { accountDraft, deploymentRowsHtml, limitWhenRisksRead, ruleScreenHtml } from "../src/rule-screen";
import { gateInputFor, parseWithField, reviewBlocker } from "../src/rule-view";
import { esc } from "../src/html";

const legs = recordedLegs;
const account = recordedAccount;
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
const snapshot = `<div class="snapshot warn"><div><strong>${RECORDED_TITLE}</strong><small class="note">${esc(recordedNote("the trader account check, no deployment"))}</small></div></div>`;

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
