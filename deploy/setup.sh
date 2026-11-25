#!/usr/bin/env bash
# Teamwerk auf einem Ubuntu-VPS einrichten oder aktualisieren. Als root ausführen, mehrfach ausführbar.
#
#   TEAMWERK_DOMAIN=teamwerk.example.com bash deploy/setup.sh
#
# Vorher: /etc/teamwerk.env anlegen (Vorlage: .env.example, plus Werte aus auth.env).
# Öffnet KEINE Ports. Caddy braucht 80/443 von außen; das schaltest du selbst frei (siehe Ende).
set -euo pipefail

DOMAIN="${TEAMWERK_DOMAIN:?TEAMWERK_DOMAIN fehlt}"
REPO="${TEAMWERK_REPO:-git@github.com:leox3s-ctrl/teamwerk.git}"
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
# Ubuntu 24.04+ sperrt User-Namespaces per AppArmor; bubblewrap (Sandbox für Befehle) braucht sie.
if [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] && [ ! -f /etc/apparmor.d/bwrap ]; then
  printf 'abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile bwrap /usr/bin/bwrap flags=(unconfined) {\n  userns,\n  include if exists <local/bwrap>\n}\n' > /etc/apparmor.d/bwrap
  apparmor_parser -r /etc/apparmor.d/bwrap
fi

echo "== Benutzer und Ordner"
id teamwerk >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/teamwerk --shell /usr/sbin/nologin teamwerk
usermod -aG docker teamwerk
mkdir -p "$DATA" && chown teamwerk:teamwerk "$DATA" && chmod 700 "$DATA"

# Deploy-Key: nur Lesezugriff auf das private Repo.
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
cd "$APP"
sudo -u teamwerk npm ci --no-audit --no-fund
# VITE_* werden beim Build in die Oberfläche eingebaut.
# Die Datei gehört root (600), deshalb hier als root lesen und an den Build weiterreichen.
( set -a; . "$ENVFILE"; set +a; sudo --preserve-env -u teamwerk npm run build )
grep -q supabase.co web/dist/assets/index-*.js || { echo "Build ohne Supabase-Werte, VITE_* in $ENVFILE prüfen."; exit 1; }

echo "== Rechner-Image"
docker build -q -t teamwerk-computer computer/ >/dev/null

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
curl -fsS -o /dev/null -w "Teamwerk lokal: %{http_code}\n" http://127.0.0.1:4321/ || { journalctl -u teamwerk -n 30 --no-pager; exit 1; }
echo
echo "Fertig. Damit https://$DOMAIN erreichbar ist, müssen 80 und 443 offen sein, z. B.:"
echo "  ufw allow 80/tcp && ufw allow 443/tcp   (und ggf. in der Firewall des Anbieters)"
echo "Logs: journalctl -u teamwerk -f"
