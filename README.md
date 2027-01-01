# ACOS: Abacus Cricket Overlay Service

Live scoring, broadcast graphics and score screens for the Abacus Super League (ASL) 2027.

The scorer enters each ball, and the score appears on top of the camera feed in OBS (or vMix, or any switcher that takes a web page). From there it streams to YouTube or any other platform. The same scores appear on the lawn TVs, on phones, and to other systems through an API.

It's built on **[NodeCG](https://github.com/nodecg/nodecg)** 2.8.2, an open-source framework for live broadcast graphics (MIT licence, about 1.3k GitHub stars, used for esports and speedrun broadcasts). NodeCG supplies:
- the dashboard
- live sync to every screen
- saving to disk
- logins
- uploads

This project adds the cricket parts:
- the scoring engine
- the consoles
- the graphics and score screens
- the design system
- roles, the API and the ticker queue

## Documentation

| For | Document |
|---|---|
| Everyone | [Product Overview](docs/ACOS-Docs/product/ACOS-Product-Overview.pdf): what ACOS is, in two pages |
| Everyone | [Release Notes v1.0.3](docs/ACOS-Docs/product/ACOS-Release-Notes-v1.0.3.pdf): what's fixed (each role sees only its own tabs), what's new (team managers) and known limitations; earlier: [v1.0.2](docs/ACOS-Docs/product/ACOS-Release-Notes-v1.0.2.pdf), [v1.0.1](docs/ACOS-Docs/product/ACOS-Release-Notes-v1.0.1.pdf), [v1.0](docs/ACOS-Docs/product/ACOS-Release-Notes-v1.0.pdf) |
| The crew | [Crew Handbook](docs/ACOS-Docs/ASL-Cricket-Crew-Handbook.html), interactive ([PDF](docs/ACOS-Docs/ASL-Cricket-Crew-Handbook.pdf)): roles, set-up, scoring, presenting, match-day runbook |
| Management | [Business Requirements](docs/ACOS-Docs/requirements/ACOS-BRD.pdf) and [Use Cases](docs/ACOS-Docs/requirements/ACOS-Use-Cases.pdf): the locked requirements and every user flow |
| QA | [QA pack](docs/ACOS-Docs/qa/README.md): test plan, test cases workbook, test data |
| Admin | [Deployment Guide](docs/DEPLOYMENT.md): install, passwords, Docker, GitHub Actions, HTTPS |
| Production crew | [Broadcast Guide](docs/ACOS-Docs/BROADCAST-GUIDE.md): cameras, OBS, YouTube |
| Developers | [Architecture](docs/ACOS-Docs/ARCHITECTURE.md) and [API reference](docs/ACOS-Docs/API.md) |

To rebuild the documents after editing their sources:
- **The PDFs in `docs/ACOS-Docs/product`, `docs/ACOS-Docs/requirements` and `docs/ACOS-Docs/qa`:** edit `docs/source/`, then run `python docs/build.py`. This needs Google Chrome.
- **The crew handbook:** edit `docs/handbook/template.html` and run `python docs/handbook/build.py`. It writes the HTML and the PDF to `docs/ACOS-Docs/` (the PDF needs Google Chrome).

## Quick start

```bash
npm install          # once; needs Node.js 20 or newer
npm run setup        # once; turns on the login and prints one password per role (shown once)
npm start            # every time
```

Open **http://localhost:9090** and sign in with a role's username and password. From a tablet on the same network, use `http://<this-pc-ip>:9090`.

After that, everyone changes their own password in the dashboard's **Your account** tab, and the admin resets a forgotten one there: the person gets a one-time password, valid for one sign-in within 24 hours, and then chooses their own. No restart needed.

| Role (username) | Uses |
|---|---|
| `admin` | Everything, including backups, reset, API keys and resetting passwords |
| `scorer` | Scorer panel |
| `presenter` | On air panel: lower thirds, cards, ticker |
| `editor` | Matches, Teams & players, Design studio |

All roles can view the Points table. The server refuses anything outside a role.

