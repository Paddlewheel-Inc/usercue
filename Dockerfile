# Keep in step with bun-version in .github/workflows and Dockerfile.dev.
ARG BUN_VERSION=1.4.5

FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
RUN bun install --frozen-lockfile

FROM deps AS build
COPY . .
RUN bun run build

FROM build AS app
RUN rm -rf node_modules && bun install --frozen-lockfile --production --filter @usercue/server

FROM oven/bun:${BUN_VERSION} AS runner
WORKDIR /app
ARG APP_VERSION=development
ARG SOURCE_REVISION=unknown
LABEL org.opencontainers.image.version=$APP_VERSION \
      io.usercue.app-version=$APP_VERSION \
      org.opencontainers.image.revision=$SOURCE_REVISION \
      org.opencontainers.image.source="https://github.com/Paddlewheel-Inc/usercue" \
      org.opencontainers.image.description="Open-source feedback boards, a public roadmap, and a changelog that talks back to the people who asked."
ENV USERCUE_REVISION=$SOURCE_REVISION
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
COPY --from=app /app .
RUN if [ "$APP_VERSION" != development ]; then bun -e 'if (require("./package.json").version !== process.argv[1]) process.exit(1)' "$APP_VERSION"; fi
RUN mkdir -p /data
EXPOSE 3000
VOLUME ["/data"]
CMD ["bun", "run", "start"]
