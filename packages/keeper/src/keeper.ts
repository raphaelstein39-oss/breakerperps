// The keeper loop (SPEC.md section 7). Per pass: find armed rules on chain,
// simulate `trip` for each, and in send mode send it only if the simulation
// succeeded, with the compute unit limit set from the simulated use. After a
// send it waits for the outcome before the next rule or pass, so a rule is
// never touched while its transaction is in flight. Attempts per rule are
// capped (in memory: a restart resets the count).
//
// Reported outcomes are confirmed ones only: "tripped" and "trip failed".
// "last observed" (the latest simulation) and "last confirmed execution" are
// kept and logged as separate values.

import type { KeyPairSigner } from "@solana/kit";
import { waitForConfirmation, type SignatureStatus } from "../../core/src/confirm";
import { parseBreakerLogs } from "../../core/src/receipt";
import { buildTripInstruction, computeUnitLimit, MAX_TRIP_CU, type TripAccounts } from "../../core/src/trip";
import type { RuleAccount } from "../../core/src/accounts";
import type { IxSpec } from "../../core/src/instructions";
import { findArmedRules } from "./discover";
import type { Logger } from "./log";
import { Resolver } from "./resolve";
import type { Rpc } from "./rpc";
import { SIMULATION_LIFETIME, signedBase64, unsignedBase64, type Lifetime } from "./tx";

export interface Observed {
  time: string;
  slot: number;
  result: string;
  simulatedUnits: number | null;
}

export interface ConfirmedExecution {
  time: string;
  signature: string;
  outcome: "tripped" | "trip failed";
}

export interface RuleStatus {
  /** The armed rule's nonce: a rule disarmed and armed again keeps its address but gets a new nonce. */
  nonce: bigint;
  lastObserved: Observed | null;
  lastConfirmedExecution: ConfirmedExecution | null;
  attempts: number;
}

export interface KeeperOptions {
  rpc: Rpc;
  log: Logger;
  /** null: dry run. */
  signer: KeyPairSigner | null;
  resolve?: (address: string, rule: RuleAccount) => Promise<TripAccounts>;
  maxAttempts?: number;
  pollMs?: number;
  now?: () => Date;
}

interface Simulation {
  context: { slot: number };
  value: { err: unknown; logs: string[] | null; unitsConsumed?: number };
}

export class Keeper {
  private readonly rules = new Map<string, RuleStatus>();
  private readonly capLogged = new Set<string>();
  private readonly resolve: (address: string, rule: RuleAccount) => Promise<TripAccounts>;
  private readonly maxAttempts: number;
  private readonly now: () => Date;

  constructor(private readonly o: KeeperOptions) {
    const resolver = new Resolver(o.rpc);
    this.resolve = o.resolve ?? ((a, r) => resolver.resolve(a, r));
    this.maxAttempts = o.maxAttempts ?? 3;
    this.now = o.now ?? (() => new Date());
  }

  status(): ReadonlyMap<string, RuleStatus> {
    return this.rules;
  }

  private entry(address: string, nonce: bigint): RuleStatus {
    let s = this.rules.get(address);
    if (!s || s.nonce !== nonce) {
      this.rules.set(address, (s = { nonce, lastObserved: null, lastConfirmedExecution: null, attempts: 0 }));
      this.capLogged.delete(address);
    }
    return s;
  }

  async tick(): Promise<void> {
    const armed = await findArmedRules(this.o.rpc);
    this.o.log.info("pass", { armedRules: armed.length });
    for (const { address, rule } of armed) {
      try {
        await this.handle(address, rule);
      } catch (e) {
        this.o.log.info("rule error", { rule: address, error: (e as Error).message });
      }
      const s = this.entry(address, rule.nonce);
      this.o.log.info("status", { rule: address, lastObserved: s.lastObserved, lastConfirmedExecution: s.lastConfirmedExecution, attempts: s.attempts });
    }
  }

