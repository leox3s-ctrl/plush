# Developing Plush

Notes for anyone working on the code. For the overview, see the [README](../README.md).

## Running it

```bash
npm install
npm run dev
```

Then open http://localhost:4321 (landing page) or http://localhost:4321/app (the app) in your browser.

`npm run dev` builds the UI and starts the server. `npm start` only starts the server.

## What the agents run on

Under the AI provider settings you pick one of three options:

- **Claude subscription on this machine**: uses the Claude Code login. Nothing to enter.
- **Subscription token for a server**: a token from `claude setup-token`, meant for a VPS.
- **Anthropic API key**: billed per token.

Keys and tokens are stored in `data/secrets.json` on the machine the server runs on.

## Layout

- `server/index.ts`: API endpoints, live events, scheduler for recurring tasks, webhooks
- `server/runtime.ts`: agent runs via the Claude Agent SDK, approvals, handoffs, autopilot
- `server/store.ts`: data in `data/db.json`
- `server/groups.ts`: group chats: several agents take turns talking to each other in their role (moderator, critic, ideas …), @Name brings someone in directly
- `server/notify.ts`, `server/telegram.ts`: Telegram bot for approvals and for chatting with the agents (long polling, no open port)
- `web/src`: the UI (React). `web/index.html` is the public landing page at `/` (`landing.tsx`), `web/app.html` is the app at `/app`

Each agent has its own working folder under `data/workspaces/`.

## Sign-in

Login, sign-up, confirmation email, resending it and password reset all go through
Supabase Auth (`web/src/auth.ts`, `web/src/login.tsx`). The server checks the access token
(`server/auth.ts`) and only lets in addresses listed in `TEAMWERK_ALLOWED_EMAILS`. Anyone can
sign up, but only people on the list get access.

Setup: copy `.env.example` to `.env` and fill it in. In Supabase, under
Authentication → URL Configuration, set the Site URL and allow `<your-domain>/**` as a Redirect URL
(for local work also `http://localhost:4321/**`). For real email delivery, add your own SMTP server;
Supabase's built-in sending only manages a few emails per hour.

Without these variables Plush runs as before without sign-in, but then only on `127.0.0.1`.

## Members

On the "Members" page (top of the sidebar) an admin invites more people by email (`web/src/members.tsx`,
`/api/members` endpoints in `server/index.ts`). Plush doesn't send any email: the invite link
(`/app?einladung=1`) is copied to the clipboard. Anyone who signs up with the invited address and
confirms it is in. The list is stored in `data/db.json`.

- **Admin**: everything, plus Members, Models, Connections, Vault, Autonomy and Settings.
- **Member**: give tasks, decide on approvals, maintain Knowledge and Automations.

Anyone listed in `TEAMWERK_ALLOWED_EMAILS` is always an admin and can only be removed there. The server
checks permissions; with sign-in enabled, the log, chat and approvals show the person's name instead of "You".

## Multiple teams (separate accounts)

On the server, the gateway runs in front (`server/gateway.ts`, `npm run gateway`). Anyone who signs up and
isn't in a team yet gets their own empty team: a separate Plush process with its own
data folder (`/var/lib/teamwerk-teams/<id>`), its own Claude Code folder and its own agent computers.
The gateway checks the Supabase token, looks up the team (own team first, then invitations) and passes the
request through, including live updates and the live screen view. Webhooks and OAuth callbacks carry the team ID
at the front of the path (`server/tenant.ts`).

- The **main team** is the original installation (`TEAMWERK_DATA`, admins from `TEAMWERK_ALLOWED_EMAILS`).
- **Additional teams** only run with their own API key or their own endpoint, never with the server's Claude
  subscription or login. They share Composio (`COMPOSIO_API_KEY`), with separate accounts.
