FROM node:24-bookworm-slim AS workspace
WORKDIR /atoms
RUN npm install -g pnpm@10.34.10
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/sandbox-manager/package.json apps/sandbox-manager/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/database/package.json packages/database/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY packages/shared/src packages/shared/src

FROM workspace AS api
COPY packages/database/src packages/database/src
COPY apps/api/src apps/api/src
ENV API_HOST=0.0.0.0 DB_PATH=/data/atoms.sqlite
RUN mkdir /data && chown node /data
USER node
CMD ["node","--import","tsx","apps/api/src/server.ts"]

FROM workspace AS frontend
COPY apps/web/index.html apps/web/vite.config.ts apps/web/
COPY apps/web/src apps/web/src
RUN pnpm build

FROM caddy:2-alpine AS web
COPY docker/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=frontend /atoms/apps/web/dist /srv

FROM workspace AS manager
COPY apps/sandbox-manager/src apps/sandbox-manager/src
CMD ["node","--import","tsx","apps/sandbox-manager/src/server.ts"]

FROM node:24-bookworm-slim AS verifier
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-wqy-zenhei && rm -rf /var/lib/apt/lists/*
ENV CHROMIUM_PATH=/usr/bin/chromium
WORKDIR /atoms
COPY --from=workspace /atoms/node_modules ./node_modules
COPY apps/verifier apps/verifier
USER node
CMD ["node","apps/verifier/server.mjs"]
