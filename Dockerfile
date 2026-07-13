FROM node:26-alpine

WORKDIR /app

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

# yt-dlp (musl build for alpine). Pinned version for reproducible builds; bump in lockstep with
# upstream. The scheduler in src/services/socials.js probes `yt-dlp --version` at boot, so a
# missing or non-executable binary disables the socials feature with a clear log line.
ARG YTDLP_VERSION=2026.07.04
RUN apk add --no-cache ca-certificates wget \
    && wget -qO /usr/local/bin/yt-dlp \
       https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp_musllinux \
    && chmod +x /usr/local/bin/yt-dlp

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

COPY --chown=node:node . .

# The bot never writes to its own image and needs no privileged port, so drop root.
USER node

HEALTHCHECK --interval=10s --timeout=5s --retries=10 --start-period=30s \
    CMD wget -q --spider http://127.0.0.1:${INTERNAL_API_PORT:-4000}/internal/health || exit 1

CMD ["node", "src/index.js"]
