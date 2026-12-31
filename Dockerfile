# syntax=docker/dockerfile:1.7
# Um Dockerfile para todos os serviços do Plugway. O docker-compose.yml escolhe o serviço pelo `target`:
#   web · api · mcp · runner · gateway

ARG NODE_IMAGE=node:24-bookworm-slim

# ---------------------------------------------------------------- base
FROM ${NODE_IMAGE} AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /repo

# ---------------------------------------------------------------- deps (com dev, para build)
FROM base AS deps
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
# Busca por sentido usa onnxruntime só em CPU: não baixar os binários CUDA.
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/mcp/package.json apps/mcp/
COPY apps/runner/package.json apps/runner/
COPY apps/web/package.json apps/web/
RUN npm ci --include=dev --no-audit --no-fund

# ---------------------------------------------------------------- build
FROM deps AS build
COPY . .
RUN npx -w @plugway/core prisma generate && npm run build

# ---------------------------------------------------------------- prod-deps (sem dev)
FROM deps AS prod-deps
RUN npm prune --omit=dev --no-audit --no-fund
COPY packages/core/prisma packages/core/prisma
RUN npx -w @plugway/core prisma generate

# ---------------------------------------------------------------- runtime comum dos serviços Node
FROM base AS node-runtime
ENV NODE_ENV=production
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=build /repo/package.json ./
COPY --from=build /repo/packages/shared/package.json packages/shared/
COPY --from=build /repo/packages/shared/dist packages/shared/dist
COPY --from=build /repo/packages/core/package.json packages/core/
COPY --from=build /repo/packages/core/dist packages/core/dist
COPY --from=build /repo/packages/core/prisma packages/core/prisma
RUN install -d -m 0700 -o node -g node /var/lib/plugway/skills

# ---------------------------------------------------------------- api
FROM node-runtime AS api
COPY --from=build /repo/apps/api/package.json apps/api/
COPY --from=build /repo/apps/api/dist apps/api/dist
# OC-00/Q31: relatório somente leitura dos modos OAuth (node scripts/oauth-probe-report.mjs).
COPY --from=build /repo/scripts/oauth-probe-report.mjs apps/api/scripts/oauth-probe-report.mjs
WORKDIR /repo/apps/api
USER node
EXPOSE 3001
CMD ["sh", "-c", "npx prisma migrate deploy --schema ../../packages/core/prisma/schema.prisma && exec node dist/main.js"]

# ---------------------------------------------------------------- mcp
FROM node-runtime AS mcp
COPY --from=build /repo/apps/mcp/package.json apps/mcp/
COPY --from=build /repo/apps/mcp/dist apps/mcp/dist
# Cache do modelo de busca por sentido (baixado no primeiro boot, guardado em volume).
RUN mkdir -p /models && chown node:node /models
ENV MODEL_CACHE_DIR=/models
WORKDIR /repo/apps/mcp
USER node
EXPOSE 3002
CMD ["node", "dist/main.js"]

# ---------------------------------------------------------------- nsjail (compilado do fonte; não há pacote no Debian)
FROM ${NODE_IMAGE} AS nsjail-build
ARG NSJAIL_REF=3.6
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      autoconf bison flex gcc g++ git libprotobuf-dev libnl-route-3-dev libtool make pkg-config protobuf-compiler ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch ${NSJAIL_REF} https://github.com/google/nsjail.git /src/nsjail \
 && make -C /src/nsjail -j"$(nproc)" \
 && cp /src/nsjail/nsjail /usr/local/bin/nsjail

# ---------------------------------------------------------------- pasta (rede de cada processo; a versão do bookworm é de 2023)
FROM ${NODE_IMAGE} AS passt-build
ARG PASST_REF=2026_12_23.4f22a85
ARG PASST_COMMIT=4f22a85ab0d9559f92943775f746329f5b919867
RUN apt-get update \
 && apt-get install -y --no-install-recommends gcc git libc6-dev make ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch ${PASST_REF} https://passt.top/passt /src/passt \
 && test "$(git -C /src/passt rev-parse HEAD)" = "${PASST_COMMIT}" \
 && make -C /src/passt passt

# ---------------------------------------------------------------- runner
FROM node-runtime AS runner
ARG UV_VERSION=0.6.14
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      iptables libprotobuf32 libnl-route-3-200 python3 python3-venv git \
 && rm -rf /var/lib/apt/lists/*
COPY --from=nsjail-build /usr/local/bin/nsjail /usr/local/bin/nsjail
# O nome do executável escolhe o modo de rede por namespace.
COPY --from=passt-build /src/passt/passt /usr/local/libexec/passt/pasta
COPY --from=ghcr.io/astral-sh/uv:0.6.14 /uv /uvx /usr/local/bin/
COPY --from=build /repo/apps/runner/package.json apps/runner/
COPY --from=build /repo/apps/runner/dist apps/runner/dist
COPY --chmod=755 apps/runner/entrypoint.sh /usr/local/bin/runner-entrypoint
RUN mkdir -p /var/lib/plugway/inst /usr/local/libexec/plugway && chmod 711 /var/lib/plugway/inst \
 && ln -s /usr/local/bin/runner-entrypoint /usr/local/libexec/plugway/pasta
WORKDIR /repo/apps/runner
# Roda como root: precisa criar namespaces, mapear uids e aplicar iptables.
# Os processos de MCP rodam sem privilégio dentro do nsjail (uids 20000-29999).
EXPOSE 3003
ENTRYPOINT ["runner-entrypoint"]
CMD ["node", "dist/main.js"]

# ---------------------------------------------------------------- web (Next standalone)
FROM base AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static apps/web/.next/static
COPY --from=build /repo/apps/web/public apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# ---------------------------------------------------------------- gateway
FROM caddy:2.8.4-alpine AS gateway
COPY deploy/Caddyfile /etc/caddy/Caddyfile
EXPOSE 80
