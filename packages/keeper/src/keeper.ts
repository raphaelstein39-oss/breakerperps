// The keeper loop (SPEC.md section 7). Per pass: find armed rules on chain,
// drop those past expires_at, simulate `trip` for each of the rest, and in
// send mode send it only if the simulation succeeded, with the compute unit
// limit set from the simulated use and a priority fee from recent fees on the
// trip's writable accounts.
//
// Rules are watched independently. A send and its confirmation run in the
// background, so a slow confirmation for one rule does not hold back the
// simulation of another. A rule with a transaction in flight is skipped
// (marked before the first await of the send) until that transaction is
// confirmed, failed or expired. The status line of every rule shows the
// seconds since its last completed simulation.
//
// No rule is stopped for good. A send refused before it went out, or one that
// never landed, does not count. After a transaction that landed and failed the
// rule waits 30 s, doubling up to 10 min; a success or a new nonce resets the
// wait. The wait lives in memory: a restart resets it.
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
import { DEFAULT_FEE_BOUNDS, priorityFee, type FeeBounds } from "./fee";
import type { Logger } from "./log";
import { Resolver } from "./resolve";
import type { Rpc } from "./rpc";
import { SIMULATION_LIFETIME, signedBase64, unsignedBase64, type Lifetime } from "./tx";

export const FIRST_WAIT_MS = 30_000;
export const MAX_WAIT_MS = 600_000;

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
  /** Transactions that landed and failed since the last success or new nonce. */
  landedFailures: number;
  /** No send before this time (ISO), after a landed failure. */
  retryAt: string | null;
}

export interface KeeperOptions {
  rpc: Rpc;
  log: Logger;
  /** null: dry run. */
  signer: KeyPairSigner | null;
  /** Dry run only: the simulation's fee payer (KEEPER_PUBLIC_KEY); otherwise the rule's wallet. */
  simulationPayer?: string | null;
  priorityFee?: FeeBounds;
  resolve?: (address: string, rule: RuleAccount) => Promise<TripAccounts>;
  pollMs?: number;
  now?: () => Date;
}

interface Simulation {
  context: { slot: number };
  value: { err: unknown; logs: string[] | null; unitsConsumed?: number };
}

export class Keeper {
  private readonly rules = new Map<string, RuleStatus>();
  private readonly waitLogged = new Map<string, string>();
  private readonly expiredLogged = new Map<string, bigint>();
  /** Rules with a transaction in flight: the send and confirm job. */
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly resolve: (address: string, rule: RuleAccount) => Promise<TripAccounts>;
  private readonly fees: FeeBounds;
  private readonly now: () => Date;

  constructor(private readonly o: KeeperOptions) {
    const resolver = new Resolver(o.rpc);
    this.resolve = o.resolve ?? ((a, r) => resolver.resolve(a, r));
    this.fees = o.priorityFee ?? DEFAULT_FEE_BOUNDS;
    this.now = o.now ?? (() => new Date());
  }

  status(): ReadonlyMap<string, RuleStatus> {
    return this.rules;
  }

  private entry(address: string, nonce: bigint): RuleStatus {
    let s = this.rules.get(address);
    if (!s || s.nonce !== nonce) {
      this.rules.set(address, (s = { nonce, lastObserved: null, lastConfirmedExecution: null, landedFailures: 0, retryAt: null }));
      this.waitLogged.delete(address);
    }
    return s;
  }

  /** Resolves when every transaction in flight has settled (tests, and before a --once exit). */
  async settle(): Promise<void> {
    while (this.inFlight.size) await Promise.all([...this.inFlight.values()]);
  }

  async tick(): Promise<void> {
    const found = await findArmedRules(this.o.rpc);
    // The program refuses trip once now >= expires_at (programs/breaker/src/trip.rs, step 1).
    const nowS = BigInt(Math.floor(this.now().getTime() / 1000));
    const armed = found.filter(({ address, rule }) => {
      if (nowS < rule.expiresAt) return true;
      if (this.expiredLogged.get(address) !== rule.nonce) this.o.log.info("expired, not watched", { rule: address, expiresAt: rule.expiresAt });
      this.expiredLogged.set(address, rule.nonce);
      return false;
    });
    this.o.log.info("pass", { armedRules: armed.length, expiredRules: found.length - armed.length });
    for (const { address, rule } of armed) {
      const s = this.entry(address, rule.nonce);
      if (this.inFlight.has(address)) {
        this.o.log.info("skipped: transaction in flight", { rule: address });
      } else {
        try {
          await this.handle(address, rule, s);
        } catch (e) {
          this.o.log.info("rule error", { rule: address, error: (e as Error).message });
        }
      }
      const age = s.lastObserved ? (this.now().getTime() - Date.parse(s.lastObserved.time)) / 1000 : null;
      this.o.log.info("status", { rule: address, secondsSinceSimulation: age, lastObserved: s.lastObserved, lastConfirmedExecution: s.lastConfirmedExecution, landedFailures: s.landedFailures, retryAt: s.retryAt });
    }
  }

