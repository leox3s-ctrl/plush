#!/usr/bin/env bash
# Install Plush on your own server or Mac.
#
#   Server (Ubuntu/Debian):  curl -fsSL https://useplush.com/install.sh | sudo bash
#   Mac (with Docker Desktop): curl -fsSL https://useplush.com/install.sh | bash
#
# Optionally set first: PLUSH_DOMAIN=plush.firma.de (otherwise <IP>.sslip.io)
#                       PLUSH_SETUP_CODE=… (otherwise a random one; "Hetzner per Klick" passes its own)
# Then: open the link with the setup code printed at the end, create the first account (becomes admin), connect Claude.
# Guide: https://useplush.com/install
set -euo pipefail

IMAGE="${PLUSH_IMAGE:-ghcr.io/useplush/plush:latest}"
COMPUTER_IMAGE="${PLUSH_COMPUTER_IMAGE:-ghcr.io/useplush/plush-computer:latest}"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
ask() { # ask "question" "default" → answer (reads from the terminal, even when the script comes via curl | bash)
  local a=""
  # Without a terminal (e.g. cloud-init when created by one click on useplush.com) the default applies.
  if { : < /dev/tty; } 2>/dev/null; then printf '%s [%s]: ' "$1" "$2" > /dev/tty; read -r a < /dev/tty || true; fi
  printf '%s' "${a:-$2}"
}

case "$(uname -s)" in
  Linux) MODE=server ;;
  Darwin) MODE=mac ;;
  *) fail "Plush läuft auf Linux-Servern (Ubuntu/Debian) und auf dem Mac." ;;
esac

if [ "$MODE" = server ]; then
  [ "$(id -u)" -eq 0 ] || fail "Bitte mit sudo starten: curl -fsSL https://useplush.com/install.sh | sudo bash"
  DIR=/opt/plush
  DATA=/var/lib/plush
  if ! command -v docker >/dev/null; then
    say "Docker wird installiert …"
    curl -fsSL https://get.docker.com | sh >/dev/null
  fi
  systemctl enable --now docker >/dev/null 2>&1 || true
else
  DIR="$HOME/plush"
  DATA="$HOME/plush/data"
  command -v docker >/dev/null || fail "Docker Desktop fehlt. Installieren von https://www.docker.com/products/docker-desktop/ , starten und das Skript nochmal ausführen."
fi
docker info >/dev/null 2>&1 || fail "Docker läuft nicht. Bitte starten und das Skript nochmal ausführen."
docker compose version >/dev/null 2>&1 || fail "docker compose fehlt. Unter Linux: apt install docker-compose-plugin"

mkdir -p "$DIR" "$DATA"
chmod 700 "$DATA"
cd "$DIR"

