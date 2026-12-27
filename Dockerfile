# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
WORKDIR /app
ENV YARN_NETWORK_CONCURRENCY=4 \
    YARN_HTTP_TIMEOUT=120000
RUN corepack enable

FROM base AS build
COPY package.json yarn.lock .yarnrc.yml ./
RUN yarn install --immutable
COPY . .
RUN yarn prisma generate --config prisma7.config.ts && yarn build

FROM build AS prod-deps
RUN yarn workspaces focus --all --production

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    WEB_CONCURRENCY=1
WORKDIR /app

COPY --chown=node:node package.json ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/generated ./generated
COPY --from=build --chown=node:node /app/dist/server.js ./dist/server.js
COPY --from=build --chown=node:node /app/dist/src ./dist/src

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
