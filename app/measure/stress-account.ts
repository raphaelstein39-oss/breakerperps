// Measurement only (measure/vite.config.ts). The stress test page
// (stressPageHtml and refreshStressPage, the same functions main.ts uses) for
// a real account, without network: review H10, REPORT-H5 H20.
//
// "owner": the owner's demo account from the recorded Phoenix API response
// (recorded-account.ts, REPORT-H4 item 5), opening scenario, slider at 0.
// "owner-rule": the same with "Show the effect of the proposed rule" on.
// "long": six-character values (12.34x), "wide": seven (150.25x), set to test the width.

import "../src/styles.css";
import markSvg from "../src/assets/breaker-mark.svg?raw";
import type { StressAccount } from "../../packages/core/src/stress";
import { accountScenarios, openingScenario, sliderMax } from "../../packages/core/src/scenarios";
import { accountDraft } from "../src/rule-screen";
import { refreshStressPage, stressPageHtml, type StressPageInput } from "../src/stress-page";
import { esc } from "../src/html";
import { recordedAccount, recordedLegs, recordedNote, RECORDED_TITLE } from "./recorded-account";

const OWNER: StressAccount = recordedAccount;
const LONG: StressAccount = { ...OWNER, ec: OWNER.mm * 12.34 };
const WIDE: StressAccount = { ...OWNER, ec: OWNER.mm * 150.25 };

function render(): void {
  const state = location.hash.slice(1) || "owner";
  const account = state === "long" ? LONG : state === "wide" ? WIDE : OWNER;
  const scenarios = accountScenarios(account.positions);
  const sc = openingScenario(account, scenarios);
  const draft = accountDraft(recordedLegs);
  const leg = recordedLegs.find((l) => l.symbol === draft.symbol)!;
  const source =
    state === "owner" || state === "owner-rule"
      ? recordedNote("")
      : state === "wide"
        ? "Seven-character buffer values, set to test the width."
        : "Six-character buffer values, set to test the width.";
  const input: StressPageInput = {
    kind: "account",
    trail: `Phoenix <span>/</span> <button class="accountlink" id="accountlink">Fixture account</button>`,
    action: `<button class="lightbtn" id="openyouraccount">Open your account</button>`,
    snapshot: `<div class="snapshot warn"><div><strong>${state.startsWith("owner") ? RECORDED_TITLE : "Fixture, not a live account"}</strong><small class="note">${esc(source)}</small></div></div>`,
    footer: "",
    account,
    legs: recordedLegs,
    scenarios,
    scenario: sc,
    max: sliderMax(account, sc),
    shock: 0,
    ruleOn: state === "owner-rule",
    rule: { symbol: leg.symbol, maxUnits: Number(draft.max), threshold: Number(draft.threshold) },
    phase: "proposed",
    threshold: Number(draft.threshold),
    opts: {},
    nowSource: "Recorded API values, not a Hawkeye simulation.",
  };
  document.getElementById("main")!.innerHTML = stressPageHtml(input);
  refreshStressPage(input, (id) => document.getElementById(id));
  document.body.dataset.ready = state;
}

document.getElementById("brandmark")!.innerHTML = markSvg;
window.addEventListener("hashchange", render);
render();