Other setup options (for the first set-up, or a lost admin password):
- `npm run setup -- --reset scorer` gives one role a new password, at the next sign-in; add `--password "…"` to choose it yourself.
- `npm run setup -- --reset all` gives every role a new password.
- `npm run setup -- --status` lists the accounts.
- `npm run setup -- --no-login` turns the login off. Use it only for local development.

A one-role reset works at the next sign-in. The first set-up and `--reset all` need a restart.

**Installing on a server or a venue PC** (passwords, HTTPS, keeping it running, firewall): **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**.

**With Docker:**

```bash
docker compose run --rm app npm run setup     # one password per role, printed once
docker compose up -d
```

GitHub Actions tests every push, publishes the image to `ghcr.io`, and can deploy it to your server over SSH. See [Docker and GitHub Actions in DEPLOYMENT.md](docs/DEPLOYMENT.md#docker).

## What's in the dashboard

| Tab | Role that can use it | What it does |
|---|---|---|
| **Scorer** | `scorer` | Ball-by-ball entry from the keyboard (see the keys below). Asks for the new batter and the next bowler with numbered choices. The ball log can edit, insert or delete any earlier entry, as long as the match still follows the Laws (a finished over can't take a 7th legal ball). Also: air delay, Hold air, and tools for retire, penalty, revised target, end of innings and result. |
| **On air** | `presenter` | A live program monitor and one-click graphics: <ul><li>lower thirds: striker, non-striker, bowler, partnership, chase, toss, any player, custom message</li><li>full-screen cards: intro, toss, batting and bowling cards per innings, summary, result with player of the match, points table, playing XI, coming up, leaders</li><li>the ticker queue: messages that **repeat** or play **once**, play next, remove, speed; messages from other programs show where they came from</li><li>the brand mark, flashes on or off, and **TAKE ALL OFF**</li></ul>Keyboard too. |
| **Matches** | `editor` | Fixtures, teams, start time, toss, playing XI and rules (overs, players per side, wides and no-balls, free hit, bowler quota, consecutive overs, last man stands, super over). Also: go live, fill the knockouts from the table. |
| **Teams & players** | `editor` | Team names, scorebug codes, three colours and logo. Squads with photos, roles, captain and keeper. Paste a whole squad at once. **Team managers:** invite each team's manager, approve or send back what they submit, set the squad deadline. |
| **Team page** (`/asl-cricket/team`) | team managers (own password; not the dashboard) | Each team's manager keeps their squad, photos and logo up to date on their phone; nothing goes on air until the editor approves. |
| **Design studio** | `editor` | The whole look, edited live on a draft with a preview: <ul><li>3 scorebug skins and their position and size</li><li>14 colours, fonts (including uploaded ones), corners, opacity, shadow and motion</li><li>flash texts and milestones, what the scorebug shows, the brand mark, card background, and custom CSS</li></ul>Save, load, export and import designs, then **Apply to air**. |
| **Tournament** | everyone views; `editor` changes | Points table with net run rate, results, points for a win, tie and no result. **Backup & settings** (`admin`): download or restore a backup, copy source and screen URLs, API keys, add sample squads, reset. |
| **Assets** (NodeCG) | any signed-in role | Upload team logos, player photos, brand marks, backgrounds and fonts. They appear in the pickers straight away. |

Each role sees only its own tabs, and the dashboard opens on its main screen (scorer: **Scorer**; presenter: **On air**; editor: **Matches**). `admin` sees and can use every tab.

### Scorer keys

| Key | Does |
|---|---|
| `0`–`7` | Runs. `4` and `6` count as boundaries. |
| `W` / `N` / `B` / `L`, then the runs | Wide / no-ball / byes / leg-byes. For a no-ball with byes or leg-byes, press `N`, then `B` or `L`. |
| `R`, then `4` | All-run four (not a boundary). |
| `X` | Wicket. Then use the numbered choices: how out, which batter, runs, fielder. |
| `S` | Swap strike. |
| `U` or `Ctrl`+`Z` | Undo. |
| `1`–`9` | Pick from a list (next batter, next bowler, wicket choices). |
| `Esc` | Cancel. |

### Safeguards

The scoring works the way TV scoring does:
- **Laws enforced.** Every entry is checked by the engine on the server before it's stored. Impossible entries are refused with a plain message, for example a bowler bowling consecutive overs, being out "bowled" on a free hit or off a wide, or runs off a catch.
- **Air delay.** Changes reach the graphics after 1.5 s by default (0–5 s). A slip that is undone inside that window never reaches the stream. **Hold air** freezes the graphics during a review; **Send now** pushes the score at once.
- **Fixes recalculate.** Every match is stored as its list of entries and replayed from the start. Fixing a ball from three overs ago recalculates strike, figures, rates and the result.
- **No double entries.**
  - A double press within 350 ms is ignored.
  - Each entry carries the ball count it expects, so two devices can't score the same ball twice.
  - Keypresses are queued, so fast typing never races itself.
- **Flashes play once.** FOUR, SIX and WICKET flashes play once. Reloading the overlay or undoing a ball never replays one.
- **Backups.** A backup goes to `backups/` every 2 minutes while scoring and at each innings break or result. The newest 200 are kept.

## Graphics (browser sources)

All are 1920 × 1080 and need **no login or key**, so OBS, vMix or a lawn-screen PC can open them directly. They are read-only copies of the NodeCG graphics, kept live through a read-only stream. The **Backup & settings** panel lists them. NodeCG's own addresses (`/bundles/asl-cricket/graphics/…?key=…`) still work too.

| URL | Use |
|---|---|
| `/asl-cricket/graphics/overlay.html` | **The on-air overlay** (transparent): <ul><li>scorebug (strip, corner or ribbon)</li><li>flashes: FOUR, SIX, WICKET, milestones, FREE HIT</li><li>lower thirds and full-screen cards</li><li>ticker and brand mark</li></ul> |
| `…/overlay.html?layers=scorebug,flash` | Split the overlay across OBS sources. The layers are `scorebug`, `flash`, `lower`, `cards` (which includes lower thirds), `ticker` and `brand`. |
| `…/overlay.html?sample=1&bg=checker` | Sample data on a checkerboard, for design checks. Never use it on air. |
| `/asl-cricket/graphics/bigscreen.html` | Opaque full scoreboard for the lawn TVs. Shows the points tables and the next matches between games. |

## Standalone screens, API and ticker

These need no dashboard login.

| URL | Use |
|---|---|
| `/asl-cricket/screens/` | Standalone screens for TVs, laptops and phones, without the video. The screens are `score`, `scorecard`, `table`, `fixtures`, `leaders`, and `rotate`, which takes turns through them. Add `?kiosk=1` on TVs to hide the mouse pointer. |
| `/asl-cricket/api/v1` | The HTTP API: live score, matches, scorecards, ball by ball, teams, players, standings, leaders. It also has a **live event stream** (`/stream`: one event per ball). |
| `POST /asl-cricket/api/v1/ticker` | Adds messages to the ticker queue from another program, for example a future AI commentary service. It needs an API key from **Backup & settings → API keys**. |

Everything is documented in [docs/API.md](docs/ACOS-Docs/API.md), with a worked example of a commentary service. The first version's `/asl-cricket/api/live`, `/fixtures` and `/standings` still work.

## First-run data

The first run loads ASL 2027 from the event blueprint:
- 8 teams in groups A and B, with placeholder names: **rename them** and add logos and squads in Teams & players
- 12 interleaved group matches at 4 overs
- semi-finals at 4 overs, filled from the table: A1st v B2nd, B1st v A2nd
- a final at 5 overs

The overlay's brand mark is the Abacus logo.

## Project layout

```
shared/engine.js        cricket scoring engine: event-sourced, pure, runs in Node and the browser
shared/tournament.js    points table, NRR, knockout slots, player statistics
shared/themes.js        design tokens, presets, validation of every design value
shared/fonts/           Barlow Condensed, Bebas Neue, Source Sans 3 (SIL OFL), bundled so nothing loads from the internet
extension/index.js      server entry point: wires the parts below together
extension/store.js      all state (NodeCG replicants)
extension/views.js      live match view, scorecards, ball log, fixtures
extension/publisher.js  live → air delay → air; points table and stats
extension/ticker.js     the ticker queue and its clock
extension/feed.js       live events for the API stream
extension/apikeys.js    API keys for programs that write
extension/roles.js      who may open which panel and run which action
extension/tabs.js       shows each role only its own dashboard tabs
extension/accounts.js   passwords: sign-in check, change your own, admin reset with one-time passwords
extension/managers.js   team managers: invites, team page sign-in, drafts, the editor's approval
extension/images.js     checks uploaded photos and logos, strips their location data
extension/backups.js    backup files
extension/actions/      what the dashboard can ask the server to do, one file per area
extension/api/          HTTP API, live stream, standalone screens, public media
extension/seed.js       ASL 2027 first-run data
dashboard/              the consoles (plain HTML, CSS, JS)
graphics/               overlay.html, bigscreen.html
screens/                standalone screens (TVs, phones), built on the public API
team/                   the team page for team managers
scripts/setup.mjs       writes cfg/nodecg.json: first role passwords, host, port
Dockerfile, docker/     the app as a container (docker-compose.yml runs it with its data in volumes)
.github/workflows/      GitHub Actions: test, build and publish the image, deploy
tests/                  npm test: engine, tournament, roles, accounts, team managers, and the whole server on a NodeCG stand-in
docs/                   DEPLOYMENT.md; ACOS-Docs/ (guides, crew handbook, product/, requirements/ and qa/ PDFs,
                        workbook, test data); source/ + build.py make the PDFs
```

Saved data lives in `db/` (NodeCG's database), uploads in `assets/` and backups in `backups/`. Copy those three folders to move everything to another PC, or use **Download a backup**.

## Tests

`npm test` runs every test (node:test, no extra packages). They cover:
- **The engine:**
  - strike rotation and overs
  - extras and free hits
  - every dismissal rule, including the 2022 caught law
  - all out, chases, ties and super overs
  - last man stands, retirements, revised targets
  - the playing XI
  - editing history
- **The tournament:** points, net run rate, knockout slots, statistics.
- **The server:**
  - scoring through the dashboard actions and the air delay
  - every API endpoint
  - the live stream (one event per ball, undo as a correction)
  - API keys
  - the ticker queue: once and loop, play next, expiry
- **Passwords and team managers:** password changes and resets, one-time passwords, invites, the team page, uploads, approval and the squad deadline.

## Security notes

- **Logins and roles.** `npm run setup` turns on NodeCG's login with one account per role and stores only a salted scrypt hash of each password in `cfg/nodecg.json`, which is git-ignored. Everyone changes their own password in the **Your account** tab; the admin resets forgotten ones there with a one-time password. Every dashboard action is checked on the server against the role (`extension/roles.js`), and refused if it doesn't come from the app's own dashboard. Graphics use a per-install key in their URL; treat it like a password.
- **Team managers** sign in only on the team page, never the dashboard. Their invite works once; their password is stored as a salted scrypt hash; nothing they enter is public or on air until the editor approves it.
- **On a server.** Use HTTPS through a reverse proxy, and keep the dashboard to the venue's address: see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
- **Network.** The server listens on port 9090 on every network interface so tablets can connect. Keep it on the production LAN, not guest Wi-Fi.
- **Public data.** Reading `/asl-cricket/api/*` and the screens needs no login; they show what's on air, fixtures, squads and tables.
- **Writing through the API** (the ticker) needs an API key. Only a hash of each key is stored, a key can remove only its own messages, each key is limited to 120 changes a minute, and revoking a key stops it at once. The operator sees every API message, marked with the key's name, and can remove it or switch the ticker off.
