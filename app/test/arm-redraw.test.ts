import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// B3 (Auftrag Stufe D 3, N3 of review\i3\REVIEW-STUFE-AB.md, first part): after a confirmed arming the waiting line
// "Waiting for confirmation…" is cleared. When the visitor has switched to another account meanwhile, the arming
// returns early; without a redraw the cleared line stayed on the page until the next input. The error path of the
// same function already redraws (`return render();`). main.ts runs only in a page, so this reads its source.
test("B3: a confirmed arming for an account no longer on screen redraws the page before it returns", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const anchor = "await awaitConfirmation(() => confirmSignature(rpcUrl, signature, lifetime.lastValidBlockHeight));";
  expect(main.split(anchor).length).toBe(2);
  const i = main.indexOf(anchor);
  const success = main.slice(i, main.indexOf("} catch (e) {", i));
  expect(success).toContain('busy = "";\n    if (view.authority !== authority) return render();\n');
  expect(success).not.toMatch(/\breturn;/);
});
