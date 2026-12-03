import { expect, test } from "bun:test";
import { eventColumns } from "../src/events-layout";

// REPORT-H6 H27, SPEC 8.1 (draft 17): the numbered events stand in one row
// where the width allows; otherwise they are spread evenly over the rows (rows
// differ by at most one event, never four and one). An event needs 180 px; the
// gap between two is 24 px.

const rows = (n: number, cols: number) => Array.from({ length: Math.ceil(n / cols) }, (_, r) => Math.min(cols, n - r * cols));

test("H27: one row where the width allows", () => {
  expect(eventColumns(5, 1152)).toBe(5);
  expect(eventColumns(3, 760)).toBe(3);
  expect(eventColumns(1, 300)).toBe(1);
});

test("H27: otherwise spread evenly", () => {
  // 980 px hold four of 180 px: five events go 3 + 2, not 4 + 1.
  expect(rows(5, eventColumns(5, 980))).toEqual([3, 2]);
  expect(rows(4, eventColumns(4, 760))).toEqual([2, 2]);
  expect(rows(5, eventColumns(5, 760))).toEqual([3, 2]);
  expect(rows(5, eventColumns(5, 342))).toEqual([1, 1, 1, 1, 1]);
  for (let n = 1; n <= 6; n++)
    for (let w = 200; w <= 2000; w += 37) {
      const r = rows(n, eventColumns(n, w));
      expect(Math.max(...r) - Math.min(...r)).toBeLessThanOrEqual(1);
      // Never more columns than fit.
      const c = eventColumns(n, w);
      expect(c === 1 || c * 180 + (c - 1) * 24 <= w).toBe(true);
    }
});
