# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:22.23.2-bookworm-slim@sha256:d649c27dae7ba0137b3cef5dd75baa422c08dc3d9e3fc0c23dfb172dc3cc6436
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.29.8-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6

FROM ${NODE_IMAGE} AS builder

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /app

RUN npm install --global pnpm@10.15.1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/admin-web/package.json apps/admin-web/package.json
COPY apps/backend/package.json apps/backend/package.json
COPY apps/charger-simulator/package.json apps/charger-simulator/package.json
COPY apps/mobile-driver/package.json apps/mobile-driver/package.json
COPY packages/admin-contracts packages/admin-contracts
COPY packages/database packages/database
COPY packages/design-tokens packages/design-tokens

RUN --mount=type=cache,id=pnpm-admin,target=/pnpm/store pnpm install --frozen-lockfile

COPY apps/admin-web apps/admin-web
RUN pnpm --filter @solis/admin-contracts build \
  && pnpm --filter @solis/design-tokens build \
  && pnpm --filter @solis/admin-web build

FROM ${NGINX_IMAGE} AS runtime

ARG BUILD_DATE="unknown"
ARG VCS_REF="unknown"
ARG VERSION="0.1.0"

LABEL org.opencontainers.image.created=$BUILD_DATE \
  org.opencontainers.image.revision=$VCS_REF \
  org.opencontainers.image.source="https://github.com/RenatoBoranga1/ev-charge-platform" \
  org.opencontainers.image.title="Solis Admin Web" \
  org.opencontainers.image.version=$VERSION

USER root
RUN apk del curl libcurl \
  && apk add --no-cache \
    libcrypto3=3.5.7-r0 \
    libexpat=2.8.2-r0 \
    libssl3=3.5.7-r0 \
    libxml2=2.13.9-r1

COPY apps/admin-web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/admin-web/dist /usr/share/nginx/html

USER 101:101
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=10 \
  CMD wget --quiet --spider http://127.0.0.1:8080/healthz || exit 1
