import { expect, test } from "bun:test";
import { appRpcUrl } from "../src/env";

test("app reads VITE_RPC_URL", () => {
  expect(appRpcUrl({ VITE_RPC_URL: "https://secure.example" })).toBe("https://secure.example");
});

test("app fails with a clear message when VITE_RPC_URL is missing or empty", () => {
  expect(() => appRpcUrl({})).toThrow("VITE_RPC_URL is not set");
  expect(() => appRpcUrl({ VITE_RPC_URL: "" })).toThrow("VITE_RPC_URL is not set");
});

test("app never falls back to the keeper's keyed URL", () => {
  expect(() => appRpcUrl({ HELIUS_RPC_URL: "https://rpc.example/?api-key=x" })).toThrow(
    "VITE_RPC_URL is not set",
  );
});
