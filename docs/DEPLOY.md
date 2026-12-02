# Deploying the web app

Cloudflare builds the app from GitHub (`main`) and serves it at
https://breakerperps.com.

| Setting | Value |
| --- | --- |
| Root directory | repository root |
| Install command | `bun install` |
| Build command | `bun run --cwd app build` |
| App folder | `app` |
| Output folder | `app/dist` |
| Build variable | `VITE_RPC_URL` (the only one) |

`VITE_RPC_URL` is a key-less RPC URL (the Helius secure URL). It ends up in
the public bundle, so it must never be the keyed URL. The build reads
nothing else from the environment.

Submodules are not needed for the app build.

The app is static: no server code, no wallet keys, no transactions on the
build side. Signing happens in the user's wallet.
