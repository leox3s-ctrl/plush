# Der eigene Rechner eines Agenten: Linux-Desktop mit Browser, Shell und den üblichen Werkzeugen.
# Bauen: docker build -t teamwerk-computer computer/
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 DISPLAY=:99 SCREEN=1280x800x24 HOME=/home/agent

RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb fluxbox x11vnc novnc websockify xdotool imagemagick \
      chromium fonts-dejavu fonts-liberation fonts-noto-color-emoji \
      ca-certificates curl wget git jq unzip zip less nano procps \
      python3 python3-pip python3-venv nodejs npm \
  && rm -rf /var/lib/apt/lists/*

# Läuft mit der Benutzer-ID des Teamwerk-Servers (docker run --user), damit der eingehängte Arbeitsordner beschreibbar bleibt.
# HOME ist deshalb für jede ID beschreibbar, und start.sh trägt die ID in /etc/passwd ein. Das schreibbare passwd
# bringt keine Rechte: Der Container läuft ohne Capabilities und mit no-new-privileges, setuid wirkt also nicht.
RUN mkdir -p /home/agent/work && chmod 1777 /home/agent /home/agent/work && chmod 666 /etc/passwd

# Kein Übersetzen-Popup, keine Anmeldung bei Google, kein Passwort- oder Kartenspeicher im Browser des Agenten.
# Browser über die Seitenstruktur (computer/pw.cjs): playwright-core ohne eigenen Browser, verbindet sich per CDP mit Chromium.
# Festgelegt auf 1.60: ab 1.62 verlangt Playwright Node 20, Debian bookworm hat Node 18.
RUN mkdir -p /opt/pw && cd /opt/pw && npm init -y >/dev/null && npm install --omit=dev --no-audit --no-fund playwright-core@1.60 && npm cache clean --force
COPY pw.cjs /opt/pw/pw.cjs

COPY chromium-policy.json /etc/chromium/policies/managed/teamwerk.json
COPY start.sh /usr/local/bin/start-computer
COPY browser /usr/local/bin/browser
COPY start.html /usr/share/teamwerk/start.html
RUN chmod 755 /usr/local/bin/start-computer /usr/local/bin/browser

WORKDIR /home/agent/work
EXPOSE 6080
CMD ["start-computer"]
