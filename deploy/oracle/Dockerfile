# The Trader API as one container. Build from the repo root:
#   docker build -f deploy/oracle/Dockerfile -t trader-api:<sha> .
# No key in the image: they come from /opt/trader/trader.env at run time.
FROM node:22-slim AS build
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY backend/tsconfig.json backend/tsconfig.build.json backend/nest-cli.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY backend/package.json ./
USER node
EXPOSE 3000
# /health/ping never touches the database, so this check does not keep Neon awake.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health/ping').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["sh", "-c", "node dist/database/migrate.js && exec node dist/main"]
