FROM node:22-bookworm-slim AS base
RUN corepack enable
WORKDIR /app

FROM base AS runtime
ENV NODE_ENV=production
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build
# Chromium enables ACCESS_PATCH_RENDER=1 (Playwright + axe-core scans).
RUN pnpm --filter @accesspatch/scanner exec playwright install --with-deps chromium
EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]
