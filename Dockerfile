# MaalDost web: Express API + the built React (Vite) client, one Node process.
# Built by infra/docker-compose.yml (service "web").
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# client -> client/dist (static files), server -> dist/server.mjs (esbuild bundle, node_modules external)
RUN pnpm build

FROM base AS prod-deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000
RUN addgroup -S app && adduser -S app -G app && mkdir -p /app/storage-data && chown app:app /app/storage-data
COPY --from=prod-deps --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/package.json ./package.json
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/client/dist ./client/dist
USER app
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --retries=10 CMD wget -qO- http://127.0.0.1:3000/api/health?live=1 >/dev/null 2>&1 || exit 1
CMD ["node", "--enable-source-maps", "dist/server.mjs"]
