# The Trader API as one container. Build from the repo root:
#   docker build -f deploy/oracle/Dockerfile -t trader-api:<sha> .
# The lock file is the npm workspace's, at the root. No key in the image:
# they come from /opt/trader/trader.env at run time.
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/

FROM deps AS build
RUN npm ci --workspace backend --include=dev --no-audit --no-fund
COPY backend/tsconfig.json backend/tsconfig.build.json backend/nest-cli.json backend/
COPY backend/src backend/src
RUN npm run build --workspace backend

FROM deps
ENV NODE_ENV=production PORT=3000
RUN npm ci --workspace backend --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/backend/dist backend/dist
WORKDIR /app/backend
USER node
EXPOSE 3000
# /health/ping never touches the database, so this check does not keep Neon awake.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health/ping').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["sh", "-c", "node dist/database/migrate.js && exec node dist/main"]
