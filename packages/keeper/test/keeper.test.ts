import { expect, test } from "bun:test";
import { generateKeyPairSigner, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";
import vectors from "../../core/test/vectors.json";
import { decodeRule } from "../../core/src/accounts";
import { createLogger } from "../src/log";
import { Keeper } from "../src/keeper";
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
  const cb = msg.instructions[0]!;
  const programs = msg.instructions.map((i) => msg.staticAccounts[i.programAddressIndex]);
  const data = cb.data!;
  return {
    feePayer,
    signed: Object.values(tx.signatures).some((s) => s !== null && s.some((b) => b !== 0)),
    programs,
    cuLimit: data[0] === 2 ? new DataView(data.buffer, data.byteOffset).getUint32(1, true) : null,
  };
}

async function setup(o: FakeChainOptions, send: boolean, maxAttempts = 3) {
  const lines: string[] = [];
  const chain = fakeChain({ programAccounts: [{ pubkey: armed.rule, data: fromHex(armed.ruleAccountData) }], ...o });
  const signer = send ? await generateKeyPairSigner() : null;
  const keeper = new Keeper({
    rpc: chain.rpc,
    log: createLogger(["https://rpc.example/?api-key=FAKE"], (l) => lines.push(l)),
    signer,
    resolve: async () => tripAccounts,
    maxAttempts,
  });
  const events = () => lines.map((l) => JSON.parse(l) as { event: string } & Record<string, unknown>);
  return { chain, keeper, signer, events, sent: () => chain.requests.filter((r) => r.method === "sendTransaction") };
}

test("dry run: simulates with the maximum limit, never sends, logs the limit it would use", async () => {
  const sims: string[] = [];
  const s = await setup({ simulate: (tx) => (sims.push(tx), { err: null, logs: [], unitsConsumed: 250_001 }) }, false);
  await s.keeper.tick();
  expect(s.sent().length).toBe(0);
  const sim = inspect(sims[0]!);
  // No keypair in dry run: the simulation's fee payer is the rule's own wallet, which exists on chain.
  expect(sim.feePayer).toBe(rule.authority);
  expect(sim.cuLimit).toBe(1_400_000);
  expect(sim.programs).toEqual(["ComputeBudget111111111111111111111111111111", armed.trip.instruction.programId]);
  const would = s.events().find((e) => e.event === "dry run: would send trip")!;
  expect(would).toMatchObject({ rule: armed.rule, computeUnitLimit: 300_002, simulatedUnits: 250_001 });
  const simCall = s.chain.requests.find((r) => r.method === "simulateTransaction")!;
  expect(simCall.params[1]).toMatchObject({ sigVerify: false, replaceRecentBlockhash: true, encoding: "base64" });
});

test("a refused simulation is logged as observed and nothing is sent, in either mode", async () => {
  for (const send of [false, true]) {
    const s = await setup({ simulate: () => ({ err: { InstructionError: [1, { Custom: 7031 }] }, logs: REFUSED, unitsConsumed: 90_000 }) }, send);
    await s.keeper.tick();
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
  await s.keeper.tick();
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

test("send: a confirmed failure is reported as trip failed; attempts per rule are capped", async () => {
  const s = await setup(
    {
      simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }),
      send: () => `Sig${Math.random()}`,
      statuses: () => ({ err: { InstructionError: [1, { Custom: 7040 }] }, confirmationStatus: "confirmed" }),
    },
    true,
    2,
  );
  for (let i = 0; i < 4; i++) await s.keeper.tick();
  expect(s.sent().length).toBe(2);
  const ev = s.events();
  expect(ev.filter((e) => e.event === "trip failed").length).toBe(2);
  expect(ev.filter((e) => e.event === "attempt cap reached").length).toBe(1);
  expect(s.keeper.status().get(armed.rule)!.lastConfirmedExecution).toMatchObject({ outcome: "trip failed" });
});

test("send: an expired blockhash is not an outcome; it counts as an attempt", async () => {
  const s = await setup(
    {
      simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }),
      send: () => "SigExpired",
      statuses: () => null,
      blockHeight: (poll) => (poll < 2 ? 90 : 101),
      lastValidBlockHeight: 100,
    },
    true,
    1,
  );
  await s.keeper.tick();
  await s.keeper.tick();
  expect(s.sent().length).toBe(1);
  const ev = s.events();
  expect(ev.some((e) => e.event === "tripped" || e.event === "trip failed")).toBe(false);
  expect(ev.filter((e) => e.event === "not landed").length).toBe(1);
  expect(s.keeper.status().get(armed.rule)!.lastConfirmedExecution).toBeNull();
});

test("a send rejected by the RPC's preflight is logged, counted, and not reported as an outcome", async () => {
  const s = await setup(
    {
      simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }),
      send: () => {
        throw new Error("unused");
      },
    },
    true,
  );
  // Make sendTransaction answer with a JSON-RPC error.
  const rpc = s.chain.rpc as unknown as { transport: { fetch: (u: string, i?: RequestInit) => Promise<Response> } };
  const inner = rpc.transport.fetch;
  rpc.transport.fetch = async (u, i) =>
    JSON.parse(String(i?.body)).method === "sendTransaction"
      ? new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Transaction simulation failed" } }))
      : inner(u, i);
  await s.keeper.tick();
  const ev = s.events();
  expect(ev.find((e) => e.event === "send failed")).toMatchObject({ rule: armed.rule, attempts: 1 });
  expect(ev.some((e) => e.event === "tripped" || e.event === "trip failed")).toBe(false);
});

test("a rule disarmed and armed again at the same address (new nonce) gets a fresh attempt count", async () => {
  const accounts = [{ pubkey: armed.rule, data: fromHex(armed.ruleAccountData) }];
  const s = await setup(
    {
      programAccounts: accounts,
      simulate: () => ({ err: null, logs: [], unitsConsumed: 200_000 }),
      send: () => `Sig${Math.random()}`,
      statuses: () => ({ err: { InstructionError: [1, { Custom: 7040 }] }, confirmationStatus: "confirmed" }),
    },
    true,
    1,
  );
  await s.keeper.tick();
  await s.keeper.tick();
  expect(s.sent().length).toBe(1);
  // Same rule PDA ["rule", trader_account], new nonce (u64 LE at byte 104).
  const rearmed = fromHex(armed.ruleAccountData);
  new DataView(rearmed.buffer, rearmed.byteOffset).setBigUint64(104, rule.nonce + 1n, true);
  accounts[0] = { pubkey: armed.rule, data: rearmed };
  await s.keeper.tick();
  expect(s.sent().length).toBe(2);
  expect(s.keeper.status().get(armed.rule)!.attempts).toBe(1);
});
