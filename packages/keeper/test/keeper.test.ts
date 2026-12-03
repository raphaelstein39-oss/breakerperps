import { expect, test } from "bun:test";
import { generateKeyPairSigner, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";
import vectors from "../../core/test/vectors.json";
import { decodeRule } from "../../core/src/accounts";
import { createLogger } from "../src/log";
import { Keeper, type KeeperOptions } from "../src/keeper";
import { buildTripInstruction } from "../../core/src/trip";
import { fakeChain, type FakeChainOptions } from "./fake-chain";

const fromHex = (h: string) => new Uint8Array(Buffer.from(h, "hex"));
const armed = vectors.cases.find((c) => c.ruleStatus === 1)!;
const rule = decodeRule(fromHex(armed.ruleAccountData));
const tripAccounts = {
  rule: armed.rule,
  delegate: armed.delegate,
  permission: armed.permission,
  traderAccount: armed.traderAccount,
  perpAssetMap: vectors.perpAssetMap,
  orderbook: armed.trip.orderbook,
  spline: armed.trip.spline,
  gti: armed.trip.gti,
  atb: armed.trip.atb,
};
const REFUSED = ["Program log: breaker: error 7031: buffer above threshold"];

/** Fee payer, signature present, and the compute unit limit of a wire transaction. */
function inspect(txBase64: string) {
  const tx = getTransactionDecoder().decode(Buffer.from(txBase64, "base64"));
  const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes) as unknown as {
    staticAccounts: string[];
    instructions: { programAddressIndex: number; data?: Uint8Array }[];
  };
  const feePayer = msg.staticAccounts[0]!;
  const programs = msg.instructions.map((i) => msg.staticAccounts[i.programAddressIndex]);
  const budget = msg.instructions.filter((i) => msg.staticAccounts[i.programAddressIndex] === "ComputeBudget111111111111111111111111111111").map((i) => i.data!);
  const limit = budget.find((d) => d[0] === 2);
  const price = budget.find((d) => d[0] === 3);
  return {
    feePayer,
    signed: Object.values(tx.signatures).some((s) => s !== null && s.some((b) => b !== 0)),
    programs,
    cuLimit: limit ? new DataView(limit.buffer, limit.byteOffset).getUint32(1, true) : null,
    microLamports: price ? new DataView(price.buffer, price.byteOffset).getBigUint64(1, true) : null,
  };
}

async function setup(o: FakeChainOptions, send: boolean, extra: Partial<KeeperOptions> = {}) {
  const lines: string[] = [];
  const chain = fakeChain({ programAccounts: [{ pubkey: armed.rule, data: fromHex(armed.ruleAccountData) }], ...o });
  const signer = send ? await generateKeyPairSigner() : null;
  const clock = { ms: 0 };
  const keeper = new Keeper({
    rpc: chain.rpc,
    log: createLogger(["https://rpc.example/?api-key=FAKE"], (l) => lines.push(l)),
    signer,
    resolve: async () => tripAccounts,
    now: () => new Date(clock.ms),
    ...extra,
  });
  const events = () => lines.map((l) => JSON.parse(l) as { event: string } & Record<string, unknown>);
  // One pass and the transactions it started: sends and confirmations run in the background (SPEC 7).
  const pass = async () => {
    await keeper.tick();
    await keeper.settle();
  };
  return { chain, keeper, signer, clock, events, pass, sent: () => chain.requests.filter((r) => r.method === "sendTransaction") };
}