# One-time setup code: the address is public right away, so only whoever has the code creates the first account (admin).
# Plush reads it from the data folder and deletes it after the first account (server/selfhost.ts).
SETUP_CODE=""
if [ ! -s "$DATA/accounts.json" ] || ! grep -q '"email"' "$DATA/accounts.json" 2>/dev/null; then
  if [ -n "${PLUSH_SETUP_CODE:-}" ]; then SETUP_CODE="$PLUSH_SETUP_CODE"
  elif [ -s "$DATA/setup-code" ]; then SETUP_CODE="$(tr -d '[:space:]' < "$DATA/setup-code")"
  else
    SETUP_CODE="$(LC_ALL=C tr -dc 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' < /dev/urandom 2>/dev/null | head -c 24 || true)"
    SETUP_CODE="$(printf '%s' "$SETUP_CODE" | sed 's/..../&-/g; s/-$//')"
  fi
  [ ${#SETUP_CODE} -ge 16 ] || fail "Konnte keinen Einrichtungs-Code erzeugen."
  ( umask 077; printf '%s\n' "$SETUP_CODE" > "$DATA/setup-code" )
fi

# Keep existing settings (second run = update).
[ -f .env ] && . ./.env || true

if [ "$MODE" = server ]; then
  if [ -z "${PLUSH_DOMAIN:-}" ]; then
    IP="$(curl -fsS4 --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
    DEFAULT="${IP//./-}.sslip.io"
    say "Unter welcher Adresse soll Plush erreichbar sein?"
    echo "Eigene Domain: vorher einen A-Eintrag auf diese Server-IP ($IP) setzen. Ohne Domain nimm einfach die Vorgabe."
    PLUSH_DOMAIN="$(ask "Adresse" "$DEFAULT")"
  fi
  PLUSH_DOMAIN="${PLUSH_DOMAIN#https://}"; PLUSH_DOMAIN="${PLUSH_DOMAIN#http://}"; PLUSH_DOMAIN="${PLUSH_DOMAIN%%/*}"
  URL="https://$PLUSH_DOMAIN"
  if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
    say "Firewall: Ports 80 und 443 werden für HTTPS geöffnet."
    ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null
  fi
else
  URL="http://localhost:4321"
fi

cat > .env <<ENV
# Created by install.sh. After changing this file: plush restart (rebuilds the services with this file)
PLUSH_IMAGE=$IMAGE
PLUSH_DATA=$DATA
PLUSH_DOMAIN=${PLUSH_DOMAIN:-}
# Optional: your own Composio key for ~170 apps (Gmail, Notion, …), see https://useplush.com/guides/connect-apps
COMPOSIO_API_KEY=${COMPOSIO_API_KEY:-}
# Optional: a mail address for each agent via your Resend account, see https://useplush.com/guides/agent-email
# Fill in all three, otherwise agent mail stays off. Webhook in Resend: https://<your Plush address>/api/mail/inbound
RESEND_API_KEY=${RESEND_API_KEY:-}
AGENT_MAIL_DOMAIN=${AGENT_MAIL_DOMAIN:-}
RESEND_WEBHOOK_SECRET=${RESEND_WEBHOOK_SECRET:-}
ENV
chmod 600 .env

if [ "$MODE" = server ]; then
  cat > docker-compose.yml <<'YML'
# Plush on a server: Plush and Caddy (HTTPS) on the host network, Plush itself only on 127.0.0.1.
name: plush
services:
  plush:
    image: ${PLUSH_IMAGE}
    restart: unless-stopped
    network_mode: host
    # The agents' command sandbox (bubblewrap) needs this; the Docker socket grants full rights anyway.
    privileged: true
    environment:
      HOST: 127.0.0.1
      PORT: 4321
      TEAMWERK_DATA: ${PLUSH_DATA}
      COMPOSIO_API_KEY: ${COMPOSIO_API_KEY:-}
      RESEND_API_KEY: ${RESEND_API_KEY:-}
      AGENT_MAIL_DOMAIN: ${AGENT_MAIL_DOMAIN:-}
      RESEND_WEBHOOK_SECRET: ${RESEND_WEBHOOK_SECRET:-}
    volumes:
      # Same path as on the server: Plush starts agent computers as sibling containers with these folders.
      - ${PLUSH_DATA}:${PLUSH_DATA}
      - /var/run/docker.sock:/var/run/docker.sock
  caddy:
    image: caddy:2
    restart: unless-stopped
    network_mode: host
    environment:
      PLUSH_DOMAIN: ${PLUSH_DOMAIN}
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
volumes:
  caddy-data:
  caddy-config:
YML
  cat > Caddyfile <<'CADDY'
# HTTPS with Let's Encrypt (needs ports 80 and 443). WebSockets and server-sent events pass through without extra config.
{$PLUSH_DOMAIN} {
	encode zstd gzip
	reverse_proxy 127.0.0.1:4321
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		Referrer-Policy strict-origin-when-cross-origin
		X-Frame-Options DENY
		Content-Security-Policy "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
		-Server
	}
}
CADDY
else
  cat > docker-compose.yml <<'YML'
# Plush on the Mac: only reachable at http://localhost:4321, not on the network.
name: plush
services:
  plush:
    image: ${PLUSH_IMAGE}
    restart: unless-stopped
    privileged: true
    ports:
      - "127.0.0.1:4321:4321"
    environment:
      HOST: 0.0.0.0
      PORT: 4321
      TEAMWERK_DATA: ${PLUSH_DATA}
      TEAMWERK_VNC_HOST: host.docker.internal
      COMPOSIO_API_KEY: ${COMPOSIO_API_KEY:-}
      RESEND_API_KEY: ${RESEND_API_KEY:-}
      AGENT_MAIL_DOMAIN: ${AGENT_MAIL_DOMAIN:-}
      RESEND_WEBHOOK_SECRET: ${RESEND_WEBHOOK_SECRET:-}
    volumes:
      - ${PLUSH_DATA}:${PLUSH_DATA}
      - /var/run/docker.sock:/var/run/docker.sock
YML
fi

cat > plush <<SH
#!/bin/sh
# Control Plush: ./plush update | version <commit> | logs | status | restart | stop | start | passwort name@firma.de
cd "$DIR" || exit 1
case "\${1:-}" in
  update)
    docker compose pull && docker pull "$COMPUTER_IMAGE" >/dev/null && docker compose up -d && docker image prune -f >/dev/null && echo "Plush ist aktuell." ;;
  version)
    # Switch to a specific version (e.g. back to an older one): plush version <commit>
    [ -n "\${2:-}" ] || { echo "Aufruf: plush version <commit>  (oder: plush version latest)"; exit 1; }
    . ./.env
    IMG="\${PLUSH_IMAGE%:*}:\$2"
    docker pull -q "\$IMG" >/dev/null || exit 1
    sed -i.bak "s#^PLUSH_IMAGE=.*#PLUSH_IMAGE=\$IMG#" .env && rm -f .env.bak
    docker compose up -d && echo "Plush läuft jetzt mit Version \$2." ;;
  logs) docker compose logs -f --tail 200 plush ;;
  status) docker compose ps ;;
  # restart rebuilds: a plain \`docker compose restart\` does not pick up changed values from .env.
  restart) docker compose up -d --force-recreate ;;
  stop|start) docker compose "\$1" ;;
  passwort) shift; docker compose exec plush npm run --silent passwort -- "\$@" ;;
  *) echo "Aufruf: ./plush update | version <commit> | logs | status | restart | stop | start | passwort name@firma.de" ;;
