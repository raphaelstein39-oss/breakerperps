import { expect, test } from "bun:test";
import { decimalField } from "../src/decimal";

// Review H11, SPEC 8.2: number fields show a dot in every browser and accept
// a comma. The value for parseDraft stays what an <input type="number">
// gives today: the text if it is a valid floating-point number (HTML
// standard), else "".
test.each([
  // typed, shown in the field, value for parseDraft
  ["2.2", "2.2", "2.2"],
  ["2,2", "2.2", "2.2"],
  ["0,096", "0.096", "0.096"],
  ["1,50", "1.50", "1.50"],
  [",5", ".5", ".5"],
  ["5,", "5.", ""],
  ["1.234,5", "1.234.5", ""],
  ["1,2,3", "1.2.3", ""],
  ["", "", ""],
  [" 2.2 ", " 2.2 ", ""],
  ["0x10", "0x10", ""],
  ["1e1", "1e1", "1e1"],
  ["-1", "-1", "-1"],
  ["abc", "abc", ""],
] as const)("H11: %p is shown as %p and read as %p", (typed, shown, value) => {
  expect(decimalField(typed)).toEqual({ shown, value });
});
