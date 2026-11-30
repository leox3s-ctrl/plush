#!/bin/bash
# Starts the screen (Xvfb), a lightweight window manager and VNC/noVNC for the live view.
# VNC only listens inside the container (localhost); only noVNC on 6080 goes out, and Plush binds that to 127.0.0.1.

# The container runs with the server's user ID; without an entry in /etc/passwd, whoami, git and pip trip up.
whoami >/dev/null 2>&1 || echo "agent:x:$(id -u):$(id -g):Agent:$HOME:/bin/bash" >> /etc/passwd

# The home folder persists on the server (logins, installed programs). Lock files from the last run
# would make Chromium think the profile is still in use.
rm -f "$HOME/.browser/SingletonLock" "$HOME/.browser/SingletonSocket" "$HOME/.browser/SingletonCookie"

# Window manager without wallpaper or taskbar; the browser fills the whole screen.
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

# After docker stop/start the lock file and socket from the last run are still there; Xvfb would then fail to start.
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
Xvfb :99 -screen 0 "$SCREEN" -nolisten tcp >/dev/null 2>&1 &
for _ in $(seq 1 50); do [ -e /tmp/.X11-unix/X99 ] && break; sleep 0.1; done
fluxbox >/dev/null 2>&1 &
x11vnc -display :99 -forever -shared -nopw -localhost -rfbport 5900 -quiet >/dev/null 2>&1 &
websockify --web /usr/share/novnc 6080 localhost:5900 >/dev/null 2>&1 &

# Open the browser right away so the live view is never black and the page structure tools are ready immediately.
# After docker stop the profile counts as crashed; without this fix Chromium asks whether to restore pages.
[ -f "$HOME/.browser/Default/Preferences" ] && sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/; s/"exited_cleanly":false/"exited_cleanly":true/' "$HOME/.browser/Default/Preferences"
(sleep 0.5; setsid browser file:///usr/share/teamwerk/start.html </dev/null >/dev/null 2>&1) &
exec sleep infinity
