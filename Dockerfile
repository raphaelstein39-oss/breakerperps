# Breaker keeper on Fly.io (H40). Builds the unchanged keeper from
# packages/keeper/src and the packages/core/src files it imports.
#
# Bun 1.4.5: the version docs/SETUP.md (line 15) records for this repo.
# Only the workspace manifests, the lockfile and the two source folders are
# copied; .dockerignore lets nothing else into the build context.
FROM oven/bun:1.4.5

WORKDIR /app

# The root bun.lock covers the workspaces app, packages/core and
# packages/keeper, so all three manifests must be present for
# --frozen-lockfile. --production leaves out dev dependencies (vite,
# typescript, @types/bun); app's source is not copied.
COPY package.json bun.lock ./
COPY app/package.json app/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/keeper/package.json packages/keeper/package.json
RUN bun install --frozen-lockfile --production

COPY packages/core/src packages/core/src
COPY packages/keeper/src packages/keeper/src

# Folder for the keypair file Fly writes from [[files]] (fly.toml). Created
# here because the Fly docs do not say whether Fly creates a missing parent
# folder. Empty in the image; the dry run never reads it.
RUN mkdir -p /keeper-secrets && chmod 700 /keeper-secrets

WORKDIR /app/packages/keeper

# Dry run by default. fly.toml [processes] sets the command on Fly; this is
# the same command for a local `docker run`. No .env is read (--no-env-file):
# HELIUS_RPC_URL and KEEPER_KEYPAIR_PATH come from the environment.
CMD ["bun", "--no-env-file", "run", "src/main.ts"]
