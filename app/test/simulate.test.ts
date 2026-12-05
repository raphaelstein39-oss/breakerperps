import { expect, test } from "bun:test";
import { simulateTransaction, type Transport } from "../src/rpc";
import { BLOCKHASH_UNKNOWN, NO_SIMULATION, simulateThenSign, simulationRefusal, simulationWarning, type Simulation } from "../src/simulate";

// H98 (SPEC 8 "Controls answer", draft 32; owner, 5 December, after review/REPORT-PHANTOM.md): before the
// app asks a wallet to sign, it simulates exactly the transaction it hands over. A failure keeps the wallet
// closed and says why, in the sentences of screen 3, and what state the account is in; no SOL names the fee
// and the rule account's rent; a simulation that cannot be run is said and does not block signing.

const sim = (err: unknown, logs: string[] = []): Simulation => ({ err, logs, unitsConsumed: 0 });
const ARM_7020 = sim({ InstructionError: [2, { Custom: 7020 }] }, [
  "Program FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro invoke [1]",
  "Program log: breaker: error 7020: an armed rule is never overwritten",
]);

test("H98: a program error is said in the sentence of screen 3, with the account's state", () => {
  expect(simulationRefusal(ARM_7020, "arm")).toBe(
    "The transaction would fail: A rule that is armed and not yet expired is never replaced. Your wallet was not asked to sign; no rule was armed and the account is unchanged.",
  );
  // Draft 33: disarm and revoke are never held back; the page says what the simulation returned.
  expect(simulationWarning(sim({ InstructionError: [0, { Custom: 7011 }] }, ["Program log: breaker: error 7011: only the arming wallet"]), "disarm")).toBe(
    "The simulation says this transaction would fail: Only the wallet that armed the rule can disarm it. Your wallet is asked anyway.",
  );
});

test("H98: no SOL: arming names the fee and the rule account's rent; disarm and revoke the fee", () => {
  // Observed on mainnet, 5 December (review/h98/sim-no-sol.txt): a fee payer with no account answers "AccountNotFound".
  // The other forms are Agave's TransactionError variants and the System program's transfer log; not observed.
  const noSol = [sim("AccountNotFound"), sim("InsufficientFundsForFee"), sim({ InsufficientFundsForRent: { account_index: 0 } }),
    sim({ InstructionError: [0, { Custom: 1 }] }, ["Program 11111111111111111111111111111111 invoke [2]", "Transfer: insufficient lamports 500, need 1503680"])];
  for (const s of noSol) {
    expect(simulationRefusal(s, "arm")).toBe(
      "The transaction would fail: this wallet does not have enough SOL. Arming needs SOL for the transaction fee and the rule account's rent. Your wallet was not asked to sign; no rule was armed and the account is unchanged.",
    );
    expect(simulationWarning(s, "revoke")).toBe(
      "The simulation says this transaction would fail: this wallet does not have enough SOL for the transaction fee. Your wallet is asked anyway.",
    );
  }
});

test("H98: another failure is said with what the simulation returned", () => {
  expect(simulationRefusal(sim({ InstructionError: [1, { Custom: 3 }] }), "arm")).toBe(
    'The transaction would fail: the simulation returned {"InstructionError":[1,{"Custom":3}]}. Your wallet was not asked to sign; no rule was armed and the account is unchanged.',
  );
});

test("H98: a transaction that simulates without error is not refused", () => {
  expect(simulationRefusal(sim(null), "arm")).toBeNull();
});

const fakes = (simulate: () => Promise<Simulation>) => {
  const log: string[] = [];
  return {
    log,
    deps: {
      simulate: async (tx: Uint8Array) => (log.push(`simulate ${tx.join(",")}`), simulate()),
      waiting: (note: string) => void log.push(`waiting ${note}`),
      sign: async (tx: Uint8Array) => (log.push(`sign ${tx.join(",")}`), "SIG"),
    },
  };
};

test("H98: the exact bytes are simulated, then the same bytes are signed", async () => {
  const f = fakes(async () => sim(null));
  expect(await simulateThenSign(new Uint8Array([9, 8, 7]), "arm", f.deps)).toBe("SIG");
  expect(f.log).toEqual(["simulate 9,8,7", "waiting ", "sign 9,8,7"]);
});

test("H98: a failing simulation keeps the wallet closed", async () => {
  const f = fakes(async () => ARM_7020);
  await expect(simulateThenSign(new Uint8Array([1]), "arm", f.deps)).rejects.toThrow("A rule that is armed and not yet expired is never replaced.");
  expect(f.log).toEqual(["simulate 1"]);
});

test("H98: a simulation that cannot be run is said, and the wallet is still asked", async () => {
  const f = fakes(async () => {
    throw new Error("network");
  });
  expect(await simulateThenSign(new Uint8Array([1]), "disarm", f.deps)).toBe("SIG");
  expect(f.log).toEqual(["simulate 1", `waiting ${NO_SIMULATION}`, "sign 1"]);
  // Nachtrag 24: a JSON-RPC error counts as not runnable too, and the sentence says so.
  expect(NO_SIMULATION).toBe("The transaction could not be simulated first: the RPC did not answer or returned an error.");
});

// Draft 33 (Nachtrag 23, change a): a blockhash the RPC node does not know yet counts as a simulation that
// cannot be run: a note, and the wallet is asked, for every action.
test("H98: BlockhashNotFound holds back no action; it is said, and the wallet is asked", async () => {
  for (const action of ["arm", "disarm", "revoke"] as const) {
    const f = fakes(async () => sim("BlockhashNotFound"));
    expect(await simulateThenSign(new Uint8Array([4]), action, f.deps)).toBe("SIG");
    expect(f.log).toEqual(["simulate 4", `waiting ${BLOCKHASH_UNKNOWN}`, "sign 4"]);
  }
  expect(BLOCKHASH_UNKNOWN).toBe("The transaction could not be simulated first: the RPC node does not know its blockhash yet.");
});

// Draft 33 (Nachtrag 23, change b): disarming and revoking are the way out and are never held back.
test("H98: a failing simulation of disarm or revoke is said, and the wallet is asked anyway", async () => {
  for (const action of ["disarm", "revoke"] as const) {
    const f = fakes(async () => sim({ InstructionError: [0, { Custom: 7011 }] }, ["Program log: breaker: error 7011: only the arming wallet"]));
    expect(await simulateThenSign(new Uint8Array([5]), action, f.deps)).toBe("SIG");
    expect(f.log).toEqual([
      "simulate 5",
      "waiting The simulation says this transaction would fail: Only the wallet that armed the rule can disarm it. Your wallet is asked anyway.",
      "sign 5",
    ]);
  }
});

test("H98: simulateTransaction sends the bytes as given, sigVerify false, replaceRecentBlockhash false", async () => {
  const bodies: { method: string; params: unknown[] }[] = [];
  const t: Transport = {
    fetch: (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { context: { slot: 1 }, value: { err: null, logs: ["a"], unitsConsumed: 42 } } }));
    }) as unknown as typeof fetch,
    sleep: async () => undefined,
  };
  const r = await simulateTransaction("https://rpc.example", new Uint8Array([0, 1, 2, 255]), t);
  expect(r).toEqual({ err: null, logs: ["a"], unitsConsumed: 42 });
  expect(bodies[0]!.method).toBe("simulateTransaction");
  expect(bodies[0]!.params).toEqual(["AAEC/w==", { encoding: "base64", sigVerify: false, replaceRecentBlockhash: false, commitment: "confirmed" }]);
});
