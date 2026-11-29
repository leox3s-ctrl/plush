# Plush zum Selbst-Hosten (deploy/selfhost/README.md). Gebaut von .github/workflows/images.yml nach ghcr.io.
# Eine Installation = ein Team, Anmeldung mit eigenen Konten, Lizenzschlüssel statt Testzeit (server/selfhost.ts).

FROM debian:bookworm-slim AS whisper
ARG WHISPER_VERSION=v1.9.6
RUN apt-get update && apt-get install -y --no-install-recommends git build-essential cmake ca-certificates && rm -rf /var/lib/apt/lists/*
# GGML_NATIVE=OFF: läuft auf jeder CPU dieser Architektur, nicht nur auf der des Build-Rechners.
RUN git clone -q --depth 1 --branch "$WHISPER_VERSION" https://github.com/ggml-org/whisper.cpp /src \
 && cmake -S /src -B /src/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF >/dev/null \
 && cmake --build /src/build -j"$(nproc)" --target whisper-cli >/dev/null \
 && install -m 755 /src/build/bin/whisper-cli /whisper-cli

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Ohne VITE_SUPABASE_*: Die Oberfläche meldet sich bei diesem Server an (window.__TW_AUTH, web/src/auth.ts).
# Der Server kommt gebündelt und minifiziert ins Image (eine Datei, ohne Kommentare und Tests), Pakete bleiben in node_modules.
RUN npx vite build \
 && npx esbuild server/index.ts scripts/passwort.ts --bundle --platform=node --format=esm --target=node24 --packages=external \
      --minify --keep-names --legal-comments=none --entry-names=[name] --outdir=dist-server --log-level=warning \
 && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends bubblewrap socat ffmpeg git curl ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
COPY --from=docker:28-cli /usr/local/bin/docker /usr/local/bin/docker
# Compose-Plugin: Update per Klick startet aus diesem Image einen Hilfs-Container mit docker compose (server/update.ts).
COPY --from=docker:28-cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
COPY --from=whisper /whisper-cli /opt/whisper/bin/whisper-cli
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/dist-server ./dist
COPY package.json ./
RUN npm pkg set scripts.passwort="node dist/passwort.js" scripts.start="node dist/index.js"
COPY deploy/selfhost/entrypoint.sh /entrypoint.sh
ARG PLUSH_VERSION=dev
# Erscheinungsdatum (Commit-Zeit in Sekunden) für das Update-Jahr der Lizenz (server/selfhost.ts). 0: ohne Grenze.
ARG PLUSH_BUILT=0
# Version für den Hinweis „Neue Version verfügbar“ (server/update.ts): als Env und als Label, das ghcr.io zeigt.
LABEL org.opencontainers.image.revision=$PLUSH_VERSION plush.built=$PLUSH_BUILT
ENV NODE_ENV=production TEAMWERK_SELFHOST=1 PORT=4321 HOST=0.0.0.0 TZ=Europe/Berlin \
    TEAMWERK_DATA=/var/lib/plush TEAMWERK_COMPUTER_IMAGE=ghcr.io/useplush/plush-computer:latest \
    PLUSH_VERSION=$PLUSH_VERSION PLUSH_BUILT=$PLUSH_BUILT
EXPOSE 4321
ENTRYPOINT ["tini", "--", "/entrypoint.sh"]
