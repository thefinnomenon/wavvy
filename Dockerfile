FROM node:22-bookworm-slim AS prisma

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
RUN npx prisma generate

FROM node:22-bookworm-slim AS deps

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV WAVVY_WORKER=1
ENV NPM_CONFIG_UPDATE_NOTIFIER=false

ARG TARGETARCH

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
  && case "$TARGETARCH" in \
    amd64) YT_DLP_BINARY="yt-dlp_linux" ;; \
    arm64) YT_DLP_BINARY="yt-dlp_linux_aarch64" ;; \
    *) echo "Unsupported architecture: $TARGETARCH" && exit 1 ;; \
  esac \
  && curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YT_DLP_BINARY}" -o /usr/local/bin/yt-dlp \
  && chmod 0755 /usr/local/bin/yt-dlp \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
COPY tsconfig.json ./
COPY prisma ./prisma
COPY lib ./lib
COPY server ./server
COPY --from=deps /app/node_modules ./node_modules
COPY --from=prisma /app/node_modules/.prisma ./node_modules/.prisma

CMD ["npm", "run", "worker:next"]
