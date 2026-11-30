<p align="center">
  <img src="docs/images/banner.jpg" alt="Plush: a team of AI agents on your own server" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-1d1512?style=flat-square" alt="License: AGPL-3.0"></a>
  <a href="https://useplush.com/install"><img src="https://img.shields.io/badge/install-one%20command-f0a27a?style=flat-square" alt="Install"></a>
  <img src="https://img.shields.io/badge/runs%20on-Docker-c9a4dc?style=flat-square" alt="Runs on Docker">
  <img src="https://img.shields.io/badge/lang-English%20%7C%20Deutsch-e9b4bf?style=flat-square" alt="English and German">
</p>

<p align="center">
  <a href="https://useplush.com">Website</a> ·
  <a href="https://useplush.com/install">Install</a> ·
  <a href="https://useplush.com/guides">Guides</a> ·
  <a href="docs/entwicklung.md">Developer notes</a>
</p>

---

Plush gives you a small team of AI agents that live on a server you control. You write what you need in one
input box. A coordinator splits it into steps and hands them to the right agent: one researches, one writes,
one handles outreach. Before anything leaves the building, like an email, a post or a payment, the agent stops
and asks you.

It runs on your own Claude subscription or an API key from one of about 20 providers. Your data, keys and
conversations stay on your server.

<p align="center">
  <img src="docs/images/peek.jpg" alt="Research agent comparing competitor pricing, with a five-step plan and live sources" width="90%">
</p>

## What it does

- **One input box for everything.** Type the job. Plush picks the agent, writes a plan and shows each step as it
  happens. You can keep writing while it works.
- **Asks before it acts.** Sending mail, posting, calling or spending money goes through an approval. You see the
  draft and decide: send, edit or decline. Approvals also arrive on your phone, in the Mac menu bar or via Telegram.
- **Each agent has its own computer.** A Linux desktop in a Docker container with a browser, Python and Node. You
  can watch it live and take over the mouse when you need to log in somewhere yourself.
- **Connects to your tools.** Gmail, Google Calendar and Drive, Outlook, Slack, HubSpot and around 170 more
  services through Composio, plus any MCP server you add.
- **Its own email address and phone line.** Each agent can get an address (via Resend) and call you about
  urgent approvals (via Twilio). Both are optional and use your own accounts.
- **Remembers what matters.** A shared knowledge base, notes per agent, and feedback that shapes the next run.
- **Runs on a schedule.** Automations for daily reports, inbox triage or anything that should happen without you.
- **Talk to it.** Voice messages are transcribed on your server with whisper.cpp. Nothing goes to a third party.
- **Use it from Claude.** Plush exposes an MCP server, so Claude (or any MCP client) can hand jobs to your team.

<p align="center">
  <img src="docs/images/approval.jpg" alt="The Content agent waits for approval before sending a launch email to 214 beta testers" width="90%">
</p>

## Install

You need a server with Ubuntu 24.04 or Debian 12 (at least 2 cores and 4 GB RAM) or a Mac with Docker Desktop.

```bash
curl -fsSL https://useplush.com/install.sh | sudo bash
```

The script installs Docker if needed, pulls the images from `ghcr.io/useplush`, and starts Plush. Then:

1. Open the address it prints and create the first account. That account is the admin.
2. Connect Claude (subscription token from `claude setup-token`) or paste an API key.
3. Invite your team under **Members**.

Plush updates itself when a new version is out. You can turn that off in **Settings → General → Updates** or
run `plush update` by hand.

No server yet? [useplush.com/install](https://useplush.com/install) can create one at Hetzner for you with a
single click, using your own Hetzner account.

### Forgot your password?

There is no mail server in a fresh install, so password resets happen on the server:

```bash
sudo plush passwort you@example.com
```

## Run it locally

```bash
git clone https://github.com/leox3s-ctrl/teamwerk.git plush
cd plush
npm install
npm run dev
```

Open http://localhost:4321/app. Without login configured, Plush only listens on `127.0.0.1`.

To give agents their own computer locally, build the sandbox image once:

```bash
docker build -t teamwerk-computer computer/
```

## How it's built

| Part | Where |
|---|---|
| Server (Hono, Claude Agent SDK) | `server/` |
| Web app and website (React, Vite) | `web/src/` |
| Agent computers (Linux desktop, noVNC) | `computer/` |
| Mac app (Tauri) | `desktop/` |
| iPhone app (SwiftUI) | `ios/` |
| Docker image and installer | `Dockerfile`, `web/public/install.sh`, `deploy/selfhost/` |

Agent runs use the Claude Agent SDK. Shell commands run inside Claude Code's sandbox (Seatbelt on macOS,
bubblewrap on Linux) and only see the agent's own workspace. Data lives in a plain folder on disk, no database
server needed.

The internal name is still `teamwerk`, which is why you'll see it in paths and environment variables. Code
comments and developer notes are in German. More detail in [docs/entwicklung.md](docs/entwicklung.md).

## Contributing

Issues and pull requests are welcome. For bigger changes, open an issue first so we can talk about it before you
spend time on it.

```bash
npm run typecheck
npm test
```

## License

Plush is free software under the [GNU Affero General Public License v3.0](LICENSE). You can use, change and
host it, also commercially. If you offer a modified version to others over a network, you have to publish your
changes under the same license.
