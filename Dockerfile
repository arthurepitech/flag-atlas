# Flag Atlas: the browser bundle is built in a first stage, the runtime image only holds the
# server, the data and the built files. Node runs the TypeScript sources directly.
FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/build-client.ts scripts/
COPY shared shared
COPY client client
COPY public public
RUN node scripts/build-client.ts

FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4
ENV NODE_ENV=production PORT=3000 STATE_DIRECTORY=/state LOG_LEVEL=info
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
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
