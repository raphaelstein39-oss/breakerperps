import { expect, test } from "bun:test";
import { keeperRpcUrl } from "../src/env";

test("keeper reads HELIUS_RPC_URL", () => {
  expect(keeperRpcUrl({ HELIUS_RPC_URL: "https://rpc.example/?k=x" })).toBe(
    "https://rpc.example/?k=x",
  );
});

test("keeper fails with a clear message when HELIUS_RPC_URL is missing or empty", () => {
  expect(() => keeperRpcUrl({})).toThrow("HELIUS_RPC_URL is not set");
  expect(() => keeperRpcUrl({ HELIUS_RPC_URL: "  " })).toThrow("HELIUS_RPC_URL is not set");
});

test("keeper does not fall back to the web app's variable", () => {
  expect(() => keeperRpcUrl({ VITE_RPC_URL: "https://public.example" })).toThrow(
    "HELIUS_RPC_URL is not set",
  );
});