  private async handle(address: string, rule: RuleAccount): Promise<void> {
    const s = this.entry(address, rule.nonce);
    if (s.attempts >= this.maxAttempts) {
      if (!this.capLogged.has(address)) this.o.log.info("attempt cap reached", { rule: address, attempts: s.attempts });
      this.capLogged.add(address);
      return;
    }
    const trip = await buildTripInstruction(await this.resolve(address, rule));
    // Without a keypair the simulation's fee payer is the rule's own wallet:
    // it exists on chain, and nothing is signed.
    const feePayer = this.o.signer?.address ?? rule.authority;
    const sim = await this.o.rpc.call<Simulation>("simulateTransaction", [
      unsignedBase64(feePayer, MAX_TRIP_CU, [trip], SIMULATION_LIFETIME),
      { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" },
    ]);
    const units = sim.value.unitsConsumed ?? 0;
    s.lastObserved = { time: this.now().toISOString(), slot: sim.context.slot, result: describe(sim.value), simulatedUnits: sim.value.err ? null : units };
    this.o.log.info("observed", { rule: address, ...s.lastObserved, feePayer });
    if (sim.value.err) return;

    const limit = computeUnitLimit(units);
    if (!this.o.signer) {
      this.o.log.info("dry run: would send trip", { rule: address, simulatedUnits: units, computeUnitLimit: limit });
      return;
    }
    s.attempts++;
    const result = await sendAndConfirm(this.o.rpc, this.o.signer, limit, [trip], this.o.pollMs);
    if (result.kind === "send failed") {
      this.o.log.info("send failed", { rule: address, attempts: s.attempts, error: result.error });
      return;
    }
    if (result.kind === "expired") {
      this.o.log.info("not landed", { rule: address, signature: result.signature, attempts: s.attempts, reason: "blockhash expired before confirmation" });
      return;
    }
    const outcome = result.kind === "confirmed" ? "tripped" : "trip failed";
    s.lastConfirmedExecution = { time: this.now().toISOString(), signature: result.signature, outcome };
    this.o.log.info(outcome, { rule: address, signature: result.signature, computeUnitLimit: limit, attempts: s.attempts, ...(result.kind === "failed" ? { error: result.err } : {}) });
  }
}

function describe(v: Simulation["value"]): string {
  if (!v.err) return "would trip";
  const log = parseBreakerLogs(v.logs ?? []);
  if (log.kind === "refused") return `refused ${log.code}: ${log.reason}`;
  return `simulation failed: ${JSON.stringify(v.err)}`;
}

export type SendResult =
  | { kind: "confirmed"; signature: string }
  | { kind: "failed"; signature: string; err: unknown }
  | { kind: "expired"; signature: string }
  | { kind: "send failed"; error: string };

/** Signs, sends and waits until confirmed, failed, or the blockhash expired. */
export async function sendAndConfirm(rpc: Rpc, signer: KeyPairSigner, units: number, ixs: IxSpec[], pollMs = 2000): Promise<SendResult> {
  const bh = await rpc.call<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const lifetime: Lifetime = { blockhash: bh.value.blockhash, lastValidBlockHeight: BigInt(bh.value.lastValidBlockHeight) };
  let signature: string;
  try {
    signature = await rpc.call<string>("sendTransaction", [
      await signedBase64(signer, units, ixs, lifetime),
      { encoding: "base64", preflightCommitment: "confirmed" },
    ]);
  } catch (e) {
    return { kind: "send failed", error: (e as Error).message };
  }
  const outcome = await waitForConfirmation({
    signature,
    lastValidBlockHeight: lifetime.lastValidBlockHeight,
    getStatus: async (sig) => (await rpc.call<{ value: (SignatureStatus | null)[] }>("getSignatureStatuses", [[sig]])).value[0] ?? null,
    getBlockHeight: async () => BigInt(await rpc.call<number>("getBlockHeight", [{ commitment: "confirmed" }])),
    sleep: rpc.transport.sleep,
    pollMs,
  });
  if (outcome.status === "confirmed") return { kind: "confirmed", signature };
  if (outcome.status === "failed") return { kind: "failed", signature, err: outcome.err };
  return { kind: "expired", signature };
}
