// One getSlot call per RPC variable. Prints only whether it worked: never the
// URL, the response body or an error message, because those can contain the key.
//
//   bun run check-rpc        (from packages/keeper/, reads ../../.env)

import { requireEnv } from "./env";

type Outcome = "ok" | string;

async function getSlot(url: string): Promise<Outcome> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot" }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return "failed (no response)";
  }
  if (!response.ok) return `failed (HTTP ${response.status})`;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return "failed (response is not JSON)";
  }
  const result = (body as { result?: unknown }).result;
  if (typeof result === "number" && Number.isInteger(result) && result > 0) return "ok";
  const code = (body as { error?: { code?: unknown } }).error?.code;
  return typeof code === "number" ? `failed (RPC error ${code})` : "failed (no slot in response)";
}

let allOk = true;
for (const name of ["HELIUS_RPC_URL", "VITE_RPC_URL"]) {
  let url: string;
  try {
    url = requireEnv(process.env, name);
  } catch (error) {
    console.log(`${name}: ${(error as Error).message}`);
    allOk = false;
    continue;
  }
  const outcome = await getSlot(url);
  console.log(`${name}: getSlot ${outcome}`);
  if (outcome !== "ok") allOk = false;
}
process.exit(allOk ? 0 : 1);
