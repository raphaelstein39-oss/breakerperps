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

## Bun version

Local builds and the clean-clone check (3 December) used bun 1.4.5.
`bun.lock` is the text lockfile, which needs bun 1.2 or later. Not yet
checked: which bun Cloudflare's build image installs. If it is older, the
build needs `BUN_VERSION`, which would be a second build variable; that is
the owner's call.
