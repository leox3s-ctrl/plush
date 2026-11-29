#!/bin/sh
# Start im Docker-Image: Datenordner, Claude-Konfiguration und Sprachmodell vorbereiten, dann Plush starten.
set -e
mkdir -p "$TEAMWERK_DATA"
chmod 700 "$TEAMWERK_DATA"
# Claude Code (Agent SDK) legt Sitzungen und Einstellungen hier ab, damit sie Neustarts überleben.
export CLAUDE_CONFIG_DIR="${CLAUDE_CONFIG_DIR:-$TEAMWERK_DATA/claude}"
mkdir -p "$CLAUDE_CONFIG_DIR"
# Sprachnachrichten: Modell beim ersten Start laden (252 MB), im Hintergrund, Plush startet sofort.
W="$TEAMWERK_DATA/whisper"
MODEL="${TEAMWERK_WHISPER_MODEL_NAME:-small-q8_0}"
export TEAMWERK_WHISPER_MODEL="${TEAMWERK_WHISPER_MODEL:-$W/ggml-$MODEL.bin}"
if [ ! -s "$TEAMWERK_WHISPER_MODEL" ] && [ "${PLUSH_NO_WHISPER:-}" != 1 ]; then
  mkdir -p "$W"
  ( curl -fsSL --retry 3 -o "$TEAMWERK_WHISPER_MODEL.part" "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$MODEL.bin" \
    && mv "$TEAMWERK_WHISPER_MODEL.part" "$TEAMWERK_WHISPER_MODEL" && echo "Sprachmodell geladen." ) || echo "Sprachmodell nicht geladen, Sprachnachrichten bleiben aus." &
fi
cd /app
exec node --import tsx server/index.ts
