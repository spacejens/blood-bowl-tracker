FROM node:26.15.1-alpine3.25 AS builder
WORKDIR /build

RUN npm install -g corepack && corepack enable

# Copy manifests first for layer caching
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
# Installs the pnpm version that package.json's packageManager names
RUN corepack install
COPY apps/discord-bot/package.json apps/discord-bot/
COPY packages/api-client/package.json packages/api-client/
COPY packages/api-contract/package.json packages/api-contract/
COPY packages/api-server/package.json packages/api-server/
COPY packages/db/package.json packages/db/
COPY packages/discord-bot-usage/package.json packages/discord-bot-usage/
COPY packages/discord-client/package.json packages/discord-client/
COPY packages/domain-enums/package.json packages/domain-enums/
COPY packages/game-data/package.json packages/game-data/
COPY packages/game-data-queries/package.json packages/game-data-queries/
COPY packages/game-events/package.json packages/game-events/
COPY packages/game-rules/package.json packages/game-rules/
COPY packages/import/package.json packages/import/
COPY packages/import-shared/package.json packages/import-shared/
COPY packages/import-tp-server/package.json packages/import-tp-server/
COPY packages/logging/package.json packages/logging/
COPY packages/parse-tp/package.json packages/parse-tp/
COPY packages/parse-tp-feed/package.json packages/parse-tp-feed/
COPY packages/scrape-tp/package.json packages/scrape-tp/
COPY packages/tp-paths/package.json packages/tp-paths/
COPY tools/import-bbl/package.json tools/import-bbl/

RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build


FROM node:26.15.1-alpine3.25
WORKDIR /app

RUN npm install -g corepack && corepack enable

# Copy manifests and install only production deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
# Installs the pnpm version that package.json's packageManager names
RUN corepack install
COPY apps/discord-bot/package.json apps/discord-bot/
COPY packages/api-client/package.json packages/api-client/
COPY packages/api-contract/package.json packages/api-contract/
COPY packages/api-server/package.json packages/api-server/
COPY packages/db/package.json packages/db/
COPY packages/discord-bot-usage/package.json packages/discord-bot-usage/
COPY packages/discord-client/package.json packages/discord-client/
COPY packages/domain-enums/package.json packages/domain-enums/
COPY packages/game-data/package.json packages/game-data/
COPY packages/game-data-queries/package.json packages/game-data-queries/
COPY packages/game-events/package.json packages/game-events/
COPY packages/game-rules/package.json packages/game-rules/
COPY packages/import/package.json packages/import/
COPY packages/import-shared/package.json packages/import-shared/
COPY packages/import-tp-server/package.json packages/import-tp-server/
COPY packages/logging/package.json packages/logging/
COPY packages/parse-tp/package.json packages/parse-tp/
COPY packages/parse-tp-feed/package.json packages/parse-tp-feed/
COPY packages/scrape-tp/package.json packages/scrape-tp/
COPY packages/tp-paths/package.json packages/tp-paths/
COPY tools/import-bbl/package.json tools/import-bbl/

RUN pnpm install --frozen-lockfile --prod

# Copy compiled output for the discord-bot and its workspace dependencies
COPY --from=builder /build/apps/discord-bot/dist ./apps/discord-bot/dist
COPY --from=builder /build/packages/api-contract/dist ./packages/api-contract/dist
COPY --from=builder /build/packages/api-server/dist ./packages/api-server/dist
COPY --from=builder /build/packages/db/dist ./packages/db/dist
COPY --from=builder /build/packages/db/migrations ./packages/db/migrations
COPY --from=builder /build/packages/discord-bot-usage/dist ./packages/discord-bot-usage/dist
COPY --from=builder /build/packages/discord-client/dist ./packages/discord-client/dist
COPY --from=builder /build/packages/domain-enums/dist ./packages/domain-enums/dist
COPY --from=builder /build/packages/game-data/dist ./packages/game-data/dist
COPY --from=builder /build/packages/game-data-queries/dist ./packages/game-data-queries/dist
COPY --from=builder /build/packages/game-events/dist ./packages/game-events/dist
COPY --from=builder /build/packages/game-rules/dist ./packages/game-rules/dist
COPY --from=builder /build/packages/import-shared/dist ./packages/import-shared/dist
COPY --from=builder /build/packages/import-tp-server/dist ./packages/import-tp-server/dist
COPY --from=builder /build/packages/logging/dist ./packages/logging/dist
COPY --from=builder /build/packages/parse-tp/dist ./packages/parse-tp/dist
COPY --from=builder /build/packages/parse-tp-feed/dist ./packages/parse-tp-feed/dist
COPY --from=builder /build/packages/scrape-tp/dist ./packages/scrape-tp/dist
COPY --from=builder /build/packages/tp-paths/dist ./packages/tp-paths/dist

# Identity of the code in this image, surfaced in the bot's startup message.
# `.dockerignore` excludes `.git`, so this cannot be discovered at runtime
# inside the container — it has to be passed in at build time. All default to
# empty; DeploymentInfoService omits an empty field rather than failing.
# GIT_COMMIT_MESSAGE is the raw, possibly multi-line message; the service
# picks the single line to display, using GIT_IS_MERGE_COMMIT ("true"/"false")
# to tell a merge commit's unhelpful subject from its body.
# GIT_COMMIT_TIMESTAMP is the ISO-8601 committer date, which the service
# renders in UTC.
ARG GIT_SHA=""
ARG GIT_BRANCH=""
ARG GIT_COMMIT_MESSAGE=""
ARG GIT_COMMIT_TIMESTAMP=""
ARG GIT_IS_MERGE_COMMIT=""
ENV GIT_SHA=$GIT_SHA
ENV GIT_BRANCH=$GIT_BRANCH
ENV GIT_COMMIT_MESSAGE=$GIT_COMMIT_MESSAGE
ENV GIT_COMMIT_TIMESTAMP=$GIT_COMMIT_TIMESTAMP
ENV GIT_IS_MERGE_COMMIT=$GIT_IS_MERGE_COMMIT

ENV NODE_ENV=production
EXPOSE 3000

# Run the bot as the unprivileged `node` user (uid 1000) that the base image
# ships, not as root. Everything above was installed and copied as root and is
# world-readable, so the bot can read what it needs but cannot modify its own
# code, dependencies or migrations. The bot writes nothing to the filesystem at
# runtime; a future feature that needs a writable path must create and chown
# it deliberately above this line.
USER node

CMD ["node", "apps/discord-bot/dist/main"]
