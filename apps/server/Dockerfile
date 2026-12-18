# syntax=docker/dockerfile:1

# Build context is the repository root:
#   docker build -f apps/server/Dockerfile .
# infra/docker-compose.yml already points the context at the repository root.

FROM node:24-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable
WORKDIR /app

COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm --filter @lodgelink/shared build \
 && pnpm --filter @lodgelink/server build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

RUN useradd --system --uid 10001 --create-home lodgelink

# Keep the workspace layout so the @lodgelink/shared symlink inside
# apps/server/node_modules still resolves after the copy.
COPY --from=build --chown=lodgelink:lodgelink /app/node_modules ./node_modules
COPY --from=build --chown=lodgelink:lodgelink /app/package.json ./package.json
COPY --from=build --chown=lodgelink:lodgelink /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=build --chown=lodgelink:lodgelink /app/packages/shared ./packages/shared
COPY --from=build --chown=lodgelink:lodgelink /app/apps/server ./apps/server

WORKDIR /app/apps/server
USER lodgelink

EXPOSE 3000
CMD ["node", "dist/index.js"]
