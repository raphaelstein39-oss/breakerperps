// Breaker's own log lines (programs/breaker/src/{arm,trip,disarm,errors}.rs),
// read from a confirmed transaction's logMessages.

export interface Margin {
  ecQuoteLots: bigint;
  mmQuoteLots: bigint;
  baseLots: bigint;
}

export type BreakerLog =
  | {
      kind: "trip";
      before: Margin;
      after: Margin;
      markTicks: bigint;
      orderLots: bigint;
      minFillLots: bigint;
      limitTicks: bigint;
    }
  | {
      kind: "arm";
      assetId: number;
      side: "long" | "short";
      thresholdBps: number;
      maxBaseLots: bigint;
      minBaseLots: bigint;
      maxSlippageBps: number;
      expiresAt: bigint;
      nonce: bigint;
    }
  | { kind: "disarm" }
  | { kind: "refused"; code: number; reason: string }
  | { kind: "other" };

const PREFIX = "Program log: breaker: ";

function fields(line: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of line.matchAll(/(\w+)=(-?\w+)/g)) out.set(m[1]!, m[2]!);
  return out;
}

function big(f: Map<string, string>, key: string): bigint {
  const v = f.get(key);
  if (v === undefined || !/^-?\d+$/.test(v)) throw new Error(`log field ${key}`);
  return BigInt(v);
}

/**
 * The "Program log:" lines that `programId` itself wrote during the top-level
 * instruction at `index` (SPEC.md section 8.3). The runtime frames each call
 * with "Program <id> invoke [depth]" and "Program <id> success" or
 * "Program <id> failed: ..."; a program can only write lines that start with
 * "Program log:" or "Program data:", so it cannot fake a frame. Lines written
 * while another program is running (another instruction, or a CPI made from
 * inside this one) are left out. Returns [] if the frame at `index` belongs
 * to another program.
 */
export function programFrameLogs(logs: readonly string[], programId: string, index: number): string[] {
  const stack: string[] = [];
  const out: string[] = [];
  let top = -1;
  let ours = false;
  for (const line of logs) {
    const invoke = /^Program (\w+) invoke \[(\d+)\]$/.exec(line);
    if (invoke) {
      if (invoke[2] === "1") {
        top += 1;
        stack.length = 0;
        if (top === index) ours = invoke[1] === programId;
      }
      stack.push(invoke[1]!);
      continue;
    }
    const end = /^Program (\w+) (?:success$|failed)/.exec(line);
    if (end) {
      if (stack[stack.length - 1] === end[1]) stack.pop();
      continue;
    }
    if (top === index && ours && stack.length === 1 && line.startsWith("Program log: ")) out.push(line);
  }
  return out;
}

export function parseBreakerLogs(logs: readonly string[]): BreakerLog {
  const own = logs.filter((l) => l.startsWith(PREFIX)).map((l) => l.slice(PREFIX.length));
  const before = own.find((l) => l.startsWith("trip before "));
  const after = own.find((l) => l.startsWith("tripped after "));
  if (before && after) {
    const b = fields(before);
    const a = fields(after);
    return {
      kind: "trip",
      before: { ecQuoteLots: big(b, "ec"), mmQuoteLots: big(b, "mm"), baseLots: big(b, "base_lots") },
      after: { ecQuoteLots: big(a, "ec"), mmQuoteLots: big(a, "mm"), baseLots: big(a, "base_lots") },
      markTicks: big(b, "mark_ticks"),
      orderLots: big(b, "order_lots"),
      minFillLots: big(b, "min_fill"),
      limitTicks: big(b, "limit_ticks"),
    };
  }
  const armed = own.find((l) => l.startsWith("armed "));
  if (armed) {
    const f = fields(armed);
    const side = f.get("side");
    if (side !== "Long" && side !== "Short") throw new Error("log field side");
    return {
      kind: "arm",
      assetId: Number(big(f, "asset_id")),
      side: side === "Long" ? "long" : "short",
      thresholdBps: Number(big(f, "threshold_bps")),
      maxBaseLots: big(f, "max_base_lots"),
      minBaseLots: big(f, "min_base_lots"),
      maxSlippageBps: Number(big(f, "max_slippage_bps")),
      expiresAt: big(f, "expires_at"),
      nonce: big(f, "nonce"),
    };
  }
  if (own.includes("disarmed")) return { kind: "disarm" };
  for (const l of own) {
    const m = /^error (\d+): (.*)$/.exec(l);
    if (m) return { kind: "refused", code: Number(m[1]), reason: m[2]! };
  }
  return { kind: "other" };
}
