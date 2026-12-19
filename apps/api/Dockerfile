# syntax=docker/dockerfile:1

# API image (part 16, AC-16.1). Built from the repository root:
#   docker build -f apps/api/Dockerfile -t rastreio-api .

FROM node:26-alpine AS build

WORKDIR /repo

# Node 26 no longer ships Corepack, so install pnpm at the version pinned in package.json.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN npm install --global "pnpm@$(node -p "require('./package.json').packageManager.replace(/^pnpm@/, '')")"

RUN pnpm install --frozen-lockfile --ignore-scripts --filter @rastreio/api...

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

# Compile the shared package the API imports, then the API, then deploy only the API with its
# production dependencies (shared included) to /out. `--no-optional` drops the optional peers the
# shared lockfile resolves for drizzle-orm (expo-sqlite, React Native): without it the image is ~1 GB.
RUN pnpm --filter @rastreio/shared build \
  && pnpm --filter @rastreio/api build \
  && pnpm deploy --filter @rastreio/api --prod --no-optional /out

FROM node:26-alpine AS runtime

ENV NODE_ENV=production

WORKDIR /app

# Root-owned: the `node` user only reads its code and can never rewrite it. Nothing at runtime
# writes under /app (receipt local storage is refused in production).
COPY --from=build /out ./
COPY --from=build /repo/apps/api/drizzle ./drizzle

USER node

EXPOSE 3000

CMD ["node", "dist/main.js"]
