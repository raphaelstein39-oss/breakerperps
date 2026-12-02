// RPC configuration for the web app. VITE_RPC_URL is the key-less Helius
// secure URL; Vite bundles it into the client, so it must never hold a key.
// The Vite config must set `envDir: ".."` so the repo-root .env is used.

export type Env = Record<string, string | undefined>;

export function appRpcUrl(env: Env): string {
  const value = env.VITE_RPC_URL?.trim();
  if (!value) {
    throw new Error(
      "VITE_RPC_URL is not set. Copy .env.example to .env in the repo root and fill it in.",
    );
  }
  return value;
}

// In the browser build: appRpcUrl(import.meta.env)
