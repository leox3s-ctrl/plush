#!/usr/bin/env bash
# Set up or update Plush on an Ubuntu VPS. Run as root; safe to run more than once.
#
#   TEAMWERK_DOMAIN=teamwerk.example.com bash deploy/setup.sh
#
# First: create /etc/teamwerk.env (template: .env.example, plus values from auth.env).
# Opens NO ports. Caddy needs 80/443 from outside; you open those yourself (see the end).
set -euo pipefail
# Fingerprint of the version currently running, so we can tell after the pull whether this script changed.
SELF_SUM="$(sha256sum < "$0" 2>/dev/null || true)"

DOMAIN="${TEAMWERK_DOMAIN:?TEAMWERK_DOMAIN fehlt}"
REPO="${TEAMWERK_REPO:-git@github.com:leox3s-ctrl/plush.git}"
APP=/opt/teamwerk
DATA=/var/lib/teamwerk
ENVFILE=/etc/teamwerk.env

[ "$(id -u)" = 0 ] || { echo "Bitte als root ausführen."; exit 1; }
[ -f "$ENVFILE" ] || { echo "$ENVFILE fehlt. Erst anlegen (siehe .env.example)."; exit 1; }
chmod 600 "$ENVFILE"

echo "== Pakete"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates bubblewrap socat debian-keyring debian-archive-keyring apt-transport-https gnupg >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
command -v docker >/dev/null || { apt-get install -y -qq docker.io >/dev/null && systemctl enable --now docker; }
# Ubuntu 24.04+ blocks user namespaces via AppArmor; bubblewrap (the command sandbox) needs them.
if [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] && [ ! -f /etc/apparmor.d/bwrap ]; then
  printf 'abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile bwrap /usr/bin/bwrap flags=(unconfined) {\n  userns,\n  include if exists <local/bwrap>\n}\n' > /etc/apparmor.d/bwrap
  apparmor_parser -r /etc/apparmor.d/bwrap
fi

echo "== Sprachnachrichten (ffmpeg + whisper.cpp, läuft lokal, Audio verlässt den Server nicht)"
# Model: small-q8_0 (252 MB) recognizes German as well as small, is a bit faster and needs less RAM.
# base is another 3x faster, but on real speech it mishears 2-4 out of 12 words (measured 28.11.2026).
WHISPER_VERSION="${TEAMWERK_WHISPER_VERSION:-v1.9.6}"
WHISPER_MODEL="${TEAMWERK_WHISPER_MODEL_NAME:-small-q8_0}"
W=/opt/whisper
apt-get install -y -qq ffmpeg build-essential cmake >/dev/null
mkdir -p "$W/bin" "$W/models"
if [ ! -x "$W/bin/whisper-cli" ] || [ "$(cat "$W/VERSION" 2>/dev/null)" != "$WHISPER_VERSION" ]; then
  rm -rf "$W/src"
  git clone -q --depth 1 --branch "$WHISPER_VERSION" https://github.com/ggml-org/whisper.cpp "$W/src"
  cmake -S "$W/src" -B "$W/src/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF >/dev/null
  cmake --build "$W/src/build" -j"$(nproc)" --target whisper-cli >/dev/null
  install -m 755 "$W/src/build/bin/whisper-cli" "$W/bin/whisper-cli"
  echo "$WHISPER_VERSION" > "$W/VERSION"
  rm -rf "$W/src"
fi
if [ ! -s "$W/models/ggml-$WHISPER_MODEL.bin" ]; then
  curl -fL --retry 3 -o "$W/models/ggml-$WHISPER_MODEL.bin.part" "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$WHISPER_MODEL.bin"
  mv "$W/models/ggml-$WHISPER_MODEL.bin.part" "$W/models/ggml-$WHISPER_MODEL.bin"
fi
ln -sfn "ggml-$WHISPER_MODEL.bin" "$W/models/current.bin"

echo "== Benutzer und Ordner"
id teamwerk >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/teamwerk --shell /usr/sbin/nologin teamwerk
# Docker group = root-equivalent. Needed because server/computer.ts drives the agents' computers via the docker CLI.
# Better later: rootless Docker or a socket proxy that only allows the endpoints computer.ts uses.
usermod -aG docker teamwerk
mkdir -p "$DATA" && chown teamwerk:teamwerk "$DATA" && chmod 700 "$DATA"
# Other teams (separate accounts): one folder each here; the gateway creates them (server/gateway.ts).
mkdir -p "$DATA-teams" && chown teamwerk:teamwerk "$DATA-teams" && chmod 700 "$DATA-teams"