test("dry run: simulates with the maximum limit, never sends, logs the limit it would use", async () => {
  const sims: string[] = [];
  const s = await setup({ simulate: (tx) => (sims.push(tx), { err: null, logs: [], unitsConsumed: 250_001 }) }, false);
  await s.pass();
  expect(s.sent().length).toBe(0);
  const sim = inspect(sims[0]!);
  // No keypair in dry run: the simulation's fee payer is the rule's own wallet, which exists on chain.
  expect(sim.feePayer).toBe(rule.authority);
  expect(sim.cuLimit).toBe(1_400_000);
  expect(sim.programs).toEqual(["ComputeBudget111111111111111111111111111111", armed.trip.instruction.programId]);
  const would = s.events().find((e) => e.event === "dry run: would send trip")!;
  expect(would).toMatchObject({ rule: armed.rule, computeUnitLimit: 300_002, simulatedUnits: 250_001, microLamportsPerComputeUnit: 10_000 });
  const simCall = s.chain.requests.find((r) => r.method === "simulateTransaction")!;
  expect(simCall.params[1]).toMatchObject({ sigVerify: false, replaceRecentBlockhash: true, encoding: "base64" });
});

test("a refused simulation is logged as observed and nothing is sent, in either mode", async () => {
  for (const send of [false, true]) {
    const s = await setup({ simulate: () => ({ err: { InstructionError: [1, { Custom: 7031 }] }, logs: REFUSED, unitsConsumed: 90_000 }) }, send);
    await s.pass();
    expect(s.sent().length).toBe(0);
    const st = s.keeper.status().get(armed.rule)!;
    expect(st.lastObserved).toMatchObject({ slot: 9, result: "refused 7031: buffer above threshold" });
    expect(st.lastConfirmedExecution).toBeNull();
    expect(s.events().some((e) => e.event === "tripped" || e.event === "trip failed")).toBe(false);
  }
});

test("send: signed by the keeper, limit = simulated + 20%, waits for confirmation, reports tripped", async () => {
  const s = await setup(
    {
      simulate: () => ({ err: null, logs: [], unitsConsumed: 1_000_000 }),
      send: () => "Sig1111111111111111111111111111111111111111111111111111111111111111111111111111111111111",
      statuses: (_sig, poll) => (poll < 2 ? null : { err: null, confirmationStatus: poll < 3 ? "processed" : "confirmed" }),
    },
    true,
  );
  await s.pass();
  expect(s.sent().length).toBe(1);
  const tx = inspect(s.sent()[0]!.params[0] as string);
  expect(tx.feePayer).toBe(s.signer!.address);
  expect(tx.signed).toBe(true);
  expect(tx.cuLimit).toBe(1_200_000);
  // Four status polls before "confirmed": the rule was not touched again meanwhile.
  expect(s.chain.requests.filter((r) => r.method === "getSignatureStatuses").length).toBe(4);
  const ev = s.events();
  expect(ev.filter((e) => e.event === "tripped").length).toBe(1);
  const st = s.keeper.status().get(armed.rule)!;
  expect(st.lastObserved).toMatchObject({ result: "would trip", simulatedUnits: 1_000_000 });
  expect(st.lastConfirmedExecution).toMatchObject({ outcome: "tripped", signature: expect.stringMatching(/^Sig/) });
  const status = ev.filter((e) => e.event === "status").at(-1)!;
  expect(Object.keys(status)).toEqual(expect.arrayContaining(["lastObserved", "lastConfirmedExecution"]));
});

test("send: an expired blockhash is not an outcome and does not count; the next pass sends again", async () => {
  const s = await setup(
    {
      simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }),
      send: () => "SigExpired",
      statuses: () => null,
      blockHeight: () => 101,
      lastValidBlockHeight: 100,
    },
    true,
  );
  await s.pass();
  await s.pass();
  expect(s.sent().length).toBe(2);
  const ev = s.events();
  expect(ev.some((e) => e.event === "tripped" || e.event === "trip failed")).toBe(false);
  expect(ev.filter((e) => e.event === "not landed").length).toBe(2);
  const st = s.keeper.status().get(armed.rule)!;
  expect(st).toMatchObject({ landedFailures: 0, retryAt: null, lastConfirmedExecution: null });
});

