FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY database /app/database
RUN ln -s /app/backend/node_modules /app/node_modules && ./node_modules/.bin/prisma generate --schema ../database/prisma/schema.prisma
COPY backend/ ./
FROM base AS build
RUN npm run build
FROM build AS runtime
ENV NODE_ENV=production
RUN mkdir -p /app/storage/uploads && chown -R node:node /app/storage
USER node
EXPOSE 3000
CMD ["node","dist/main.js"]

