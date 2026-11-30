# An agent's own computer: a Linux desktop with a browser, a shell and the usual tools.
# Build: docker build -t teamwerk-computer computer/
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 DISPLAY=:99 SCREEN=1280x800x24 HOME=/home/agent

RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb fluxbox x11vnc novnc websockify xdotool imagemagick \
      chromium fonts-dejavu fonts-liberation fonts-noto-color-emoji \
      ca-certificates curl wget git jq unzip zip less nano procps \
      python3 python3-pip python3-venv nodejs npm \
  && rm -rf /var/lib/apt/lists/*

# Runs with the Plush server's user ID (docker run --user) so the mounted work folder stays writable.
# That's why HOME is writable for any ID, and start.sh adds the ID to /etc/passwd. The writable passwd
# grants no privileges: the container runs without capabilities and with no-new-privileges, so setuid has no effect.
RUN mkdir -p /home/agent/work && chmod 1777 /home/agent /home/agent/work && chmod 666 /etc/passwd

# No translate popup, no Google sign-in, no password or card storage in the agent's browser.
# Browser control via the page structure (computer/pw.cjs): playwright-core without its own browser, connects to Chromium over CDP.
# Pinned to 1.60: from 1.62 on Playwright requires Node 20, and Debian bookworm ships Node 18.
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