test("a send rejected by the RPC's preflight is logged, not counted, and not reported as an outcome", async () => {
  const s = await setup({ simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }), send: () => "unused" }, true);
  // Make sendTransaction answer with a JSON-RPC error.
  const rpc = s.chain.rpc as unknown as { transport: { fetch: (u: string, i?: RequestInit) => Promise<Response> } };
  const inner = rpc.transport.fetch;
  rpc.transport.fetch = async (u, i) =>
    JSON.parse(String(i?.body)).method === "sendTransaction"
      ? new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Transaction simulation failed" } }))
      : inner(u, i);
  await s.pass();
  await s.pass();
  const ev = s.events();
  expect(ev.filter((e) => e.event === "send failed").length).toBe(2);
  expect(ev.some((e) => e.event === "tripped" || e.event === "trip failed")).toBe(false);
  expect(s.keeper.status().get(armed.rule)).toMatchObject({ landedFailures: 0, retryAt: null });
});

const FAILED = { err: { InstructionError: [1, { Custom: 7040 }] }, confirmationStatus: "confirmed" };

test("landed failures: wait 30 s, doubling to 10 min, and never stop for good", async () => {
  const s = await setup({ simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }), send: () => `Sig${Math.random()}`, statuses: () => FAILED }, true);
  // [time of the pass in seconds, sends after it]
  const plan: [number, number][] = [
    [0, 1], [29.999, 1], [30, 2], [89, 2], [90, 3], [209, 3], [210, 4], [450, 5], [930, 6], [1529, 6], [1530, 7], [2130, 8], [2729, 8], [2730, 9],
  ];
  for (const [t, n] of plan) {
    s.clock.ms = t * 1000;
    await s.pass();
    expect([t, s.sent().length]).toEqual([t, n]);
  }
  const failed = s.events().filter((e) => e.event === "trip failed");
  expect(failed.map((e) => e.waitSeconds)).toEqual([30, 60, 120, 240, 480, 600, 600, 600, 600]);
  expect(failed[0]).toMatchObject({ landedFailures: 1, retryAt: new Date(30_000).toISOString() });
  expect(s.events().some((e) => /cap/.test(e.event))).toBe(false);
  expect(s.keeper.status().get(armed.rule)).toMatchObject({ landedFailures: 9, retryAt: new Date(3_330_000).toISOString() });
});

test("while a rule waits it is still simulated and observed, but not sent; the wait is logged once", async () => {
  const s = await setup({ simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }), send: () => `Sig${Math.random()}`, statuses: () => FAILED }, true);
  await s.pass();
  for (const t of [5, 10, 15]) {
    s.clock.ms = t * 1000;
    await s.pass();
  }
  expect(s.sent().length).toBe(1);
  expect(s.chain.requests.filter((r) => r.method === "simulateTransaction").length).toBe(4);
  expect(s.keeper.status().get(armed.rule)!.lastObserved).toMatchObject({ time: new Date(15_000).toISOString(), result: "would trip" });
  expect(s.events().filter((e) => e.event === "waiting after failed trip")).toEqual([
    expect.objectContaining({ rule: armed.rule, retryAt: new Date(30_000).toISOString() }),
  ]);
});

test("a success resets the wait", async () => {
  let next = FAILED as typeof FAILED | { err: null; confirmationStatus: string };
  const s = await setup({ simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }), send: () => `Sig${Math.random()}`, statuses: () => next }, true);
  await s.pass(); // fail, wait 30
  s.clock.ms = 30_000;
  await s.pass(); // fail, wait 60
  s.clock.ms = 90_000;
  next = { err: null, confirmationStatus: "confirmed" };
  await s.pass(); // tripped
  expect(s.keeper.status().get(armed.rule)).toMatchObject({ landedFailures: 0, retryAt: null, lastConfirmedExecution: { outcome: "tripped" } });
  next = FAILED;
  await s.pass(); // same instant: no wait left, fails, waits 30 s again (not 120)
  expect(s.sent().length).toBe(4);
  expect(s.events().filter((e) => e.event === "trip failed").at(-1)).toMatchObject({ landedFailures: 1, waitSeconds: 30 });
});

