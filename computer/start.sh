#!/bin/bash
# Startet den Bildschirm (Xvfb), ein schlankes Fenstersystem und VNC/noVNC für die spätere Live-Ansicht.
# VNC hört nur im Container (localhost); nach außen geht nur noVNC auf 6080, und das bindet Teamwerk an 127.0.0.1.

# Der Container läuft mit der Benutzer-ID des Servers; ohne Eintrag in /etc/passwd stolpern whoami, git und pip.
whoami >/dev/null 2>&1 || echo "agent:x:$(id -u):$(id -g):Agent:$HOME:/bin/bash" >> /etc/passwd

# Das Home liegt dauerhaft auf dem Server (Logins, installierte Programme). Sperrdateien vom letzten Lauf
# würden Chromium glauben lassen, das Profil sei noch in Benutzung.
rm -f "$HOME/.browser/SingletonLock" "$HOME/.browser/SingletonSocket" "$HOME/.browser/SingletonCookie"

# Fenstersystem ohne Hintergrundbild und Taskleiste; der Browser füllt den ganzen Bildschirm.
mkdir -p "$HOME/.fluxbox"
cat > "$HOME/.fluxbox/init" <<'EOF'
session.screen0.toolbar.visible: false
session.screen0.workspaces: 1
session.styleOverlay: ~/.fluxbox/overlay
EOF
echo 'background: none' > "$HOME/.fluxbox/overlay"
cat > "$HOME/.fluxbox/apps" <<'EOF'
[app] (class=.*[Cc]hromium.*)
  [Maximized] {yes}
[end]
EOF

# Nach docker stop/start liegen Sperrdatei und Socket vom letzten Lauf noch da; Xvfb würde dann nicht starten.
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
Xvfb :99 -screen 0 "$SCREEN" -nolisten tcp >/dev/null 2>&1 &
for _ in $(seq 1 50); do [ -e /tmp/.X11-unix/X99 ] && break; sleep 0.1; done
fluxbox >/dev/null 2>&1 &
x11vnc -display :99 -forever -shared -nopw -localhost -rfbport 5900 -quiet >/dev/null 2>&1 &
websockify --web /usr/share/novnc 6080 localhost:5900 >/dev/null 2>&1 &

# Browser gleich öffnen, damit die Live-Ansicht nie schwarz ist und die Seitenstruktur-Werkzeuge sofort bereit sind.
# Nach docker stop gilt das Profil als abgestürzt; ohne die Korrektur fragt Chromium, ob es Seiten wiederherstellen soll.
[ -f "$HOME/.browser/Default/Preferences" ] && sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/; s/"exited_cleanly":false/"exited_cleanly":true/' "$HOME/.browser/Default/Preferences"
(sleep 0.5; setsid browser file:///usr/share/teamwerk/start.html </dev/null >/dev/null 2>&1) &
exec sleep infinity