# Deploy key: read-only access to the private repo.
KEY=/home/teamwerk/.ssh/id_ed25519
if [ ! -f "$KEY" ]; then
  sudo -u teamwerk mkdir -p -m 700 /home/teamwerk/.ssh
  sudo -u teamwerk ssh-keygen -q -t ed25519 -N '' -C teamwerk-vps -f "$KEY"
  sudo -u teamwerk sh -c 'ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts 2>/dev/null'
fi
if ! sudo -u teamwerk git ls-remote "$REPO" >/dev/null 2>&1; then
  echo; echo "Deploy-Key bei GitHub eintragen (Repo → Settings → Deploy keys, nur lesen):"; echo
  cat "$KEY.pub"; echo; echo "Danach dieses Skript nochmal starten."; exit 2
fi

echo "== Code"
if [ -d "$APP/.git" ]; then sudo -u teamwerk git -C "$APP" pull --ff-only
else mkdir -p "$APP" && chown teamwerk:teamwerk "$APP" && sudo -u teamwerk git clone "$REPO" "$APP"; fi
# Bash keeps reading the script piece by piece from the old file, even after the pull replaced it.
# So if setup.sh changed, it restarts once with the new version so everything (e.g. the Whisper model) takes effect right away.
if [ -z "${TEAMWERK_SETUP_RESTARTED:-}" ] && [ "$(sha256sum < "$APP/deploy/setup.sh")" != "$SELF_SUM" ]; then
  echo "== setup.sh hat sich geändert, starte mit der neuen Fassung neu"
  exec env TEAMWERK_SETUP_RESTARTED=1 bash "$APP/deploy/setup.sh" "$@"
fi
cd "$APP"
sudo -u teamwerk npm ci --no-audit --no-fund
# VITE_* are baked into the UI at build time.
# The file belongs to root (600), so read it here as root and pass ONLY the VITE_* values on to the build
# (no secrets in the build process, its child processes or npm scripts).
(
  set -a; . "$ENVFILE"; set +a
  vite=()
  for n in $(compgen -e | grep '^VITE_' || true); do vite+=("$n=${!n}"); done
  sudo -u teamwerk env -i PATH="$PATH" HOME=/home/teamwerk ${vite[@]+"${vite[@]}"} npm run build
)
grep -qs supabase.co web/dist/assets/*.js || { echo "Build ohne Supabase-Werte, VITE_* in $ENVFILE prüfen."; exit 1; }

echo "== Rechner-Image"
docker build -q -t teamwerk-computer computer/ >/dev/null

echo "== Netz der Rechner (kein Zugriff auf Metadaten-Dienst und Host)"
# Root-owned copy: the service runs it as root (ExecStartPre=+), so it must not live in the teamwerk-owned /opt/teamwerk.
install -m 755 -o root -g root deploy/computer-egress.sh /usr/local/sbin/teamwerk-computer-egress
/usr/local/sbin/teamwerk-computer-egress || echo "Warnung: Netzsperre der Rechner nicht gesetzt."

echo "== Dienste"
install -m 644 deploy/teamwerk.service /etc/systemd/system/teamwerk.service
install -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
grep -q '^TEAMWERK_DOMAIN=' /etc/default/caddy 2>/dev/null && sed -i "s|^TEAMWERK_DOMAIN=.*|TEAMWERK_DOMAIN=$DOMAIN|" /etc/default/caddy || echo "TEAMWERK_DOMAIN=$DOMAIN" >> /etc/default/caddy
mkdir -p /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/default/caddy\n' > /etc/systemd/system/caddy.service.d/teamwerk.conf
systemctl daemon-reload
systemctl enable --now teamwerk >/dev/null
systemctl restart teamwerk caddy

sleep 2
curl -fsS -o /dev/null -w "Plush lokal: %{http_code}\n" http://127.0.0.1:4321/ || { journalctl -u teamwerk -n 30 --no-pager; exit 1; }
echo
echo "Fertig. Damit https://$DOMAIN erreichbar ist, müssen 80 und 443 offen sein, z. B.:"
echo "  ufw allow 80/tcp && ufw allow 443/tcp   (und ggf. in der Firewall des Anbieters)"
echo "Logs: journalctl -u teamwerk -f"