test("a rule disarmed and armed again at the same address (new nonce) is not held by the old wait", async () => {
  const accounts = [{ pubkey: armed.rule, data: fromHex(armed.ruleAccountData) }];
  const s = await setup(
    { programAccounts: accounts, simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }), send: () => `Sig${Math.random()}`, statuses: () => FAILED },
    true,
  );
  await s.pass();
  s.clock.ms = 1_000;
  await s.pass();
  expect(s.sent().length).toBe(1);
  // Same rule PDA ["rule", trader_account], new nonce (u64 LE at byte 104).
  const rearmed = fromHex(armed.ruleAccountData);
  new DataView(rearmed.buffer, rearmed.byteOffset).setBigUint64(104, rule.nonce + 1n, true);
  accounts[0] = { pubkey: armed.rule, data: rearmed };
  await s.pass();
  expect(s.sent().length).toBe(2);
  expect(s.keeper.status().get(armed.rule)).toMatchObject({ nonce: rule.nonce + 1n, landedFailures: 1 });
});

test("priority fee: read for the trip's writable accounts, 75th percentile of non-zero values, sent as compute unit price", async () => {
  const s = await setup(
    {
      simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }),
      send: () => "Sig1",
      statuses: () => ({ err: null, confirmationStatus: "confirmed" }),
      // Unsorted, six zeros: keeping the zeros gives 30,000, skipping the sort 20,000.
      fees: [40_000, 0, 0, 0, 50_000, 0, 0, 20_000, 0, 30_000],
    },
    true,
  );
  await s.pass();
  const req = s.chain.requests.find((r) => r.method === "getRecentPrioritizationFees")!;
  const trip = await buildTripInstruction(tripAccounts);
  expect(req.params[0]).toEqual(trip.accounts.filter((a) => a.isWritable).map((a) => a.pubkey));
  const tx = inspect(s.sent()[0]!.params[0] as string);
  // Non-zero: 20,000 30,000 40,000 50,000; nearest rank ceil(0.75 x 4) = 3rd -> 40,000.
  expect(tx.microLamports).toBe(40_000n);
  expect(tx.programs).toEqual(["ComputeBudget111111111111111111111111111111", "ComputeBudget111111111111111111111111111111", armed.trip.instruction.programId]);
  expect(s.events().find((e) => e.event === "tripped")).toMatchObject({ microLamportsPerComputeUnit: 40_000 });
  // The simulation carries no price: it only measures compute units.
  const sim = inspect(s.chain.requests.find((r) => r.method === "simulateTransaction")!.params[0] as string);
  expect(sim.microLamports).toBeNull();
});

test("priority fee bounds: 10,000 and 2,000,000 by default, both configurable", async () => {
  const price = async (fees: number[], extra: Partial<KeeperOptions> = {}) => {
    const s = await setup({ simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }), send: () => "Sig1", statuses: () => ({ err: null, confirmationStatus: "confirmed" }), fees }, true, extra);
    await s.pass();
    return inspect(s.sent()[0]!.params[0] as string).microLamports;
  };
  expect(await price([])).toBe(10_000n);
  expect(await price([0, 0])).toBe(10_000n);
  expect(await price([5])).toBe(10_000n);
  expect(await price([9_000_000, 9_000_000])).toBe(2_000_000n);
  expect(await price([5], { priorityFee: { min: 1, max: 50 } })).toBe(5n);
  expect(await price([9_000_000], { priorityFee: { min: 1, max: 50 } })).toBe(50n);
});

test("dry run: the fee payer is KEEPER_PUBLIC_KEY's address when given", async () => {
  const sims: string[] = [];
  const payer = vectors.cases[1]!.wallet;
  const s = await setup({ simulate: (tx) => (sims.push(tx), { err: null, logs: [], unitsConsumed: 200_000 }) }, false, { simulationPayer: payer });
  await s.pass();
  expect(inspect(sims[0]!).feePayer).toBe(payer);
  expect(s.events().find((e) => e.event === "observed")).toMatchObject({ feePayer: payer });
});

