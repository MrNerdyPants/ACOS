# Deploying the ASL cricket app

This guide covers:
- installing the app
- creating the sign-in passwords for each role
- keeping it running
- making it safe to reach over a network

How the app is built: [ARCHITECTURE.md](ARCHITECTURE.md). Using it on the day: the [crew handbook](ASL-Cricket-Crew-Handbook.html).

## 1. Choose where it runs

| | A PC at the venue (recommended for match day) | A cloud server |
|---|---|---|
| Who reaches it | Tablets and the OBS PC on the venue's own network | Anyone you allow, from anywhere |
| If the internet drops | Scoring, graphics and the lawn screens keep working; only the YouTube stream stops | Scoring and graphics stop until it's back |
| Delay | None | A little, from the venue to the server and back |
| Needs | A PC with a fixed local address, the firewall rule in step 6 | A domain name, HTTPS (step 5), an address allow-list for the dashboard |

A common mix: **run the match on a venue PC.** If people outside the venue should see scores, give them a public copy of the screens and API through a proxy (step 5), and keep the dashboard private.

## 2. Install

You need **Node.js 20 or newer** (the LTS version from nodejs.org) and **Git**.

```bash
git clone https://github.com/MrNerdyPants/ACOS.git asl-cricket
cd asl-cricket
npm ci
npm test            # optional: 30 tests, about 5 seconds
```

If npm reports that an install script was blocked, run `npm rebuild better-sqlite3`. That is NodeCG's database driver.

## 3. Create the passwords

There is one sign-in per role. Each person gets only the password for their own role.

| Role | Username | Can use | Can't |
|---|---|---|---|
| **Admin** | `admin` | Everything: all panels, Backup & settings, restore, reset, API keys | — |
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

- **Save them in your password manager straight away.** Only a scrambled hash of each is kept, in `cfg/nodecg.json`, so nobody can read them back: not you, not the app, not anyone with the files. `cfg/nodecg.json` is git-ignored and never goes to GitHub.
- **Then restart the app** (step 4). Password changes take effect at start.

### Changing passwords later

| To | Run |
|---|---|
| Give one role a new password (others keep theirs) | `npm run setup -- --reset scorer` |
| Choose that password yourself (12+ characters) | `npm run setup -- --reset scorer --password "your own long phrase"` |
| New passwords for every role; signs everyone out | `npm run setup -- --reset all` |
| See which accounts exist (never shows passwords) | `npm run setup -- --status` |
| Lost the admin password | `npm run setup -- --reset admin` on the server |

Restart the app after any change. The roles and their permissions are defined in `extension/roles.js`.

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
	# Public: standalone screens, the read API (the ticker API needs a key), logos and photos
	@public path /asl-cricket/api/* /asl-cricket/screens/* /asl-cricket/media/*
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

The proxy is also the place to limit sign-in attempts. NodeCG doesn't lock an account after wrong passwords, so rate-limit `/login` there, for example with nginx's `limit_req`.

## 6. Firewall

- **Venue PC (Windows),** so tablets and the OBS PC can connect, on the private network only:

  ```powershell
  New-NetFirewallRule -DisplayName "ASL cricket" -Direction Inbound -Protocol TCP -LocalPort 9090 -Profile Private -Action Allow
  ```

  Set the venue network to **Private** in Windows settings. Never put the app on guest Wi-Fi.
- **Cloud server:** open only ports 80 and 443 (the proxy). Keep 9090 closed to the outside.

## 7. Connect OBS

1. Sign in as **admin** and open the **Graphics** tab (top right).
2. Copy the overlay address. It ends in `?key=…`.
3. In OBS, add a **Browser** source with that address, at 1920 × 1080.

The key works like a password for the graphics. Don't post it in chats or screenshots. The big screen and the standalone screens are covered in the README.

## 8. Before the event: checklist

- [ ] `npm test` passes on the machine.
- [ ] `npm run setup` done; the four passwords are in the password manager.
- [ ] Each person has signed in with their own role and seen their own panel.
- [ ] The app restarts by itself (pm2 or systemd).
- [ ] HTTPS works (on a server); the dashboard is refused from outside the venue address.
- [ ] OBS overlay loads; the lawn screens load (`/asl-cricket/screens/rotate?…&kiosk=1`).
- [ ] An admin has downloaded a backup (Backup & settings). Automatic backups go to `backups/`.
- [ ] API keys exist only for services you run (Backup & settings → API keys).

## What the roles do and don't protect

- **They do:**
  - The server checks every action against the person's role and refuses anything outside it, whatever the browser shows.
  - Requests that don't come from the app's own dashboard are refused.
  - Admin actions (restore, reset, team and design changes, API keys) are written to the log with the role that made them.
- **They don't cover NodeCG's own tabs.** Every signed-in role can open NodeCG's built-in tabs: Graphics, Mixer, Assets (uploads) and Settings.
- **They don't stop a determined insider.** Someone technical with any role's password could still change on-air state from the browser's developer tools. Roles prevent mistakes and casual misuse. Give each password only to the person who needs it, and reset a role's password when its person changes.
