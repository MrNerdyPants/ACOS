# Deploying ACOS

This guide covers:
- installing the app, directly or with **Docker**
- creating the sign-in passwords for each role
- keeping it running
- deploying automatically from GitHub with **GitHub Actions**
- making it safe to reach over a network

**What needs a sign-in and what doesn't.** These are public: the OBS overlay and big screen (`/asl-cricket/graphics/…`), the standalone screens (`/asl-cricket/screens/…`), and reading scores through the API (`/asl-cricket/api/v1/…`). They are read-only; nothing can be changed through them. The dashboard needs a role's sign-in, and adding ticker messages through the API needs an API key.

How the app is built: [ARCHITECTURE.md](ACOS-Docs/ARCHITECTURE.md). Using it on the day: the [crew handbook](ACOS-Docs/ASL-Cricket-Crew-Handbook.html).

## 1. Choose where it runs

| | A PC at the venue (recommended for match day) | A cloud server |
|---|---|---|
| Who reaches it | Tablets and the OBS PC on the venue's own network | Anyone you allow, from anywhere |
| If the internet drops | Scoring, graphics and the lawn screens keep working; only the YouTube stream stops | Scoring and graphics stop until it's back |
| Delay | None | A little, from the venue to the server and back |
| Needs | A PC with a fixed local address, the firewall rule in step 6 | A domain name, HTTPS (step 5), an address allow-list for the dashboard |

A common mix: **run the match on a venue PC.** If people outside the venue should see scores, give them a public copy of the screens and API through a proxy (step 5), and keep the dashboard private.

## 2. Install

There are two ways, and both use the same passwords and the same data folders:
- **With Docker:** recommended for servers, and needed for the GitHub Actions deploy. See [Docker](#docker) below.
- **Directly with Node.js:** simplest on a Windows venue PC. Read on.

You need **Node.js 20 or newer** (the LTS version from nodejs.org) and **Git**.

```bash
git clone https://github.com/MrNerdyPants/ACOS.git asl-cricket
cd asl-cricket
npm ci
npm test            # optional: 45 tests, about 15 seconds
```

If npm reports that an install script was blocked, run `npm rebuild better-sqlite3`. That is NodeCG's database driver.

## 3. Create the passwords

There is one sign-in per role. Each person gets only the password for their own role.

| Role | Username | Can use | Can't |
|---|---|---|---|
| **Admin** | `admin` | Everything: all panels, Backup & settings, restore, reset, API keys, resetting other people's passwords | — |
| **Scorer** | `scorer` | Scorer panel: balls, toss, next match, air delay and Hold. Points table (view) | Graphics, design, teams, data |
| **Presenter** | `presenter` | On air panel: lower thirds, full-screen cards, ticker. Points table (view) | Scoring, design, teams, data |
| **Editor** | `editor` | Matches, Teams & players, Design studio, Points table (fill the knockouts, points rules) | Scoring, on-air graphics, Backup & settings |

Run this once on the machine that runs the app:

```bash
npm run setup
```

It prints one password per role, **once**:

```
Dashboard sign-in. Shown ONCE and not stored anywhere: put them in your password manager now.

  Role        Username    Password                  Can use
  Admin       admin       ASL-7kQmz-Xr4pW-c9TfH     Everything, including backups, reset and API keys.
  Scorer      scorer      ASL-…                     Scores the match: balls, toss, next match, air delay.
  Presenter   presenter   ASL-…                     Runs the graphics on air: lower thirds, cards, ticker.
  Editor      editor      ASL-…                     Prepares the event: matches, teams and squads, the on-air design.
```

(These passwords are examples, not real ones.)

- **Save them in your password manager straight away.** Only a salted scrypt hash of each is kept, in `cfg/nodecg.json`, so nobody can read them back: not you, not the app, not anyone with the files. `cfg/nodecg.json` is git-ignored and never goes to GitHub.
- **Then restart the app** (step 4). The first set-up takes effect at start.

### Changing passwords later: in the dashboard

After the first set-up, passwords are managed in the dashboard's **Your account** tab (the last tab; use the › arrow if the tabs don't all fit). No command line, no restart.

| Who | To | How |
|---|---|---|
| Anyone | Change their own password | **Your account → My password**: current password, then the new one twice. At least 12 characters; the current password can't be the new one, earlier ones can. Anyone else signed in with that account is signed out. |
| Admin | Reset someone's forgotten password | **Your account → All accounts → Reset password**. The old password stops working at once and that person is signed out. The admin gets a **one-time password** (for example `OTP-7KQM-2XRP-9DHT`), shown once. |
| The person | Sign in after a reset | Sign in with the one-time password. Every screen then asks for a new password; nothing else works until it's chosen. |

