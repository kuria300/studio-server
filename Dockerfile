# syntax=docker/dockerfile:1

# ── base: Node + the Yarn version pinned in package.json ──────────────────
FROM node:24-alpine AS base
WORKDIR /app
# Yarn's default of 50 parallel downloads overwhelms Docker's bridge network and the
# install dies with "onCancel handler was attached after the promise settled".
ENV YARN_NETWORK_CONCURRENCY=4 \
    YARN_HTTP_TIMEOUT=120000
RUN corepack enable

# ── build: full install, generate the Prisma client, compile TypeScript ───
# CI also runs the test suite from this stage (it has the dev dependencies and test/).
FROM base AS build
COPY package.json yarn.lock .yarnrc.yml ./
RUN yarn install --immutable
COPY . .
RUN yarn prisma generate --config prisma7.config.ts && yarn build

# ── prod-deps: prune to runtime dependencies (no TypeScript, Prisma CLI, tests) ─
# Starts from the build stage so it reuses Yarn's cache instead of downloading again.
FROM build AS prod-deps
RUN yarn workspaces focus --all --production

# ── runtime: small image, non-root, no build tools ───────────────────────
FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    WEB_CONCURRENCY=1
WORKDIR /app

COPY --chown=node:node package.json ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
# package.json maps "#prisma" to ./generated/prisma, so the client sits next to it.
COPY --from=build --chown=node:node /app/generated ./generated
# Only the server: dist also holds the compiled seed script, config and tests.
COPY --from=build --chown=node:node /app/dist/server.js ./dist/server.js
COPY --from=build --chown=node:node /app/dist/src ./dist/src

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Configuration comes from the environment at run time:
# DATABASE_URL, JWT_ACCESS_SECRET, CORS_ORIGIN, TRUST_PROXY (see .env.example).
CMD ["node", "dist/server.js"]
