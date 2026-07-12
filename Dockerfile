FROM node:22-alpine

WORKDIR /app

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

COPY --chown=node:node . .

# The bot never writes to its own image and needs no privileged port, so drop root.
USER node

HEALTHCHECK --interval=10s --timeout=5s --retries=10 --start-period=30s \
    CMD wget -q --spider http://127.0.0.1:${INTERNAL_API_PORT:-4000}/internal/health || exit 1

CMD ["node", "src/index.js"]
