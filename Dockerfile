# Flag Atlas: the browser bundle is built in a first stage, the runtime image only holds the
# server, the data and the built files. Node runs the TypeScript sources directly.
FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/build-client.ts scripts/assets.ts scripts/
COPY shared shared
COPY client client
COPY public public
RUN node scripts/build-client.ts

FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c
# Security fixes published after the pinned base image are applied here; the image scan in CI
# checks the result, and Dependabot moves the pin when the official image is rebuilt.
# hadolint ignore=DL3017
RUN apk upgrade --no-cache
ENV NODE_ENV=production PORT=3000 STATE_DIRECTORY=/state LOG_LEVEL=info
WORKDIR /app
COPY package.json package-lock.json ./
# The server's dependencies, then no package manager left: npm, npx, corepack and yarn are removed,
# and with them the libraries they bundle, which the server never runs.
RUN npm ci --omit=dev --no-audit --no-fund \
    && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
       /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY server.ts ./
COPY shared shared
COPY src src
COPY data data
COPY --from=build /app/public public
# The image's node user, by number so that a non root policy can check it.
USER 1000:1000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD ["wget", "-qO", "/dev/null", "http://127.0.0.1:3000/healthz"]
CMD ["node", "server.ts"]