  private async handle(address: string, rule: RuleAccount, s: RuleStatus): Promise<void> {
    const trip = await buildTripInstruction(await this.resolve(address, rule));
    // Without a keypair nothing is signed: the fee payer is KEEPER_PUBLIC_KEY's
    // address if given, otherwise the rule's own wallet, which exists on chain.
    const feePayer = this.o.signer?.address ?? this.o.simulationPayer ?? rule.authority;
    const sim = await this.o.rpc.call<Simulation>("simulateTransaction", [
      unsignedBase64(feePayer, MAX_TRIP_CU, [trip], SIMULATION_LIFETIME),
      { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" },
    ]);
    const units = sim.value.unitsConsumed ?? 0;
    s.lastObserved = { time: this.now().toISOString(), slot: sim.context.slot, result: describe(sim.value, feePayer), simulatedUnits: sim.value.err ? null : units };
    this.o.log.info("observed", { rule: address, ...s.lastObserved, feePayer });
    if (sim.value.err) return;

    if (s.retryAt && this.now().getTime() < Date.parse(s.retryAt)) {
      if (this.waitLogged.get(address) !== s.retryAt) this.o.log.info("waiting after failed trip", { rule: address, landedFailures: s.landedFailures, retryAt: s.retryAt });
      this.waitLogged.set(address, s.retryAt);
      return;
    }
    const limit = computeUnitLimit(units);
    const price = await priorityFee(this.o.rpc, trip.accounts.filter((a) => a.isWritable).map((a) => a.pubkey), this.fees);
    const fee = { computeUnitLimit: limit, microLamportsPerComputeUnit: price };
    if (!this.o.signer) {
      this.o.log.info("dry run: would send trip", { rule: address, simulatedUnits: units, ...fee });
      return;
    }
    // Marked in flight before the first await of the send, so no later pass can touch the rule meanwhile.
    const signer = this.o.signer;
    let settled!: () => void;
    this.inFlight.set(address, new Promise<void>((r) => (settled = r)));
    void (async () => {
      try {
        this.record(address, s, await sendAndConfirm(this.o.rpc, signer, limit, price, [trip], this.o.pollMs), fee);
      } catch (e) {
        this.o.log.info("rule error", { rule: address, error: (e as Error).message, note: "not counted; simulated again next pass" });
      } finally {
        this.inFlight.delete(address);
        settled();
      }
    })();
  }

  /** The outcome of one send. `s` is the status of the nonce it was sent for. */
  private record(address: string, s: RuleStatus, result: SendResult, fee: { computeUnitLimit: number; microLamportsPerComputeUnit: number }): void {
    if (result.kind === "send failed") {
      this.o.log.info("send failed", { rule: address, error: result.error, note: "not counted; simulated again next pass" });
      return;
    }
    if (result.kind === "expired") {
      this.o.log.info("not landed", { rule: address, signature: result.signature, reason: "blockhash expired before confirmation", note: "not counted; simulated again next pass" });
      return;
    }
    const outcome = result.kind === "confirmed" ? "tripped" : "trip failed";
    s.lastConfirmedExecution = { time: this.now().toISOString(), signature: result.signature, outcome };
    if (result.kind === "confirmed") {
      s.landedFailures = 0;
      s.retryAt = null;
      this.o.log.info(outcome, { rule: address, signature: result.signature, ...fee });
      return;
    }
    s.landedFailures++;
    const wait = Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** (s.landedFailures - 1));
    s.retryAt = new Date(this.now().getTime() + wait).toISOString();
    this.o.log.info(outcome, { rule: address, signature: result.signature, error: result.err, ...fee, landedFailures: s.landedFailures, waitSeconds: wait / 1000, retryAt: s.retryAt });
  }
}

function describe(v: Simulation["value"], feePayer: string): string {
  if (!v.err) return "would trip";
  // Transaction-level errors about the fee payer, before any program ran.
  const hint = "Fund it, or in a dry run set KEEPER_PUBLIC_KEY to an address that holds SOL.";
  if (v.err === "AccountNotFound") return `The fee payer ${feePayer} holds no SOL, so trip could not be simulated. ${hint}`;
  if (v.err === "InsufficientFundsForFee") return `The fee payer ${feePayer} holds too little SOL to pay the fee, so trip could not be simulated. ${hint}`;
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
export async function sendAndConfirm(rpc: Rpc, signer: KeyPairSigner, units: number, microLamports: number, ixs: IxSpec[], pollMs = 2000): Promise<SendResult> {
  const bh = await rpc.call<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const lifetime: Lifetime = { blockhash: bh.value.blockhash, lastValidBlockHeight: BigInt(bh.value.lastValidBlockHeight) };
  let signature: string;
  try {
    signature = await rpc.call<string>("sendTransaction", [
      await signedBase64(signer, units, microLamports, ixs, lifetime),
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