test("a fee payer without SOL is reported in words, not as AccountNotFound", async () => {
  for (const [err, words] of [["AccountNotFound", "holds no SOL"], ["InsufficientFundsForFee", "holds too little SOL"]] as const) {
    const s = await setup({ simulate: () => ({ err, logs: [], unitsConsumed: 0 }) }, false);
    await s.pass();
    const result = s.keeper.status().get(armed.rule)!.lastObserved!.result;
    expect(result).toContain(`The fee payer ${rule.authority} ${words}`);
    expect(result).toContain("KEEPER_PUBLIC_KEY");
    expect(result).not.toContain(err);
  }
});

// SPEC 7: rules are watched independently.

const B = vectors.cases.map((c) => c.rule).find((r) => r !== armed.rule)!;
const accountsOf = (txBase64: string) => {
  const tx = getTransactionDecoder().decode(Buffer.from(txBase64, "base64"));
  return (getCompiledTransactionMessageDecoder().decode(tx.messageBytes) as unknown as { staticAccounts: string[] }).staticAccounts;
};
const ruleOf = (txBase64: string) => (accountsOf(txBase64).includes(B) ? B : armed.rule);
/** Lets pending fake-RPC answers and background work run, without waiting on anything that hangs. */
const turns = async (n = 50) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

test("a hanging confirmation for one rule does not hold back another; the rule in flight is skipped until it settles", async () => {
  const sims: Record<string, number> = { [armed.rule]: 0, [B]: 0 };
  let releaseA!: () => void;
  const gateA = new Promise<void>((r) => (releaseA = r));
  const s = await setup(
    {
      programAccounts: [
        { pubkey: armed.rule, data: fromHex(armed.ruleAccountData) },
        { pubkey: B, data: fromHex(armed.ruleAccountData) },
      ],
      // B trips once; after that its simulation is refused.
      simulate: (tx) => {
        const r = ruleOf(tx);
        sims[r]!++;
        return r === B && sims[B]! > 1 ? { err: { InstructionError: [1, { Custom: 7031 }] }, logs: REFUSED, unitsConsumed: 90_000 } : { err: null, logs: [], unitsConsumed: 200_000 };
      },
      send: (tx) => (ruleOf(tx) === B ? "SigB" : "SigA"),
      statuses: (sig) => (sig === "SigB" ? { err: null, confirmationStatus: "confirmed" } : FAILED),
    },
    true,
    { resolve: async (address) => ({ ...tripAccounts, rule: address }) },
  );
  const rpc = s.chain.rpc as unknown as { transport: { fetch: (u: string, i?: RequestInit) => Promise<Response> } };
  const inner = rpc.transport.fetch;
  rpc.transport.fetch = async (u, i) => {
    const { method, params } = JSON.parse(String(i?.body)) as { method: string; params: unknown[] };
    if (method === "getSignatureStatuses" && (params[0] as string[])[0] === "SigA") await gateA;
    return inner(u, i);
  };
  const sentFor = (r: string) => s.sent().filter((x) => ruleOf(x.params[0] as string) === r).length;
  const st = (r: string) => s.keeper.status().get(r)!;
  try {
    // Pass 1 at 0 s: A is sent and its confirmation hangs; B is still simulated, sent and confirmed.
    const pass1 = s.keeper.tick();
    await turns();
    expect(sims).toEqual({ [armed.rule]: 1, [B]: 1 });
    expect([sentFor(armed.rule), sentFor(B)]).toEqual([1, 1]);
    expect(st(B).lastConfirmedExecution).toMatchObject({ outcome: "tripped", signature: "SigB" });
    expect(st(armed.rule).lastConfirmedExecution).toBeNull();
    await pass1;

    // Passes at 5 s and 12 s: A is skipped (no simulation, no send), B is simulated each time.
    for (const t of [5, 12]) {
      s.clock.ms = t * 1000;
      await s.keeper.tick();
      await turns();
    }
    expect(sims).toEqual({ [armed.rule]: 1, [B]: 3 });
    expect([sentFor(armed.rule), sentFor(B)]).toEqual([1, 1]);
    expect(s.events().filter((e) => e.event === "skipped: transaction in flight").map((e) => e.rule)).toEqual([armed.rule, armed.rule]);
    // The time since the last completed simulation grows for the skipped rule only.
    const ages = (r: string) => s.events().filter((e) => e.event === "status" && e.rule === r).map((e) => e.secondsSinceSimulation);
    expect(ages(armed.rule)).toEqual([0, 5, 12]);
    expect(ages(B)).toEqual([0, 0, 0]);
  } finally {
    // A lands and fails at 20 s: counted, and the wait starts from then.
    s.clock.ms = 20_000;
    releaseA();
  }
  await s.keeper.settle();
  expect(st(armed.rule)).toMatchObject({ landedFailures: 1, retryAt: new Date(50_000).toISOString(), lastConfirmedExecution: { outcome: "trip failed", signature: "SigA" } });
  expect(st(B)).toMatchObject({ landedFailures: 0, lastConfirmedExecution: { outcome: "tripped" } });

  // Pass at 25 s: A is simulated again but waits; nothing more is sent.
  s.clock.ms = 25_000;
  await s.keeper.tick();
  await s.keeper.settle();
  expect(sims[armed.rule]).toBe(2);
  expect([sentFor(armed.rule), sentFor(B)]).toEqual([1, 1]);
  expect(s.events().filter((e) => e.event === "waiting after failed trip").map((e) => e.rule)).toEqual([armed.rule]);
});

