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

You write what you need in one box. Plush figures out who on the team should do it, makes a plan and gets
going. One agent digs through pricing pages, another turns the findings into a one-pager, a third drafts the
email. You can watch every step or go make coffee.

<p align="center">
  <img src="docs/images/peek.jpg" alt="Research agent comparing competitor pricing, with a five-step plan and live sources" width="90%">
</p>

The part we care about most: nothing leaves without you. When an agent wants to send an email, post something
or call someone, it stops and shows you the draft. You send it, change it or tell it what's off.

<p align="center">
  <img src="docs/images/approval.jpg" alt="The Content agent waits for approval before sending a launch email to 214 beta testers" width="90%">
</p>

Each agent gets its own little Linux computer with a browser, so it can actually click through websites
instead of guessing. You can watch it live and grab the mouse when something needs your login. Plush talks to
your mail, calendar and the tools your team already uses, and it runs on your own Claude subscription or an API
key. Everything stays on your server.

<p align="center">
  <img src="docs/images/apps-coming.svg" alt="Plush for Mac and iPhone, TestFlight beta in a few days" width="100%">
</p>

The Mac app (approvals right in the menu bar) and the iPhone app are almost ready. The TestFlight beta opens in
the next few days. Watch this repo to get notified.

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

## Under the hood

A Node server (Hono and the Claude Agent SDK) in `server/`, the React app and website in `web/src/`, the agent
computers in `computer/`, and thin native shells for Mac (`desktop/`, Tauri) and iPhone (`ios/`, SwiftUI). Agent
shell commands run in Claude Code's sandbox and only see their own folder. Data is a plain folder on disk, no
database server.

The internal name is still `teamwerk`, so you'll see it in paths and environment variables. Code comments and
the developer notes in [docs/entwicklung.md](docs/entwicklung.md) are in German.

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