About one-time passwords:
- **They work for one sign-in, within 24 hours.** After that they're useless. If one expires or gets lost, reset again: a new reset replaces the earlier one-time password, which stops working at once.
- **Give them in person or by phone,** never in a group chat.
- **The admin can't reset their own password there.** They change it under My password like everyone else.
- **The admin's list shows each account's state:** Active, One-time password issued (with when it expires), or Choosing a new password. It also lists recent changes: who changed or reset which password, and when. It never shows a password.

### Team managers

Each team's manager can keep their own squad, player photos and logo up to date on the **team page**, `https://<your-address>/asl-cricket/team`, from their phone. The editor approves every change before it goes on air.

1. **Invite:** in **Teams & players**, pick the team and press **Invite manager**. The link is shown once and works once, within 48 hours. Give it to the manager directly.
2. **The manager** opens it, chooses their own password (12+ characters), enters the squad and presses **Submit for approval**.
3. **The editor** sees "Waiting for approval", checks each change before and after, and presses **Approve** (it goes live) or **Send back…** with a note.

- **Squad deadline:** Saturday 6 March 2027, 23:59, one week before the dry run. Change it in **Teams & players → Team managers**. After it, the team page is read-only and invites don't work.
- **Forgotten password, or the link reached someone else:** press **New invite** (it replaces the old link and password) or **Cancel access**. Five wrong passwords lock that team's sign-in for 15 minutes.
- **Where it's kept:** manager passwords and invites as hashes in `cfg/acos-team-managers.json`; photos and logos waiting for approval in `assets/asl-cricket/pending/`. Both are inside the existing folders and Docker volumes, and both are git-ignored. Backups hold the approved teams, not drafts or manager accounts.
- **On a server,** the team page must be reachable from managers' phones. The Caddy example below already allows everything under `/asl-cricket/` from anywhere, while the dashboard stays limited to the venue.

### Changing passwords from the command line

For the first set-up, and for when the admin password itself is lost:

| To | Run |
|---|---|
| Give one role a new password (others keep theirs) | `npm run setup -- --reset scorer` |
| Choose that password yourself (12+ characters) | `npm run setup -- --reset scorer --password "your own long phrase"` |
| New passwords for every role; signs everyone out | `npm run setup -- --reset all` |
| See which accounts exist (never shows passwords) | `npm run setup -- --status` |
| Lost the admin password | `npm run setup -- --reset admin` on the server |

A one-role reset works at the next sign-in, without a restart. `--reset all` and the first set-up need a restart. The roles and their permissions are defined in `extension/roles.js`.

