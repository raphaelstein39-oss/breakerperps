// The numbered events below the chart (REPORT-H6 H27, SPEC 8.1 draft 17): in one
// row where the width allows, otherwise spread evenly over the rows (five
// events go 3 + 2, never 4 + 1).

const MIN = 180;
const GAP = 24;

/** Columns for `n` events in `width` px: as many as fit, then as few as keep the same number of rows. */
export function eventColumns(n: number, width: number): number {
  if (n <= 1) return 1;
  const fit = Math.max(1, Math.min(n, Math.floor((width + GAP) / (MIN + GAP))));
  const rows = Math.ceil(n / fit);
  return Math.ceil(n / rows);
}

/** Sets the list's columns from its width; called after each render of the list and on resize. */
export function layoutEvents(list: HTMLElement | null): void {
  if (!list || !list.children.length) return;
  list.style.gridTemplateColumns = `repeat(${eventColumns(list.children.length, list.clientWidth)}, minmax(0, 1fr))`;
}