esac
SH
chmod +x plush
[ "$MODE" = server ] && ln -sf "$DIR/plush" /usr/local/bin/plush

say "Plush wird geladen (beim ersten Mal ein paar Minuten) …"
docker compose pull -q --ignore-pull-failures
docker compose up -d
( docker pull -q "$COMPUTER_IMAGE" >/dev/null 2>&1 || true ) &

printf 'Warte auf den Start '
for _ in $(seq 1 90); do
  if curl -fsS --max-time 2 http://127.0.0.1:4321/api/auth/state >/dev/null 2>&1; then OK=1; break; fi
  printf '.'; sleep 2
done
echo
[ "${OK:-}" = 1 ] || fail "Plush ist nicht gestartet. Log ansehen: cd $DIR && docker compose logs plush"

say "Fertig. Plush läuft unter $URL"
if [ -n "$SETUP_CODE" ]; then
  printf '\n  Einrichtungs-Code: \033[1m%s\033[0m\n  Direkt-Link:       \033[1m%s/app?setup=%s\033[0m\n' "$SETUP_CODE" "$URL" "$SETUP_CODE"
  echo "  Nur wer den Code hat, kann das erste Konto (Admin) anlegen. Gut aufheben, bis du es angelegt hast."
  echo "  Vergessen? Er steht auch im Log: $( [ "$MODE" = server ] && echo "plush" || echo "$DIR/plush" ) logs"
fi
cat <<TXT
  1. Den Direkt-Link öffnen und das erste Konto anlegen (es wird Admin).
  2. Claude verbinden: auf deinem Rechner "claude setup-token" ausführen und den Token einfügen.

  Mac- und iPhone-App: beim ersten Start diese Adresse eintragen ($URL).
  Bedienen: $( [ "$MODE" = server ] && echo "plush" || echo "$DIR/plush" ) update | logs | passwort name@firma.de
TXT
[ "$MODE" = server ] && [ "${PLUSH_DOMAIN:-}" != "${PLUSH_DOMAIN%.sslip.io}" ] && echo "  Das HTTPS-Zertifikat kommt beim ersten Aufruf, das kann eine halbe Minute dauern."
exit 0
