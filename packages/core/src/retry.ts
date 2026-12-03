// Bounded retry with exponential backoff, for rate-limited reads (HTTP 429).
// Shared by the web app and the keeper; the caller decides what is retryable.

export interface RetryOptions {
  retryable: (error: unknown) => boolean;
  /** Total attempts, the first included. */
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export const sleepMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function withRetry<T>(fn: () => Promise<T>, o: RetryOptions): Promise<T> {
  const attempts = o.attempts ?? 4;
  const base = o.baseDelayMs ?? 500;
  const sleep = o.sleep ?? sleepMs;
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i + 1 >= attempts || !o.retryable(e)) throw e;
      await sleep(base * 2 ** i);
    }
  }
}
