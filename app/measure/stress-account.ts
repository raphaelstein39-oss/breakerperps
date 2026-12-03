// Measurement only (measure/vite.config.ts). The stress test's result area
// (stressHero, the same function main.ts uses) for a real account, without
// network: review H10.
//
// "owner": the owner's demo account from the recorded Phoenix API response
// (recorded-account.ts, REPORT-H4 item 5).
// "long": six-character values (12.34x), "wide": seven (150.25x), set to test the width.

import "../src/styles.css";
import markSvg from "../src/assets/breaker-mark.svg?raw";
import { evaluate, type StressAccount } from "../../packages/core/src/stress";
import { accountScenarios, openingScenario } from "../../packages/core/src/scenarios";
import { fitReadings, stressHero } from "../src/stress-view";
import { recordedAccount, recordedNote, RECORDED_TITLE } from "./recorded-account";

const ratio = (n: number) => (!Number.isFinite(n) || n > 999 ? ">999×" : n.toFixed(2) + "×");

const OWNER: StressAccount = recordedAccount;
const LONG: StressAccount = { ...OWNER, ec: OWNER.mm * 12.34 };
const WIDE: StressAccount = { ...OWNER, ec: OWNER.mm * 150.25 };

function render(): void {
  const state = location.hash.slice(1) || "owner";
  const account = state === "long" ? LONG : state === "wide" ? WIDE : OWNER;
  const sc = openingScenario(account, accountScenarios(account.positions));
  const start = evaluate(account, sc, 0).buffer;
  const source =
    state === "owner"
      ? recordedNote("")
      : state === "wide"
        ? "Seven-character buffer values, set to test the width."
        : "Six-character buffer values, set to test the width.";
  document.getElementById("main")!.innerHTML =
    `<div class="heading"><div><div class="trail">Phoenix <span>/</span> <button class="accountlink" id="accountlink">Fixture account</button></div><h1>Account stress test</h1></div><button class="lightbtn">Open your account</button></div>` +
    `<div class="snapshot warn"><div><strong>${state === "owner" ? RECORDED_TITLE : "Fixture, not a live account"}</strong><small class="note">${source}</small></div></div>` +
    stressHero(ratio(start), false);
  document.getElementById("b1")!.textContent = ratio(evaluate(account, sc, 0).buffer);
  fitReadings(document.querySelector(".readings"));
  document.body.dataset.ready = state;
}

document.getElementById("brandmark")!.innerHTML = markSvg;
window.addEventListener("hashchange", render);
render();
