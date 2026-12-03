import { expect, test } from "bun:test";
import { createLogger, redact } from "../src/log";
import { parseMode } from "../src/mode";
import { start } from "../src/start";

const URL = "https://mainnet.helius-rpc.com/?api-key=SECRET-KEY-123";

test("default mode is dry run; --once is a single pass", () => {
  expect(parseMode([], {})).toEqual({ send: false, once: false });
  expect(parseMode(["--once"], {})).toEqual({ send: false, once: true });
});

test("send mode needs both --send and KEEPER_KEYPAIR_PATH", () => {
  expect(parseMode(["--send"], { KEEPER_KEYPAIR_PATH: "/k.json" })).toEqual({ send: true, once: false, keypairPath: "/k.json" });
  expect(() => parseMode(["--send"], {})).toThrow("Refusing to start in send mode: KEEPER_KEYPAIR_PATH is not set");
  expect(() => parseMode(["--send"], { KEEPER_KEYPAIR_PATH: "  " })).toThrow("KEEPER_KEYPAIR_PATH is not set");
  // A keypair path alone does not switch to sending.
  expect(parseMode([], { KEEPER_KEYPAIR_PATH: "/k.json" })).toEqual({ send: false, once: false });
  expect(() => parseMode(["--sned"], {})).toThrow("Unknown argument");
});

test("the RPC URL never appears in a log line, also not inside an error message", () => {
  const lines: string[] = [];
  const log = createLogger([URL], (l) => lines.push(l), () => new Date(0));
  log.info("rpc error", { error: `fetch to ${URL} failed`, also: "https://other.example/?api-key=OTHER" });
  expect(lines.length).toBe(1);
  expect(lines[0]).not.toContain("SECRET-KEY-123");
  expect(lines[0]).not.toContain("OTHER");
  expect(lines[0]).toContain("<rpc-url>");
  expect(JSON.parse(lines[0]!)).toMatchObject({ time: "1970-01-01T00:00:00.000Z", event: "rpc error" });
  expect(redact("key api-key=abc&x=1", [])).toBe("key api-key=<redacted>&x=1");
});

test("dry run never opens the keypair file, even when KEEPER_KEYPAIR_PATH is set", async () => {
  let opened = 0;
  const lines: string[] = [];
  const s = await start(["--once"], { HELIUS_RPC_URL: URL, KEEPER_KEYPAIR_PATH: "/k.json" }, {
    readFile: async () => {
      opened++;
      return "[]";
    },
    write: (l) => lines.push(l),
  });
  expect(opened).toBe(0);
  expect(s.signer).toBeNull();
  expect(lines.join("\n")).toContain("dry run");
  expect(lines.join("\n")).not.toContain("SECRET-KEY-123");
});

test("send mode refuses to start without HELIUS_RPC_URL or keypair, and opens the keypair only in send mode", async () => {
  const read: string[] = [];
  const deps = { readFile: async (p: string) => (read.push(p), JSON.stringify(Array.from({ length: 64 }, (_, i) => i + 1))), write: () => undefined };
  await expect(start(["--send"], { HELIUS_RPC_URL: URL }, deps)).rejects.toThrow("KEEPER_KEYPAIR_PATH is not set");
  await expect(start(["--send"], { KEEPER_KEYPAIR_PATH: "/k.json" }, deps)).rejects.toThrow("HELIUS_RPC_URL is not set");
  expect(read).toEqual([]);
  // 64 bytes that are not a valid keypair (public half does not match): refused, not used.
  await expect(start(["--send"], { HELIUS_RPC_URL: URL, KEEPER_KEYPAIR_PATH: "/k.json" }, deps)).rejects.toThrow();
  expect(read).toEqual(["/k.json"]);
});
