// Loading an account (SPEC.md 8.1, 8c "A newer choice wins"), taken out of main.ts (Auftrag H36) so that the order
// of answers can be tested. main.ts gives the reads and what to do with their result; this module only decides when.
import { errorText, NO_REASON } from "./error-text";

/** Which load is the newest: a new load or the choice of the sample makes every earlier one old. */
export function createLatest() {
  let current = 0;
  return {
    /** A new load starts; the ticket names it. */
    begin(): number {
      return ++current;
    },
    /** The visitor chose something else (the sample): every load so far is old. */
    supersede(): void {
      current++;
    },
    isCurrent(ticket: number): boolean {
      return ticket === current;
    },
  };
}

export type Latest = ReturnType<typeof createLatest>;

export interface LoadHooks<T> {
  /** The load starts: the loading state is shown. */
  start(): void;
  /** The reads of the account (Phoenix API, Hawkeye, the trader account check). */
  read(): Promise<T>;
  /** The account read is put on screen. */
  apply(result: T): void;
  /** The load failed: its message is shown. */
  fail(message: string): void;
  /** The load ended, with or without a result: the loading state ends. */
  end(): void;
}

/**
 * H140: a load whose request is no longer the newest (another account or the sample was chosen since it started)
 * changes nothing: not the account on screen, not the address, not the error line, not the loading state.
 */
export async function runLoad<T>(h: LoadHooks<T>, latest: Latest): Promise<void> {
  const ticket = latest.begin();
  h.start();
  let result: T;
  try {
    result = await h.read();
  } catch (e) {
    if (!latest.isCurrent(ticket)) return;
    h.fail(errorText(e) || NO_REASON);
    h.end();
    return;
  }
  if (!latest.isCurrent(ticket)) return;
  try {
    h.apply(result);
  } catch (e) {
    h.fail(errorText(e) || NO_REASON);
  } finally {
    h.end();
  }
}
