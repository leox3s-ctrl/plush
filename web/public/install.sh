#!/usr/bin/env bash
# Plush auf dem eigenen Server oder Mac installieren.
#
#   Server (Ubuntu/Debian):  curl -fsSL https://useplush.com/install.sh | sudo bash
#   Mac (mit Docker Desktop): curl -fsSL https://useplush.com/install.sh | bash
#
# Optional vorher setzen: PLUSH_DOMAIN=plush.firma.de (sonst <IP>.sslip.io), PLUSH_LICENSE_KEY=PLUSH1.…
# Danach: Adresse öffnen, erstes Konto anlegen (wird Admin), Lizenzschlüssel eintragen, Claude verbinden.
# Anleitung: https://useplush.com/installieren
set -euo pipefail

IMAGE="${PLUSH_IMAGE:-ghcr.io/useplush/plush:latest}"
COMPUTER_IMAGE="${PLUSH_COMPUTER_IMAGE:-ghcr.io/useplush/plush-computer:latest}"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
ask() { # ask "Frage" "Vorgabe" → Antwort (liest vom Terminal, auch wenn das Skript per curl | bash kommt)
  local a=""
  # Ohne Terminal (z. B. cloud-init beim Anlegen per Klick auf useplush.com) gilt die Vorgabe.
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

# Bestehende Einstellungen behalten (zweiter Lauf = Update).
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
# Von install.sh angelegt. Änderungen hier, danach: ./plush restart
PLUSH_IMAGE=$IMAGE
PLUSH_DATA=$DATA
PLUSH_DOMAIN=${PLUSH_DOMAIN:-}
PLUSH_LICENSE_KEY=${PLUSH_LICENSE_KEY:-}
# Optional: eigener Composio-Key für ~170 Apps (Gmail, Notion, …), siehe https://useplush.com/installieren#apps
COMPOSIO_API_KEY=${COMPOSIO_API_KEY:-}
# Optional: eigene Mailadresse für jeden Agenten über dein Resend-Konto, siehe https://useplush.com/installieren#mail
# Alle drei ausfüllen, sonst bleibt die Agenten-Mail aus. Webhook in Resend: https://<deine Plush-Adresse>/api/mail/inbound
RESEND_API_KEY=${RESEND_API_KEY:-}
AGENT_MAIL_DOMAIN=${AGENT_MAIL_DOMAIN:-}
RESEND_WEBHOOK_SECRET=${RESEND_WEBHOOK_SECRET:-}
ENV
chmod 600 .env

if [ "$MODE" = server ]; then
  cat > docker-compose.yml <<'YML'
# Plush auf einem Server: Plush und Caddy (HTTPS) im Host-Netz, Plush selbst nur auf 127.0.0.1.
name: plush
services:
  plush:
    image: ${PLUSH_IMAGE}
    restart: unless-stopped
    network_mode: host
    # Die Befehls-Sandbox der Agenten (bubblewrap) braucht das; der Docker-Socket gibt ohnehin volle Rechte.
    privileged: true
    environment:
      HOST: 127.0.0.1
      PORT: 4321
      TEAMWERK_DATA: ${PLUSH_DATA}
      PLUSH_LICENSE_KEY: ${PLUSH_LICENSE_KEY:-}
      COMPOSIO_API_KEY: ${COMPOSIO_API_KEY:-}
      RESEND_API_KEY: ${RESEND_API_KEY:-}
      AGENT_MAIL_DOMAIN: ${AGENT_MAIL_DOMAIN:-}
      RESEND_WEBHOOK_SECRET: ${RESEND_WEBHOOK_SECRET:-}
    volumes:
      # Gleicher Pfad wie auf dem Server: Plush startet Agenten-Rechner als Geschwister-Container mit diesen Ordnern.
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
# HTTPS mit Let's Encrypt (braucht Port 80 und 443). WebSockets und Server-Sent Events gehen ohne Zusatz durch.
{$PLUSH_DOMAIN} {
	encode zstd gzip
	reverse_proxy 127.0.0.1:4321
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		Referrer-Policy strict-origin-when-cross-origin
		-Server
	}
}
CADDY
else
  cat > docker-compose.yml <<'YML'