test("a rule past expires_at is dropped before any further RPC work, on the program's clock rule (now >= expires_at)", async () => {
  const E = B;
  const expired = fromHex(armed.ruleAccountData);
  const nowS = Number(rule.expiresAt) - 100;
  new DataView(expired.buffer, expired.byteOffset).setBigInt64(144, BigInt(nowS), true);
  expect(decodeRule(expired).expiresAt).toBe(BigInt(nowS));
  const resolved: string[] = [];
  const sims: string[] = [];
  const s = await setup(
    {
      programAccounts: [
        { pubkey: armed.rule, data: fromHex(armed.ruleAccountData) },
        { pubkey: E, data: expired },
      ],
      simulate: (tx) => (sims.push(ruleOf(tx)), { err: null, logs: [], unitsConsumed: 200_000 }),
    },
    false,
    { resolve: async (address) => (resolved.push(address), { ...tripAccounts, rule: address }) },
  );
  for (const t of [nowS, nowS + 5]) {
    s.clock.ms = t * 1000;
    await s.keeper.tick();
  }
  expect(resolved).toEqual([armed.rule, armed.rule]);
  expect(sims).toEqual([armed.rule, armed.rule]);
  // After getProgramAccounts nothing is asked about E: per pass only A's simulation and A's fee read (dry run).
  const aPass = ["getProgramAccounts", "simulateTransaction", "getRecentPrioritizationFees"];
  expect(s.chain.requests.map((r) => r.method)).toEqual([...aPass, ...aPass]);
  for (const r of s.chain.requests.filter((r) => r.method === "getRecentPrioritizationFees")) expect([(r.params[0] as string[]).includes(armed.rule), (r.params[0] as string[]).includes(E)]).toEqual([true, false]);
  expect(s.events().filter((e) => e.event === "expired, not watched")).toEqual([expect.objectContaining({ rule: E, expiresAt: String(nowS) })]);
  expect(s.events().find((e) => e.event === "pass")).toMatchObject({ armedRules: 1, expiredRules: 1 });
  expect(s.keeper.status().has(E)).toBe(false);
});
