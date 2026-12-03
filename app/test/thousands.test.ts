import { expect, test } from "bun:test";
import { usd } from "../src/html";
import { stopRowHtml } from "../src/stress-page";

// REPORT-H6 H30, SPEC 8.1 (draft 17): dollar values of 1,000 and more carry a
// thousands separator, with cents as well as rounded.

test("H30: dollars with cents carry the separator from 1,000", () => {
  expect(usd(1618.4)).toBe("$1,618.40");
  expect(usd(90_000)).toBe("$90,000.00");
  expect(usd(66.3)).toBe("$66.30");
  expect(usd(999.999)).toBe("$1,000.00");
  expect(usd(-1234.5)).toBe("−$1,234.50");
});

test("H30: the stop table's mark, scenario price and stop", () => {
  const html = stopRowHtml({ symbol: "ETH", side: "long", units: 0.096, decimals: 3, mark: 1618.4, price: 1540.25, move: "−4.8%", stopPrice: 1450, reached: false } as Parameters<typeof stopRowHtml>[0]);
  for (const v of ["$1,618.40", "$1,540.25", "$1,450.00"]) expect(html).toContain(v);
  expect(html).not.toMatch(/\$\d{4}/);
});
