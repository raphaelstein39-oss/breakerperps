import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// Review H8 (a): a pass starts only after the previous one has finished.
// Runs the unchanged src/main.ts (dry run) as a process against a local
// JSON-RPC endpoint whose getProgramAccounts answers later than the pass
// interval (5 s). If main.ts did not wait for a pass, the second request
// would start while the first is still open. No .env is loaded (--no-env-file);
// HELIUS_RPC_URL points at the local endpoint.

const ANSWER_AFTER_MS = 6_000;

test("H8: the keeper loop starts a pass only after the previous pass returned", async () => {
  const calls: { start: number; end: number | null }[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const { method } = (await req.json()) as { method: string };
      const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id: 1, result });
      if (method === "getGenesisHash") return reply("LocaLGenesis1111111111111111111111111111111");
      if (method === "getProgramAccounts") {
        const c: { start: number; end: number | null } = { start: Date.now(), end: null };
        calls.push(c);
        await Bun.sleep(ANSWER_AFTER_MS);
        c.end = Date.now();
        return reply([]);
      }
      return Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: `unexpected ${method}` } });
    },
  });
  const keeperDir = fileURLToPath(new URL("..", import.meta.url));
  const proc = Bun.spawn([process.execPath, "--no-env-file", "src/main.ts"], {
    cwd: keeperDir,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", HELIUS_RPC_URL: `http://127.0.0.1:${server.port}/?api-key=FAKE` },
    stdout: "pipe",
    stderr: "pipe",
  });
  try {
    // Until the second pass has started (about 11 s), at most 25 s.
    const until = Date.now() + 25_000;
    while (calls.length < 2 && Date.now() < until) await Bun.sleep(250);
  } finally {
    proc.kill();
    await proc.exited;
    server.stop(true);
  }
  // 0 s to 6 s the first pass, then the 5 s pause, the second from 11 s.
  expect(calls.length).toBe(2);
  expect(calls[0]!.end).not.toBeNull();
  expect(calls[1]!.start).toBeGreaterThanOrEqual(calls[0]!.end!);
  expect(calls[1]!.start - calls[0]!.end!).toBeGreaterThanOrEqual(4_900);
}, 40_000);
