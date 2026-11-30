# Plush for self-hosting (deploy/selfhost/README.md). Built by .github/workflows/images.yml and pushed to ghcr.io.
# One installation = one team, sign-in with local accounts (server/selfhost.ts). Open source (AGPL-3.0), no key needed.

FROM debian:bookworm-slim AS whisper
ARG WHISPER_VERSION=v1.9.6
RUN apt-get update && apt-get install -y --no-install-recommends git build-essential cmake ca-certificates && rm -rf /var/lib/apt/lists/*
# GGML_NATIVE=OFF: runs on any CPU of this architecture, not just the one on the build machine.
RUN git clone -q --depth 1 --branch "$WHISPER_VERSION" https://github.com/ggml-org/whisper.cpp /src \
 && cmake -S /src -B /src/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF >/dev/null \
 && cmake --build /src/build -j"$(nproc)" --target whisper-cli >/dev/null \
 && install -m 755 /src/build/bin/whisper-cli /whisper-cli

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# No VITE_SUPABASE_*: the UI signs in against this server (window.__TW_AUTH, web/src/auth.ts).
# The server goes into the image bundled and minified (one file, no comments or tests); packages stay in node_modules.
RUN npx vite build \
 && npx esbuild server/index.ts scripts/passwort.ts --bundle --platform=node --format=esm --target=node24 --packages=external \
      --minify --keep-names --legal-comments=none --entry-names=[name] --outdir=dist-server --log-level=warning \
 && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends bubblewrap socat ffmpeg git curl ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
COPY --from=docker:28-cli /usr/local/bin/docker /usr/local/bin/docker
# Compose plugin: one-click update starts a helper container from this image that runs docker compose (server/update.ts).
COPY --from=docker:28-cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
COPY --from=whisper /whisper-cli /opt/whisper/bin/whisper-cli
# cosign: server/update.ts checks the signature of a new image before installing it (same version as in images.yml).
ARG TARGETARCH
ARG COSIGN_VERSION=v3.1.4
RUN case "$TARGETARCH" in \
      amd64) sum=424e2c97d0b45fd7a6b608a87f090f35633f4c23ece5f092d48bba11aaf4bbfa ;; \
      arm64) sum=ade83b7aac62e131cacfe96d958948b2150cc9efec46a570a2649b8e27dedad2 ;; \
      *) echo "cosign: unbekannte Architektur $TARGETARCH" >&2; exit 1 ;; \
    esac \
 && curl -fsSL --retry 3 -o /usr/local/bin/cosign "https://github.com/sigstore/cosign/releases/download/$COSIGN_VERSION/cosign-linux-$TARGETARCH" \
 && echo "$sum  /usr/local/bin/cosign" | sha256sum -c - \
 && chmod 755 /usr/local/bin/cosign
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/dist-server ./dist
COPY package.json ./
RUN npm pkg set scripts.passwort="node dist/passwort.js" scripts.start="node dist/index.js"
COPY deploy/selfhost/entrypoint.sh /entrypoint.sh
ARG PLUSH_VERSION=dev
# Version for the "new version available" notice (server/update.ts): set as env and as a label that ghcr.io shows.
LABEL org.opencontainers.image.revision=$PLUSH_VERSION
ENV NODE_ENV=production TEAMWERK_SELFHOST=1 PORT=4321 HOST=0.0.0.0 TZ=Europe/Berlin \
    TEAMWERK_DATA=/var/lib/plush TEAMWERK_COMPUTER_IMAGE=ghcr.io/useplush/plush-computer:latest \
    PLUSH_VERSION=$PLUSH_VERSION
EXPOSE 4321
ENTRYPOINT ["tini", "--", "/entrypoint.sh"]
