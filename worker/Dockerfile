FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    git curl jq python3 python3-pip ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY opengravity-worker.mjs /app/opengravity-worker.mjs

ENV WORKER_WORKSPACE=/tmp/opengravity-worker
CMD ["node", "/app/opengravity-worker.mjs"]
