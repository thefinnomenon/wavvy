FROM node:22-alpine AS build

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
COPY tsconfig.json ./
COPY lib ./lib
COPY server ./server
RUN npx prisma generate
RUN npx esbuild server/worker/cli.ts \
  --bundle \
  --platform=node \
  --format=cjs \
  --target=node22 \
  --outfile=dist/worker.cjs \
  --external:@prisma/client \
  --external:.prisma/client
RUN mkdir -p worker-node-modules/@prisma/client/runtime worker-node-modules/.prisma \
  && cp \
    node_modules/@prisma/client/default.js \
    node_modules/@prisma/client/index.js \
    node_modules/@prisma/client/package.json \
    worker-node-modules/@prisma/client/ \
  && cp node_modules/@prisma/client/runtime/library.js worker-node-modules/@prisma/client/runtime/library.js \
  && cp -R node_modules/.prisma/client worker-node-modules/.prisma/client \
  && find worker-node-modules/.prisma/client -maxdepth 1 -type f \( \
    -name "*.d.ts" -o \
    -name "edge.js" -o \
    -name "index-browser.js" -o \
    -name "query_engine_bg.*" -o \
    -name "query_engine_bg.wasm" -o \
    -name "wasm*" \
  \) -delete

FROM node:22-alpine

ENV NODE_ENV=production
ENV WAVVY_WORKER=1
ENV NPM_CONFIG_UPDATE_NOTIFIER=false

RUN apk add --no-cache ca-certificates ffmpeg openssl python3 py3-pip \
  && python3 -m venv /opt/yt-dlp \
  && /opt/yt-dlp/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/yt-dlp/bin/pip install --no-cache-dir --pre "yt-dlp[default,curl-cffi]" \
  && ln -s /opt/yt-dlp/bin/yt-dlp /usr/local/bin/yt-dlp

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
COPY --from=build /app/dist ./dist
COPY --from=build /app/worker-node-modules ./node_modules

CMD ["node", "dist/worker.cjs", "--next"]
