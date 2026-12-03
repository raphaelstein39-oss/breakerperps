// JSON lines on stdout. Every line passes through `redact`, so the RPC URL
// (which carries the Helius API key) never appears, not even inside an error
// message.

export interface Logger {
  info(event: string, fields?: Record<string, unknown>): void;
}

const API_KEY = /api-key=[^&\s"'<>]+/gi;

export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) if (s.trim()) out = out.split(s).join("<rpc-url>");
  return out.replace(API_KEY, "api-key=<redacted>");
}

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x instanceof Error ? x.message : x));

export function createLogger(secrets: readonly string[], write: (line: string) => void, now: () => Date = () => new Date()): Logger {
  return {
    info(event, fields = {}) {
      write(redact(json({ time: now().toISOString(), event, ...fields }), secrets));
    },
  };
}
