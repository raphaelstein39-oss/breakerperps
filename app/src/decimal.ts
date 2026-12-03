// Number fields of the rule form (review H11, SPEC 8.2): a text field that
// shows a dot in every browser and accepts a comma. The form reads the same
// value an <input type="number"> gave before: the text if it is a valid
// floating-point number in the HTML standard's sense, else "". So
// parseDraft (rule-form.ts, unchanged) sees what it saw before.

const VALID_FLOAT = /^-?(?:\d+|\d*\.\d+)(?:[eE][-+]?\d+)?$/;

/** `shown`: the text with each comma turned into a dot (same length, so the caret stays). `value`: what the form reads. */
export function decimalField(typed: string): { shown: string; value: string } {
  const shown = typed.replace(/,/g, ".");
  return { shown, value: VALID_FLOAT.test(shown) ? shown : "" };
}