# Plush auf dem Mac: nur unter http://localhost:4321 erreichbar, nicht im Netzwerk.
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
      PLUSH_LICENSE_KEY: ${PLUSH_LICENSE_KEY:-}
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
# Plush bedienen: ./plush update | version <commit> | logs | status | restart | stop | start | passwort name@firma.de
cd "$DIR" || exit 1
case "\${1:-}" in
  update)
    # Update-Jahr der Lizenz: Ist die neue Version danach erschienen, bleibt die laufende (Plush schreibt update-cover.json).
    . ./.env
    OLD=\$(docker image inspect -f '{{.Id}}' "\$PLUSH_IMAGE" 2>/dev/null)
    docker compose pull plush || exit 1
    UNTIL=\$(sed -n 's/.*"until":\\([0-9]*\\).*/\\1/p' "\$PLUSH_DATA/update-cover.json" 2>/dev/null)
    BUILT=\$(docker image inspect -f '{{index .Config.Labels "plush.built"}}' "\$PLUSH_IMAGE" 2>/dev/null)
    if [ -n "\$OLD" ] && [ "\${UNTIL:-0}" -gt 0 ] 2>/dev/null && [ "\${BUILT:-0}" -gt "\$UNTIL" ] 2>/dev/null; then
      docker tag "\$OLD" "\$PLUSH_IMAGE"
      echo "Die neue Version ist nach deinem Update-Jahr erschienen (Updates bis \$(date -d @\$UNTIL +%d.%m.%Y 2>/dev/null || date -r \$UNTIL +%d.%m.%Y))."
      echo "Plush bleibt auf deiner Version und läuft weiter. Für neue Versionen: neuen Schlüssel auf https://useplush.com/lizenz kaufen und in Plush eintragen."
      exit 0
    fi
    docker compose pull && docker pull "$COMPUTER_IMAGE" >/dev/null && docker compose up -d && docker image prune -f >/dev/null && echo "Plush ist aktuell." ;;
  version)
    # Auf eine bestimmte Version wechseln (z. B. zurück auf die letzte vom Update-Jahr gedeckte): plush version <commit>
    [ -n "\${2:-}" ] || { echo "Aufruf: plush version <commit>  (oder: plush version latest)"; exit 1; }
    . ./.env
    IMG="\${PLUSH_IMAGE%:*}:\$2"
    docker pull -q "\$IMG" >/dev/null || exit 1
    sed -i.bak "s#^PLUSH_IMAGE=.*#PLUSH_IMAGE=\$IMG#" .env && rm -f .env.bak
    docker compose up -d && echo "Plush läuft jetzt mit Version \$2." ;;
  logs) docker compose logs -f --tail 200 plush ;;
  status) docker compose ps ;;
  restart|stop|start) docker compose "\$1" ;;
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
cat <<TXT
  1. Adresse öffnen und das erste Konto anlegen (es wird Admin).
  2. Lizenzschlüssel eintragen (kaufen: https://useplush.com/lizenz).
  3. Claude verbinden: auf deinem Rechner "claude setup-token" ausführen und den Token einfügen.

  Mac- und iPhone-App: beim ersten Start diese Adresse eintragen ($URL).
  Bedienen: $( [ "$MODE" = server ] && echo "plush" || echo "$DIR/plush" ) update | logs | passwort name@firma.de
TXT
[ "$MODE" = server ] && [ "${PLUSH_DOMAIN:-}" != "${PLUSH_DOMAIN%.sslip.io}" ] && echo "  Das HTTPS-Zertifikat kommt beim ersten Aufruf, das kann eine halbe Minute dauern."
exit 0
