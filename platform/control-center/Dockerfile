# Linaul Control Center. Build from the repo root:
#   docker build -f platform/control-center/Dockerfile -t linaul-control-center .
FROM node:20-alpine
RUN apk add --no-cache openssl
WORKDIR /app

# Shared types (the module registry) — built first, the Control Center links to it.
COPY packages/shared-types ./packages/shared-types
RUN cd packages/shared-types && npm install --ignore-scripts && npm run build

# Control Center: manifests first for layer caching, then the sources.
COPY platform/control-center/package.json platform/control-center/package-lock.json ./platform/control-center/
RUN cd platform/control-center && npm ci --ignore-scripts && npm cache clean --force
COPY platform/control-center ./platform/control-center
RUN cd platform/control-center && npx prisma generate && npm run build:server && npm run build:web

WORKDIR /app/platform/control-center
ENV NODE_ENV=production PORT=3070
EXPOSE 3070
# Migrations, the idempotent staff seed (never changes passwords), then the server.
CMD ["sh", "-c", "npx prisma migrate deploy && npx ts-node --transpile-only prisma/seed.ts && node dist/server/index.js"]
