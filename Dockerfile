# syntax=docker/dockerfile:1.7

############
# 1. deps  #  install ALL deps (dev + prod) — reusable layer for builder and migrate
############
FROM node:22-bookworm-slim AS deps
WORKDIR /app
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
COPY .npmrc* ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

############
# 2. builder  #  compile TypeScript, then resolve a prod-only node_modules
############
FROM deps AS builder
COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN pnpm build
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --prod --frozen-lockfile --ignore-scripts \
      --config.node-linker=hoisted \
      --prefer-offline \
      --modules-dir=/app/prod_node_modules \
 && pnpm rebuild bcrypt --dir=/app/prod_node_modules

############
# 3. migrate  #  small image whose only job is `drizzle-kit migrate`
############
FROM node:22-bookworm-slim AS migrate
WORKDIR /app
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY package.json pnpm-lock.yaml drizzle.config.js ./
COPY src/database/schema ./src/database/schema
COPY src/database/migrations ./src/database/migrations
CMD ["pnpm", "db:migrate"]

############
# 4. runner  #  production image
############
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3004
RUN groupadd -r app && useradd -r -g app -d /app -s /usr/sbin/nologin app
COPY --from=builder /app/prod_node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY package.json ./
COPY docker/healthcheck.sh /usr/local/bin/healthcheck
RUN chmod +x /usr/local/bin/healthcheck && chown -R app:app /app
USER app
EXPOSE 3004
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD healthcheck
CMD ["node", "dist/main.js"]