- `TEAMWERK_MAX_TEAMS` limits the number of additional teams (service: 5), `TEAMWERK_OPEN_SIGNUP=0` turns off
  open sign-up (then it's invite-only, as before).

## Google services via Google sign-in

Gmail, Google Calendar, Google Drive and Gmail (Google MCP) connect with one click: pick a Google account,
allow access, done. For this, Plush has its own OAuth client at Google. Without it,
Plush falls back to "eigene App eintragen" (enter your own app) and the Gmail entry reports that it's missing.

- **Gmail** (`server/google.ts`) runs over IMAP/SMTP with XOAUTH2, so it uses the same tools as any
  other mailbox (`server/mail.ts`): read, move, drafts, send after approval.
- **Calendar, Drive, Gmail MCP** run through Google's MCP servers (`server/oauth.ts`) with the same client.
- Refresh tokens are stored in `data/secrets.json` (`googleTokens` or `connectorOAuth`), never in the browser.
  Access tokens are renewed shortly before they expire. "Remove" revokes access at Google.

### Setting up in the Google Cloud Console (once per Plush installation)

1. At [console.cloud.google.com](https://console.cloud.google.com), create a project, e.g. "Plush".
2. Under "APIs & Services › Library", enable: Gmail API, Google Calendar API, Google Drive API.
   If a service later reports "API not enabled", the message says what's still missing.
3. "Google Auth Platform › Branding": app name, support address. "Audience": External, status "Testing",
   add your own Google addresses as test users.
4. "Data Access": add scopes: `https://mail.google.com/`, `openid`, `email`,
   `calendar.readonly`, `calendar.events`, `drive.readonly`, `drive.file`
   and for Gmail MCP `gmail.readonly`, `gmail.compose`, `gmail.labels`.
5. "Clients › Create client", type **Web application**. Authorized redirect URIs:
   - local: `http://localhost:4321/api/oauth/callback` (exactly like this; to Google, `127.0.0.1` is a different address)
   - server: `https://<your-server-domain>/api/oauth/callback`
   - `https://teamwerk.vercel.app/api/oauth/callback` only if `/api` there ever gets forwarded to the server.
     Today Vercel only hosts the UI, so the sign-in has to land on the server's address.
6. Set the client ID and secret as environment variables on the server and restart:
   `GOOGLE_CLIENT_ID=…` and `GOOGLE_CLIENT_SECRET=…` (locally in `.env` or at startup, on the VPS in
   `/etc/teamwerk.env`). The secret never goes into the UI or the repo.

As long as these two values are missing, the app shows the Google tiles as "Coming soon" and leaves them out of
onboarding. Nobody on the team has to create their own OAuth client. The note about the missing
variables only appears in the server log.

### Catches before going live

- **Testing mode**: at most 100 listed test users, and all of them see the warning screen "Google hasn't verified
  this app". In testing mode, refresh tokens expire after **7 days**: the connection then shows
  "Login needed" and needs a click on "Log in".
- **Verification**: `https://mail.google.com/`, `drive.readonly` and `gmail.readonly` are *restricted*
  scopes at Google. For real users the app needs verification (privacy policy,
  verified domain, demo video) plus a yearly security assessment (CASA) by an
  approved assessor. That costs money and takes weeks. Calendar is only *sensitive* (verification without the assessment),
  `drive.file` is not an issue.
- **Broad Gmail scope**: IMAP/SMTP only works with `https://mail.google.com/` (full access, including
  permanent deletion; Plush agents still don't delete anything). During review Google asks for the
  narrowest scope. If they require `gmail.modify` + `gmail.send`, `server/mail.ts` has to be switched to the
  Gmail API for Gmail. That doesn't change the assessment, since those scopes are restricted too.
- **Google Workspace**: the admin can block third-party apps or IMAP; sign-in then fails
  with a message in Plush.

### Without your own Google client: Composio

Instead of its own OAuth client, Plush can use Composio (composio.dev). Composio has its own verified
apps; Gmail, Google Calendar and Google Drive are then one click for everyone on the team: "Connect",
pick a Google account, done. Users don't see anything of Composio (`server/composio.ts`).

With the key, about 50 more services with one-click sign-in also show up, such as Outlook, Teams,
OneDrive, HubSpot, Salesforce, Instagram or Google Sheets (entries with `auth: 'composio'` in
`server/catalog.ts`). Slack, Asana, Zoom and LinkedIn then no longer need their own app. Without the key,
these entries are hidden.

1. At [composio.dev](https://composio.dev), create an account and generate an API key in the project.
2. Paste it in Plush under Connections (box at the top, admins only). Plush checks it with Composio and stores it
   in `data/secrets.json` (`composioKey`); no restart needed. Alternatively set `COMPOSIO_API_KEY` in the environment
   (e.g. `/etc/teamwerk.env`); a key entered in the app wins.

- If `GOOGLE_CLIENT_ID` is set, your own client wins. Composio is only used without it.
- The key stays on the server. It only goes to Composio as a header, never to the browser or the agents.
- Composio doesn't learn any names, only a random ID for this installation. "Remove" deletes the account
  at Composio and revokes access at the service.
- Tool calls go through Plush's approvals like any other connection.
- **Privacy:** emails, calendar events, files and all other access through Composio are processed in the US. For
  businesses in the EU this needs a data processing agreement (DPA) with Composio and a safeguarded transfer to the US.

Custom MCP servers that expect the token in a header other than `Authorization: Bearer` go under
"Connections › Custom", using "Header for the token" (e.g. `x-api-key`).

## Commands and the agent's own computer

**Commands** (`shell` tool): Bash runs in Claude Code's sandbox (macOS: Seatbelt, Linux: bubblewrap).
A command can only read and write in its own working folder, can't see `data/`, `auth.env`, `~/.ssh` or
`~/.claude`, and gets no keys from the environment. If the sandbox is missing, no command runs at all instead of running
unprotected. So on Linux, first run: `sudo apt install bubblewrap socat`.

**Own computer** (`computer` tool, replaces "Commands"): each agent gets a Docker container with a
Linux desktop, Chromium, Python and Node (`server/computer.ts`, image built from `computer/`). Plush, the keys and
the Autonomy settings stay on the host; only the tools run in the container (`shell`, `screenshot`, `click`, `type`,
`key`, `scroll`, `open_url`). Only the agent's own working folder is mounted. The container starts on the first call
and stops after 10 minutes without calls; deleting the agent removes it.

```bash
docker build -t teamwerk-computer computer/
```

**Live view:** the "Screen" tab on the agent shows its computer live (noVNC, `web/src/screen.tsx`). The default
is watching; with "Take control", mouse and keyboard go to the computer, for example to log in somewhere yourself
without giving the agent a password. noVNC is bound to 127.0.0.1 only; the UI reaches it through a
WebSocket proxy behind the sign-in (`server/vnc.ts`), which also checks the Origin. A reverse proxy in front has to
pass WebSockets through (`Upgrade`/`Connection` headers). While someone is watching, the computer doesn't stop.

Configurable via environment: `TEAMWERK_COMPUTER_IDLE_MIN` (10), `TEAMWERK_COMPUTER_MEMORY` (1g),
`TEAMWERK_COMPUTER_CPUS` (1), `TEAMWERK_COMPUTER_IMAGE` (teamwerk-computer).

## Running on a VPS

With sign-in enabled (see above), the server can run with `HOST=0.0.0.0`, but it should still sit behind
HTTPS (reverse proxy). Without sign-in it refuses to start on any address other than localhost.

Vercel only hosts the UI (`vercel.json`). The server needs a long-running
process with a file system, so it doesn't run on Vercel.

## Desktop app (Mac)

The `desktop/` folder contains a thin client (Tauri): a main window with the app from the server, a menu bar item with open
approvals and a quick task (`/app/tray`, `web/src/tray.tsx`), and notifications for new requests. Details and building:
`desktop/README.md`.
