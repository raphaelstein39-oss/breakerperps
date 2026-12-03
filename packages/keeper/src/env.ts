// RPC configuration for the keeper. The URL contains the Helius API key, so it
// comes only from the environment and is never logged.

export type Env = Record<string, string | undefined>;

export function requireEnv(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env in the repo root and fill it in.`,
    );
  }
  return value;
}

export function keeperRpcUrl(env: Env = process.env): string {
  return requireEnv(env, "HELIUS_RPC_URL");
}
