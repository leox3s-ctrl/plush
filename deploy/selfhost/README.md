# Self-hosting Plush

Plush is open source (AGPL-3.0). Whoever uses it runs it themselves: on their own server (Ubuntu/Debian) or on a Mac
with Docker Desktop. There's nothing to buy and no key; every installation gets all updates.
The guide lives at https://useplush.com/install (`web/src/site.tsx`).

## Building blocks

| Part | Where |
|---|---|
| Install script (`curl -fsSL https://useplush.com/install.sh \| sudo bash`) | `web/public/install.sh`, served from useplush.com after the Vercel build |
| App image `ghcr.io/useplush/plush` | `Dockerfile`, built by `.github/workflows/images.yml` |
| Computer image `ghcr.io/useplush/plush-computer` | `computer/Dockerfile`, same workflow |
| Container startup | `deploy/selfhost/entrypoint.sh` (starts `dist/index.js`) |
| Bundled server | esbuild in the `Dockerfile`: `server/` + `scripts/passwort.ts` → `dist/*.js`, minified, no comments or tests |
| Local accounts | `server/selfhost.ts` (on with `TEAMWERK_SELFHOST=1`, preset in the image) |
| "New version available" notice | `server/update.ts` reads the `org.opencontainers.image.revision` label of `:latest` on ghcr.io every hour and compares it with `PLUSH_VERSION`; banner for admins in `web/src/update.tsx`. Turn off with `PLUSH_UPDATE_CHECK=0` |
| One-click update | `startUpdate()` in `server/update.ts`: finds its own container via the Compose labels (project/service `plush`, install folder), pulls the new image and starts the helper container `plush-updater` from it, which runs `docker compose up -d plush`. Only works for installs done with install.sh |
| Password reset | `scripts/passwort.ts`: `plush passwort name@company.com` or `docker compose exec plush npm run passwort -- name@company.com` |

## How it works

- **Sign-in:** accounts in `<data>/accounts.json` (scrypt), session as its own JWT (30 days). The first account becomes admin;
  after that only people invited under "Members" get in. No emails are sent.
- **Forgotten password:** since no emails are sent, the operator sets a new password on the server:
  `docker compose exec plush npm run passwort -- name@company.com` (or short: `plush passwort name@company.com`).
  The script prints a random password and signs out all devices of that account.
- **Claude:** on your own server a Claude subscription is allowed (`claude setup-token`), since everyone uses their own.
  On the shared server (gateway, additional teams) it stays with the API key (`server/tenant.ts`).
- **Agent computers:** Plush starts them as sibling containers through the Docker socket. That's why the data folder
  sits at the same path inside the container as on the host, and on Linux Plush runs in the host network (the live view connects
  to 127.0.0.1). On a Mac: `TEAMWERK_VNC_HOST=host.docker.internal`.
- **Sandbox:** the container runs `privileged` so bubblewrap can confine the agents' commands.

## Optional

- **Agent mail:** your own Resend account, values `RESEND_API_KEY`, `AGENT_MAIL_DOMAIN`, `RESEND_WEBHOOK_SECRET` in `/opt/plush/.env`
  (install.sh creates them empty and passes them on to Plush). Unless all three are set, it stays off. Nothing goes through our Resend.
- **Calls:** your own Twilio account, entered in Plush itself (Settings, "call me for approvals"). Only on a server, not on localhost.
- **Apps:** your own Composio account. The admin pastes the key in Plush under Connections (stored in `secrets.json`); `COMPOSIO_API_KEY` in `.env` still works as a fallback.

## One-time setup

1. After the first run of `images.yml`: set both packages to "Public" on GitHub under Packages → Package settings.

## Testing locally

```bash
docker build -t plush:test .
PLUSH_IMAGE=plush:test bash web/public/install.sh   # Mac: creates ~/plush, runs at http://localhost:4321
```