Where passwords are kept: salted scrypt hashes in `cfg/nodecg.json` (passwords from 1.0 are re-stored with scrypt at each account's next sign-in), and who must choose a new password (with a short history) in `cfg/acos-accounts.json`. Both files are git-ignored. Back up the whole `cfg` folder with the rest of the data.

Other setup options:
- `--port 9090` sets the port the app listens on.
- `--host 127.0.0.1` makes it reachable only through a proxy on the same machine (step 5).
- `--no-login` switches the login off. It's for a developer's own laptop only.

## 4. Start it and keep it running

```bash
npm start
```

Open `http://<this-machine>:9090` and sign in with a role's username and password.

To keep it running and restart it after a crash or a reboot:

**Windows (venue PC):** use [pm2](https://pm2.keymetrics.io/).

```powershell
npm install -g pm2
pm2 start npm --name asl-cricket -- start
pm2 save
```

To start it at boot, add `pm2 resurrect` to Task Scheduler ("At log on").

**Linux (server):** use a systemd service, `/etc/systemd/system/asl-cricket.service`:

```ini
[Unit]
Description=ASL cricket app
After=network.target

[Service]
WorkingDirectory=/opt/asl-cricket
ExecStart=/usr/bin/npm start
Restart=always
User=asl
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Then run `sudo systemctl enable --now asl-cricket`. Logs are in `logs/nodecg.log`, or `journalctl -u asl-cricket -f`.

## 5. HTTPS and a public address (servers and shared networks)

The app speaks plain HTTP. On anything but a closed venue network:
- put a reverse proxy in front for **HTTPS**, so passwords and session cookies are encrypted
- **keep the dashboard private**

Run setup with `--host 127.0.0.1` so the app itself is only reachable through the proxy.

[Caddy](https://caddyserver.com) gets and renews the certificate by itself. `/etc/caddy/Caddyfile`:

```caddy
scores.example.com {
	# Public: the overlay and big screen, standalone screens, the read API, logos and photos, and the team page.
	# (Dashboard actions under /asl-cricket/ also need a sign-in, which only the venue can get.)
	@public path /asl-cricket/*
	handle @public {
		reverse_proxy 127.0.0.1:9090
	}

	# Dashboard, graphics and sign-in: only from the venue's internet address
	@venue remote_ip 203.0.113.10/32
	handle @venue {
		reverse_proxy 127.0.0.1:9090
	}

	handle {
		respond "Not available from this network." 403
	}
}
```

With nginx, use the same split. Inside each `location`:
- `proxy_pass http://127.0.0.1:9090;`
- `proxy_set_header Host $host;`
- `proxy_set_header X-Forwarded-Proto $scheme;`
- `proxy_http_version 1.1;`
- `proxy_set_header Upgrade $http_upgrade;` and `proxy_set_header Connection "upgrade";`, for the live dashboard
- `proxy_buffering off;`, for the live stream

The proxy is also the place to limit requests. NodeCG doesn't lock an account after wrong passwords, and ACOS doesn't limit how often the public API and screens are read, so rate-limit `/login` and `/asl-cricket/api` there, for example with nginx's `limit_req`.

## 6. Firewall

- **Venue PC (Windows),** so tablets and the OBS PC can connect, on the private network only:

  ```powershell
  New-NetFirewallRule -DisplayName "ASL cricket" -Direction Inbound -Protocol TCP -LocalPort 9090 -Profile Private -Action Allow
  ```

  Set the venue network to **Private** in Windows settings. Never put the app on guest Wi-Fi.
- **Cloud server:** open only ports 80 and 443 (the proxy). Keep 9090 closed to the outside.

## 7. Connect OBS

In OBS, add a **Browser** source at 1920 × 1080 with:

```
http://<app-address>:9090/asl-cricket/graphics/overlay.html
```

No sign-in or key is needed. **Backup & settings** lists every graphic address:
- the overlay split into layers
- the big screen
- the standalone screens

The page is read-only. It shows exactly what the On air panel puts on air, after the air delay.

## 8. Before the event: checklist

- [ ] `npm test` passes on the machine.
- [ ] `npm run setup` done; the four passwords are in the password manager.
- [ ] Each crew member has signed in once and chosen their own password in **Your account**, or the admin has given them their role's password in person.
- [ ] Every team's squad, photos and logo approved by the squad deadline (6 March, 23:59), whether entered by its manager or by the editor.
- [ ] Each person has signed in with their own role and seen their own panel.
- [ ] The app restarts by itself (pm2 or systemd).
- [ ] HTTPS works (on a server); the dashboard is refused from outside the venue address.
- [ ] OBS overlay loads (`/asl-cricket/graphics/overlay.html`); the lawn screens load (`/asl-cricket/screens/rotate?…&kiosk=1`).
- [ ] An admin has downloaded a backup (Backup & settings). Automatic backups go to `backups/`.
- [ ] API keys exist only for services you run (Backup & settings → API keys).

## Docker

The repository has a `Dockerfile` and a `docker-compose.yml`. The image holds the app only. Everything it writes lives in five volumes, so an image can be replaced on every deploy without losing anything:

| Volume | Holds |
|---|---|
| `cfg` | The role password hashes, the session secret, who must choose a new password, and the team managers' passwords and invites (as hashes) |
| `db` | Teams, matches, scores, designs, API key hashes |
| `assets` | Uploaded logos, photos, fonts |
| `backups` | Automatic backups |
| `logs` | The log file |

On a server with Docker (Docker Engine with the Compose plugin):

```bash
sudo mkdir -p /opt/asl-cricket && cd /opt/asl-cricket
# Put docker-compose.yml from the repository here (copy it, or git clone the repository).
docker compose pull                               # the image GitHub Actions publishes
docker compose run --rm app npm run setup         # one password per role, printed ONCE
docker compose up -d
```

Open `http://<server>:9090`. Day to day:

| To | Run |
|---|---|
| Change a password | In the dashboard: **Your account** (see [step 3](#changing-passwords-later-in-the-dashboard)). No restart. |
| Lost the admin password | `docker compose run --rm app npm run setup -- --reset admin` (works at the next sign-in) |
| See the accounts | `docker compose run --rm app npm run setup -- --status` |
| Watch the log | `docker compose logs -f app` |
| Update to the newest image | `docker compose pull && docker compose up -d` |
| Build the image on the server instead | `docker compose build && docker compose up -d` |
| Copy the backups out | `docker compose cp app:/app/backups ./backups` |

Things to know:
- **It won't start without passwords.** On a fresh server it stops with a message telling you to run setup. For a quick test on your own machine only, `ASL_ALLOW_NO_LOGIN=1` skips this.
- **Inside the container the app always listens on port 9090.** Don't use `--host` or `--port` with setup there. Choose the outside port with `ASL_PORT` in a `.env` file next to `docker-compose.yml`. Behind a reverse proxy on the same server, use `ASL_PORT=127.0.0.1:9090`, so only the proxy can reach it, and point the proxy (step 5) at `127.0.0.1:9090`.
- **It looks after itself.** It runs as an unprivileged user, restarts itself after a crash or reboot (`restart: unless-stopped`), and reports its health to Docker.

## GitHub Actions: test, build and deploy

`.github/workflows/docker.yml` runs on GitHub:

| When | What happens |
|---|---|
| Pull request | Runs the tests and checks the image builds. Nothing is published. |
| Push to `main` | Tests, then publishes the image to GitHub's container registry as `ghcr.io/mrnerdypants/acos:latest` and `:sha-<commit>`, then deploys it to your server if one is set up. |
| Tag `v1.2.3` | Tests, then publishes `:1.2.3` too (no deploy). |
| **Actions → Run workflow** | The same as a push to `main`. |

### Let the server pull the image

GitHub publishes the image as **private** the first time. Either:
- make it public: on GitHub, **your profile → Packages → acos → Package settings → Change visibility**. The image holds the code only, never passwords or data.
- or keep it private: the deploy step signs the server in to the registry on each deploy, so it can pull. For a manual `docker compose pull`, sign in once with `docker login ghcr.io`, using a GitHub token that has `read:packages`.

### Deploy automatically on every push to main

1. **On the server:**
   1. Set it up once as in [Docker](#docker) above: `docker-compose.yml` in `/opt/asl-cricket`, setup run, app started.
   2. Create a user for deploying, in the `docker` group.
   3. Make an SSH key pair just for GitHub (`ssh-keygen -t ed25519 -f asl-deploy -N ""`) and add the public half to that user's `~/.ssh/authorized_keys`.
2. **On GitHub,** in the repository: **Settings → Secrets and variables → Actions → New repository secret**.

   | Secret | Value |
   |---|---|
   | `DEPLOY_HOST` | The server's address |
   | `DEPLOY_USER` | The deploy user |
   | `DEPLOY_SSH_KEY` | The private key (the whole `asl-deploy` file) |
   | `DEPLOY_KNOWN_HOSTS` | The output of `ssh-keyscan -H <server>`, so GitHub only ever talks to your server |
   | `DEPLOY_PORT` | Optional, if SSH isn't on 22 |

   If the folder isn't `/opt/asl-cricket`, add a **variable** (not a secret) `DEPLOY_PATH`.
3. **Push to `main`.** The workflow tests, builds, publishes, then connects to the server and runs `docker compose pull` and `docker compose up -d`. Data and passwords stay in the volumes.

Without `DEPLOY_HOST` the deploy step just says "Nothing deployed". You can still update by hand with `docker compose pull && docker compose up -d`.

**Approval before deploying (optional).** The deploy job uses a GitHub environment called `production`. In **Settings → Environments → production**, add yourself as a required reviewer, and each deploy waits for your approval.

## What the roles do and don't protect

- **They do:**
  - The server checks every action against the person's role and refuses anything outside it, whatever the browser shows.
  - Requests that don't come from the app's own dashboard are refused.
  - Admin actions (restore, reset, team and design changes, API keys) are written to the log with the role that made them.
  - Password changes and resets are written to the log and to the admin's list of recent changes, never with the password itself.
- **They don't cover NodeCG's own tabs.** Every signed-in role can open NodeCG's built-in tabs: Graphics, Mixer, Assets (uploads) and Settings.
- **They don't stop a determined insider.** Someone technical with any role's password could still change on-air state from the browser's developer tools. Roles prevent mistakes and casual misuse. Give each password only to the person who needs it, and reset a role's password (**Your account → All accounts**) when its person changes.
- **Each role is one shared account.** Two scorers share the `scorer` password. If one of them leaves, reset it and tell the other the new one-time password.
