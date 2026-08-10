# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:22.23.2-bookworm-slim@sha256:d649c27dae7ba0137b3cef5dd75baa422c08dc3d9e3fc0c23dfb172dc3cc6436

FROM ${NODE_IMAGE} AS build

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /app

RUN apt-get update && apt-get install --yes --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/* \
  && npm install --global pnpm@10.15.1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/admin-web/package.json apps/admin-web/package.json
COPY apps/backend/package.json apps/backend/package.json
COPY apps/charger-simulator/package.json apps/charger-simulator/package.json
COPY apps/mobile-driver/package.json apps/mobile-driver/package.json
COPY packages/admin-contracts packages/admin-contracts
COPY packages/database packages/database
COPY packages/design-tokens packages/design-tokens

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm install --frozen-lockfile && pnpm rebuild argon2

COPY apps/backend apps/backend
COPY apps/charger-simulator apps/charger-simulator

RUN pnpm --filter @solis/admin-contracts build \
  && pnpm --filter @solis/design-tokens build \
  && pnpm --filter @solis/database build \
  && pnpm --filter @solis/backend build \
  && pnpm --filter @solis/charger-simulator build \
  && pnpm --filter @solis/backend deploy --prod --legacy /opt/solis/backend \
  && source_prisma_client="$(find /app/node_modules/.pnpm -maxdepth 1 -type d -name '@prisma+client@*' -print -quit)" \
  && deployed_prisma_client="$(find /opt/solis/backend/node_modules/.pnpm -maxdepth 1 -type d -name '@prisma+client@*' -print -quit)" \
  && test -n "$source_prisma_client" \
  && test -n "$deployed_prisma_client" \
  && mkdir -p "$deployed_prisma_client/node_modules/.prisma" \
  && cp -a "$source_prisma_client/node_modules/.prisma/client" "$deployed_prisma_client/node_modules/.prisma/" \
  && rm -rf /opt/solis/backend/src /opt/solis/backend/test \
    /opt/solis/backend/coverage /opt/solis/backend/.turbo

FROM build AS migrations

ENV NODE_ENV=production
USER node
CMD ["pnpm", "--filter", "@solis/database", "migrate:deploy"]

FROM ${NODE_IMAGE} AS runtime

ARG BUILD_DATE="unknown"
ARG VCS_REF="unknown"
ARG VERSION="0.1.0"

LABEL org.opencontainers.image.created=$BUILD_DATE \
  org.opencontainers.image.revision=$VCS_REF \
  org.opencontainers.image.source="https://github.com/RenatoBoranga1/ev-charge-platform" \
  org.opencontainers.image.title="Solis Plataformas" \
  org.opencontainers.image.version=$VERSION

ENV NODE_ENV=production
WORKDIR /app

RUN apt-get update && apt-get install --yes --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/* \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack

FROM runtime AS simulator

COPY --from=build --chown=node:node /app/apps/charger-simulator/dist ./dist
USER node
EXPOSE 8100
HEALTHCHECK --interval=10s --timeout=3s --retries=10 \
  CMD node -e "fetch('http://127.0.0.1:8100/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]

FROM runtime AS backend

COPY --from=build --chown=node:node /opt/solis/backend ./
RUN mkdir -p /app/.local/reports && chown -R node:node /app/.local
USER node
EXPOSE 8000 9000 9100
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=20 \
  CMD node -e "fetch('http://127.0.0.1:8000/health/ready').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
