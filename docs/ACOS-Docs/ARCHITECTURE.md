# How ACOS is built

ACOS (Abacus Cricket Overlay Service) is the live scoring and broadcast graphics app for ASL 2027.

This is for developers who will change or extend the app. It explains:
- the parts and how data moves between them
- the decisions behind them
- where new features plug in

For using the app on the day, see the [crew handbook](ASL-Cricket-Crew-Handbook.html). For the HTTP API, see [API.md](API.md). To install it on a server, with passwords per role, see [DEPLOYMENT.md](../DEPLOYMENT.md).

## In one paragraph

The scorer presses a key for each ball. The server checks the entry against the Laws of Cricket, stores it, and recalculates the match from its list of entries. A copy of the result waits for the **air delay** (1.5 s by default) and then goes to everything that shows the score:
- the OBS overlay
- the standalone screens
- the public API and its live event stream

Other programs, for example a future AI commentary service, read the API, listen to the stream, and can post messages to the ticker queue with an API key.

## The big picture

```mermaid
flowchart LR
  subgraph Dashboard["Dashboard (NodeCG login, one per role)"]
    Scorer[Scorer panel]
    OnAir[On air panel]
    Setup[Matches · Teams · Design · Settings]
  end

  subgraph Server["Server: extension/"]
    Actions[actions/*<br/>role check, then<br/>validate every change]
    Store[(store.js<br/>replicants, saved to db/)]
    Engine[[shared/engine.js<br/>replays a match]]
    Publisher[publisher.js<br/>live → air delay → air]
    Ticker[ticker.js<br/>queue + clock]
    Feed[feed.js<br/>ball · status · correction…]
    API[api/<br/>REST · stream · screens]
  end

  Scorer -- send('score') --> Actions
  OnAir -- send('graphics:set'), send('ticker:add')… --> Actions
  Setup --> Actions
  Actions --> Store
  Actions -. checks with .-> Engine
  Store --> Publisher
  Publisher -. uses .-> Engine
  Publisher -- air --> Overlay[OBS overlay<br/>graphics/overlay.html]
  Publisher -- air --> Feed
  Ticker --> Store
  Feed --> API
  Store --> API
  API --> Screens[Standalone screens<br/>TVs · phones]
  API --> Others[Other programs<br/>website · vMix · AI service]
  Others -- POST /ticker with key --> API
  API --> Ticker
```

Three rules hold everywhere:

1. **One source of truth.** A match is stored only as its list of scoring entries. Every number (score, figures, strike, rates, result) is recalculated from that list by `shared/engine.js`. Nothing can drift out of step, and fixing a ball from three overs ago fixes everything after it.
2. **Data flows one way.** A change goes in through an action and lands in stored state. The publisher rebuilds the views, and the screens follow. Graphics and screens never write match data.
3. **The server checks everything.** Panels send requests (`POST /asl-cricket/actions/<name>`). The server first checks the signed-in role (`extension/roles.js`), then validates the request before storing anything. A panel with a bug, two tablets at once, or a person in the wrong role can't store an impossible match or change something that isn't theirs.

## Folder map

| Folder or file | What it is |
|---|---|
| `shared/engine.js` | The cricket scoring engine. Pure functions, no I/O; runs in Node and the browser. `compute(match)` replays the entries and returns the full state. |
| `shared/tournament.js` | Points tables with net run rate, knockout slots, player statistics. |
| `shared/themes.js` | The on-air design as data (colours, fonts, skin, flashes), with `normalize()` to check every value. |
| `extension/index.js` | Server entry point. NodeCG calls it once; it wires the parts below together. |
| `extension/store.js` | Every piece of state, as NodeCG Replicants. |
| `extension/views.js` | Read models: the live match view, scorecards, ball log, fixture rows. |
| `extension/publisher.js` | Rebuilds `live`, `air`, `standings` and `stats` when data changes; runs the air delay. |
| `extension/ticker.js` | The ticker queue and its playback clock. |
| `extension/feed.js` | Turns air updates into events (`ball`, `status`, …) for the live stream. |
| `extension/apikeys.js` | API keys for programs that write through the API. |
| `extension/roles.js` | The roles (admin, scorer, presenter, editor): which panels each may open and which actions each may run. |
| `extension/tabs.js` | Trims NodeCG's dashboard page as it's sent, so each role sees only its own tabs, in the order of its `panels` list (the first opens). The admin sees every tab. |
| `extension/accounts.js` | Passwords: the sign-in check NodeCG runs, changing your own password, the admin's reset with a one-time password, signing other sessions out. |
| `extension/managers.js` | Team managers: invites, team page sign-in and lock-out, drafts, uploads waiting for approval, the editor's approval, the squad deadline. |
| `extension/images.js` | Checks an uploaded photo or logo from its bytes (JPEG, PNG, WebP; size in pixels) and strips location and other metadata, without decoding it. |
| `extension/backups.js` | Backup snapshots and the automatic backup files. |
| `extension/actions/` | What the dashboard can ask the server to do: one file per area (scoring, matches, teams, design, graphics, data). |
| `extension/api/index.js` | HTTP routes: API v1, the live stream, version-0 routes, standalone screens, public media, and the role-checked dashboard actions (`/actions/<name>`, `/me`). |
| `extension/api/account.js` | The **Your account** tab's routes: change my password; admin: list accounts, reset a password. |
| `extension/api/team.js` | The team page's routes (`/asl-cricket/team/…`): invite, sign-in, the draft, uploads, submit, and waiting uploads for the manager and the crew. |
| `team/` | The team page for team managers: plain HTML, CSS and JavaScript, made for phones. |
| `extension/api/public.js` | The public JSON shapes. This is the contract other programs rely on. |
| `extension/api/public-graphics.js` | The OBS overlay and big screen without a login: the same pages, fed by a read-only stream. |
| `dashboard/` | The operator consoles (plain HTML, CSS and JS, no build step). |
| `graphics/` | `overlay.html` (OBS browser source) and `bigscreen.html`. `js/public-nodecg.js` stands in for NodeCG's browser API on the public copies. |
| `screens/` | Standalone screens (score, scorecard, table, fixtures, leaders, rotate). Uses only the public API. |
| `tests/` | `node --test`: engine, tournament, roles, and the whole server on a stand-in for NodeCG. |
| `docs/` | Guides (`*.md`), the crew handbook, and the PDFs for the product, requirements and QA, built from `docs/source/` by `docs/build.py`. |
| `Dockerfile`, `docker-compose.yml`, `docker/` | The app as a container; data in volumes. See [DEPLOYMENT.md](../DEPLOYMENT.md#docker). |
| `.github/workflows/docker.yml` | GitHub Actions: test, build and publish the image, deploy to a server. |

There is no build step anywhere: every file is the code that runs. Every file starts with a comment saying what it does.

## State: what is stored

All state lives in **NodeCG Replicants** (`extension/store.js`). A replicant is a value that the server and every open panel and graphic share. A change made anywhere reaches everyone in milliseconds. Saved replicants go into NodeCG's SQLite database, `db/nodecg.sqlite3`, within a tenth of a second of a change (NodeCG's default). On top of that, `backups.js` writes the whole tournament to a JSON file in `backups/` every 2 minutes while anything changes and at every innings break and result (newest 200 kept). A restore accepts files up to 10 MB; a whole tournament is about 60 KB.

| Replicant | Saved | Written by | What it holds |
|---|---|---|---|
| `teams` | yes | actions/teams | Teams with colours, logo and squad |
| `matches` | yes | actions/matches, actions/scoring | Fixtures, rules, toss, playing XI, and the **list of scoring entries** |
| `tournament` | yes | actions/matches | Name, venue, points for a win, tie and no result, default rules |
| `liveMatchId` | yes | actions/matches | The match the scorer and graphics follow |
| `theme`, `themeDraft`, `themePresets` | yes | actions/design (Editor) | The on-air look, the Design studio's draft, saved designs |
| `graphics` | yes | actions/graphics (Presenter) | Which lower third or card is on air, toggles, auto-hide times |
| `ticker` | yes | ticker.js only | On/off, speed, the queue, what's crawling now, saved messages |
| `settings` | yes | actions/scoring (Scorer) | Air delay and Hold air |
| `apiKeys` | yes | apikeys.js | Key names and SHA-256 hashes (never the keys themselves) |
| `teamDrafts` | yes | managers.js (the team page), `team:approve` | Each team manager's draft and its status |
| `teamManagers` | no, rebuilt from `cfg/acos-team-managers.json` | managers.js | Each team's manager state, without secrets |
| `live` | no | publisher | The live match view, updated at once (the scorer's screen) |
| `air` | no | publisher | The same view after the air delay: what graphics, screens and the API show |
| `standings`, `stats` | no | publisher | Points tables; player totals and leaders |

### A match is a list of entries

```json
{
  "id": "M05", "title": "Match 5", "teams": ["A1", "A3"], "rules": { "oversPerInnings": 4, "...": "..." },
  "toss": { "winner": "A3", "decision": "bowl" },
  "events": [
    { "t": "openers", "striker": "p_…", "nonStriker": "p_…", "bowler": "p_…" },
    { "t": "ball", "runs": 4, "boundary": true },
    { "t": "ball", "runs": 1, "extra": "wd" },
    { "t": "ball", "runs": 0, "wicket": { "kind": "caught", "fielder": "p_…" } },
    { "t": "batter", "batter": "p_…" }
  ]
}
```

Entry types:
- `openers`, `ball`, `bowler`, `batter`
- `swap`, `retire`, `penalty`, `revise`
- `endInnings`, `superOver`, `conclude`

Undo, edit, insert and delete are list operations. A change is kept only if the whole list still replays (`actions/scoring.js`).

## The life of one ball

```mermaid
sequenceDiagram
  participant S as Scorer panel
  participant A as actions/scoring.js
  participant E as engine.js
  participant P as publisher.js
  participant O as Overlay (OBS)
  participant F as feed.js → /api/v1/stream
  participant X as Screens / other programs
  S->>A: send("score", {…}) = POST /asl-cricket/actions/score { event: {t:"ball", runs:4, boundary:true}, expectSeq: 17 }
  A->>A: signed in as a role that may score? (roles.js)
  A->>A: cleanEvent(): copy only allowed fields, check values
  A->>A: expectSeq still 17? (else "changed on another device")
  A->>E: compute(match with the new entry)
  E-->>A: valid (or EngineError with a plain message)
  A->>A: matches[i].events.push(entry)
  A-->>S: { ok, needs: "ball", last }
  P->>P: live = liveView()  (scorer sees it now)
  Note over P: air delay, 1.5 s by default<br/>(restarts on each change, capped at 2×)
  P->>O: air = live
  O->>O: scorebug updates, FOUR flash plays once
  P->>F: air changed
  F->>X: event: ball {text: "2.3 Imran to Bilal, FOUR", score…}
  F->>X: event: live {full snapshot}
```

### Live and air

The scorer's own screen follows `live` and sees every change at once. Everything public follows `air`:
- the overlay
- the screens
- the API
- the event stream

`air` catches up after the air delay. Because of that:
- **A slip that is undone within the delay never reaches the stream or the API.**
- **Hold air** freezes what viewers see during a review.
- **Send now** pushes immediately.

## The ticker

`extension/ticker.js`. The whole model:

- The queue (`items`) plays in order. New messages join at the back, or at the front with "play next".
- The server takes the first item and puts it in `now`. That's the message starting to crawl.
  - **loop** (Repeat): it goes to the back of the queue and comes round again.
  - **once**: it plays one time and is gone.
- When the message has fully entered the bar, plus a gap, the server starts the next one, so messages follow each other like a news ticker.
- An empty queue means the bar slides away after the last message. **Ticker off** hides the bar at once and keeps the queue.
- A message can **expire** (`expiresIn` seconds). If it hasn't played by then, it's dropped. This suits commentary, which is stale after a minute.

```mermaid
flowchart LR
  In1[On air panel<br/>Add / Save] --> Q
  In2[POST /api/v1/ticker<br/>with API key] --> Q
  Q[(queue)] -- first item --> Now[now: crawling]
  Now -- loop --> Q
  Now -- once --> Gone((done))
  Q -- expired --> Gone
  Now --> O1[Overlay, main PC]
  Now --> O2[Overlay, backup PC]
```

The server keeps the clock, so every copy of the overlay shows the same message at the same time. The overlay only animates what `now` says (`graphics/js/overlay.js`, "ticker" section). It waits for the previous message to be fully in view, so two messages never overlap.

The On air panel and the API call the same functions. Each message records its **source**: `console` for the panel, or `api:<key name>`. The panel shows the source next to each message, so the operator always knows where a line came from and can remove it.

## The HTTP API and the live stream

All under `/asl-cricket/` on the dashboard's port (9090), in `extension/api/`. Full reference: [API.md](API.md).

- **Read endpoints** need no login and no key: live score, matches, scorecards, ball by ball, teams, players, standings, leaders, theme, ticker.
- **The live stream** (`GET /api/v1/stream`) sends Server-Sent Events: `ball`, `status`, `correction`, `match`, `live`, `standings`, `ticker`. A client that reconnects with `Last-Event-ID` gets what it missed.
- **Write endpoints** (the ticker) need an API key from Backup & settings → API keys.

`api/public.js` builds every public shape from the internal views. Internal code can change freely; the public shapes are a contract. Add fields, but never rename or remove them. A change that has to break the contract becomes `/api/v2`.

## Standalone screens

`screens/` is one HTML page, one script and one stylesheet, served at `/asl-cricket/screens/<name>`:

| Screen | Shows |
|---|---|
| `score` | The live score |
| `scorecard` | Full batting and bowling for the match |
| `table` | Points table |
| `fixtures` | Live, coming up and results |
| `leaders` | Most runs, wickets and sixes |
| `rotate` | Takes turns through the others |

The screens use only the public API and its stream, with no NodeCG code. They update a moment after the graphics, take their colours and fonts from the on-air design, and size themselves for TVs and phones. Because they depend on nothing else, the folder could also be hosted on another web server.

## Graphics without a login

NodeCG serves graphics only to signed-in browsers, or with a `?key=` in the address, because they get their data over NodeCG's own connection, which needs a login. To let OBS, vMix or a lawn-screen PC open them with a plain address, `extension/api/public-graphics.js` serves the same pages at `/asl-cricket/graphics/…` with two differences:

- **A read-only stream.** `/asl-cricket/graphics/feed` (Server-Sent Events) sends the values the graphics read:
  - `air` (never `live`, so the air delay still applies)
  - `graphics` and `ticker`
  - `theme`
  - `standings` and `stats`
  - `teams` and `matches`
  - the list of uploaded fonts

  It sends them first in full, then again whenever they change. Upload addresses are rewritten to the public `/asl-cricket/media/…`.
- **A stand-in for NodeCG's browser API.** `graphics/js/public-nodecg.js` is injected into the page. It offers `nodecg.Replicant(name)` and `NodeCG.waitForReplicants()` backed by that stream, so `overlay.js` and the big screen run unchanged. It has no way to write anything.

## Security model

| What | Who can use it |
|---|---|
| Dashboard panels | NodeCG login, one account per role (`npm run setup`, see [DEPLOYMENT.md](../DEPLOYMENT.md)). Each role gets only its own tabs (`tabs.js`). A panel opened from its address checks `GET /asl-cricket/me` and covers itself if it isn't for that role. |
| Dashboard actions | `POST /asl-cricket/actions/<name>`: refused unless the signed-in role may run that action (`roles.js`), and unless it comes from the app's own dashboard (a custom header that other websites can't send, plus an Origin check). Refused for someone who signed in with a one-time password and hasn't chosen a new one yet. |
| Passwords | `POST /asl-cricket/account/password` (anyone, their own); `GET /asl-cricket/account/users` and `POST /asl-cricket/account/users/<name>/reset` (admin only). Same dashboard-only checks as actions; never cached. See [Passwords](#passwords) below. |
| OBS graphics | Public, read-only: `/asl-cricket/graphics/overlay.html` and `bigscreen.html` need no login or key ([below](#graphics-without-a-login)). NodeCG's own addresses (`/bundles/…?key=…`) still work. |
| API reads, screens, media | Anyone who can reach the server on the network. They show only what's on air, plus fixtures, squads and tables, which are public on the stream anyway. |
| Team page | Team managers only: their own password (salted scrypt), set by opening a one-time invite (only its SHA-256 is stored). Five wrong passwords lock the team for 15 minutes. Sessions live in memory for 12 hours, in a cookie that is HttpOnly, SameSite=Strict and limited to `/asl-cricket/team`. Every POST needs `X-ACOS-Team: 1` and the same origin. Waiting uploads are served only to that team's manager and the signed-in crew. Managers never get a dashboard sign-in, so they can't reach NodeCG's own tabs. |
| API writes (ticker) | Programs holding an API key. Only a SHA-256 hash is stored. Keys can be revoked at once; messages a key already added stay in the queue until they play out, expire or the presenter removes them. Limit: 120 changes a minute per key. A key can remove only the messages it added. |

Keep the server on the production LAN, not guest Wi-Fi. On a server, use HTTPS through a reverse proxy, and keep the dashboard to the venue's address. [DEPLOYMENT.md](../DEPLOYMENT.md) has a ready proxy configuration.

### Passwords

- **Where they live.** `cfg/nodecg.json` holds each account's password as a salted scrypt hash, `scrypt$N$r$p$salt$hash` (OWASP's settings for 32 MiB: N=2^15, r=8, p=3; a 16-byte salt). Hashes from 1.0 (NodeCG's HMAC-SHA256 keyed with `login.sessionSecret`) still sign in and are replaced with scrypt at the account's next sign-in. `cfg/acos-accounts.json` holds what NodeCG doesn't know: who must choose a new password, when a one-time password expires, and the last 100 changes (who, whose, when; never a password). Both are git-ignored. Files are written atomically (temp file, then rename).
- **The sign-in check.** NodeCG reads its user list once at start, so on its own a new password would need a restart. `accounts.js` registers its own `local` check with NodeCG's copy of passport (looked up from `nodecg`'s own folder). Passport looks the check up on every sign-in, so ours replaces NodeCG's. It reads the files on every sign-in and creates the signed-in user exactly as NodeCG does (`upsertUser` with the superuser role, through `res.locals.databaseAdapter`). NodeCG's own check can't read scrypt hashes, so this takeover is required; if it ever fails, the server log says so as an error. Hashing runs on Node's thread pool (about 0.25 s), so a sign-in never pauses the graphics. Every file change happens after the last `await`, in one synchronous step, and first checks that the stored hash is still the one it verified: two sign-ins with the same one-time password can't both succeed, and a password change can't overwrite a reset made a moment earlier. Going back to 1.0 needs `npm run setup -- --reset all`, because 1.0 can't read scrypt.
- **Reset and one-time passwords.** The admin's reset stores a hash of a random one-time password (`OTP-XXXX-XXXX-XXXX`, about 59 bits) in place of the old password, valid for 24 hours. A second reset replaces it, so only the newest one works. The first sign-in with it replaces it with a value nothing can match (`disabled$…`), so it can't be used twice, and marks the account "must choose a new password". Until then, `/me` reports `account.mustChangePassword`, every panel shows the new-password form (`common.js`), and the server refuses actions with `CHANGE_PASSWORD`.
- **Signing out elsewhere.** NodeCG keeps sessions in memory (express-session's MemoryStore). A change signs out the account's other sessions; a reset signs out all of them. The check remembers which NodeCG user ids signed in under which username.
- **Rules for a new password.** 12 to 128 characters, not only spaces, different from the current one (earlier ones may be used again: there's no password history), without the username in it.

### Team managers

- **The flow.** The editor's `team:invite` creates a one-time link (`/asl-cricket/team/#invite=…`; the secret is in the `#` part, so it never reaches server logs). Opening it sets the manager's password and signs them in. On the team page they edit a draft (`teamDrafts`), saved as they go, and submit it. The editor's `team:approve` runs the same checks as `team:save`, keeping the team's name, code, group and colours, then moves the uploads into `assets/asl-cricket/photos` or `logos`; `team:sendBack` returns it with a note. Until approval, nothing is in `teams`, so nothing is on air, on the screens or in the API.
- **Where things are kept.** `cfg/acos-team-managers.json` (git-ignored): password hashes, invite hashes, sign-in failures and a history (never in a replicant). `teamManagers` (rebuilt at start): each team's state, without secrets. `teamDrafts` (saved): drafts and their status. `assets/asl-cricket/pending/`: uploads waiting for approval, named `<team>-photo-<random>.jpg` and so on.
- **Uploads.** The team page shrinks each image on the phone (800 px, re-drawn on a canvas, which also drops its metadata). The server checks it again: JPEG, PNG or WebP from the bytes, at most 5 MB and 4096 px a side, metadata stripped (`images.js`), at most 120 waiting per team. A draft may only use this team's own uploads or images already on this team.
- **The deadline.** `tournament.squadDeadline` (default 2027-03-06T18:59Z, that is 23:59 in Pakistan; the editor changes it with `tournament:save`). After it, invites, drafts, uploads and submits are refused; viewing and the editor's approval still work.
- **Races.** As with passwords, every file change happens after the last `await` and checks that nothing changed meanwhile: an invite opened twice at once lets only one person in.

The roles have limits. Every signed-in role still sees NodeCG's own icons (Graphics, Mixer, Assets, Settings), which are built into NodeCG's page; hiding ACOS's tabs (`tabs.js`) tidies the dashboard but isn't the protection. Someone technical with any role's password could also change on-air state from the browser's developer tools, because NodeCG lets any signed-in browser write shared state. Roles prevent mistakes and casual misuse; passwords should go only to the people who need them.

## How to extend it

### Connect an outside service (for example AI commentary)

Nothing inside the app needs to change. This is the main integration point.

1. Create an API key in **Backup & settings → API keys**, named after the service (for example `ai-commentary`).
2. The service listens to `GET /asl-cricket/api/v1/stream?events=ball,status,match`.
   - Each `ball` event already carries the facts a commentator needs:
     - a plain description (`"2.3 Imran to Bilal, FOUR"`)
     - the score after the ball
     - the batter's and bowler's figures
     - milestones, the partnership and the chase equation
   - For more context it reads:
     - `/matches/{id}` for the scorecard
     - `/matches/{id}/balls` for the whole ball log
     - `/leaders` and `/players/{id}` for tournament form
3. It writes a line and posts it with `POST /asl-cricket/api/v1/ticker`, as `{ "text": "…", "mode": "once", "expiresIn": 60 }`.
   - Use `"next": true` for big moments.
   - The line joins the queue, the operator sees it marked `API · ai-commentary`, and can remove it or switch the ticker off.

A worked example is in [API.md → Example: a commentary service](API.md#example-a-commentary-service). Because the service follows `air`, it never comments on a slip the scorer undid within the air delay.

**Insights and predictions** (win probability, projected scores, "who wins the group") belong in a pure function next to the engine, for example `shared/insights.js` with `insights(matchState, history)`. It would be exposed as `GET /api/v1/matches/{id}/insights` and added to the `live` event. They are numbers, so they should be calculated, not written by an AI. An AI service can then explain them in words. Not built yet.

### Add an API endpoint

1. Shape the output in `extension/api/public.js`: a function that returns plain JSON.
2. Add the route in `extension/api/index.js` inside the "API v1" section, wrapped in `route(...)` so errors become `{ error: { code, message } }`.
3. Add a check to `tests/server.test.js` and document it in `docs/API.md`.

### Add a dashboard action

1. Pick the file in `extension/actions/` for the area and add `handle("area:verb", (data) => { … })`.
2. Validate everything, and throw `fail("CODE", "A plain sentence the operator can act on.")` for anything they can fix.
3. Give the right roles access in `extension/roles.js` (`"area:*"` covers the whole area). Admin can always run it.
4. Call it from the panel with `send("area:verb", data)`. `send` shows the error message as a toast.
5. Panels never write replicants directly. Everything goes through an action, so the role check can't be skipped.

### Add a role, or change what a role can do

Edit `ROLES` in `extension/roles.js`: its `panels` (the names in `package.json`, or `*`) and its `actions` (names, `area:*`, or `*`). Include `account` in `panels` so the role can change its password. The order of `panels` is the order of the role's tabs, and the first one opens after sign-in. The username is the role's key. Run `npm run setup -- --reset all` to create the account, or add one by hand to `cfg/nodecg.json`, then restart.

### Add a graphic (lower third or card)

1. In `graphics/js/overlay.js`, add a `case` to `buildLower()` or `buildCard()`. It returns `{ key, el }`, and `key` decides when to repaint.
2. Add a button to the `LOWERS` list or `cardButtons()` in `dashboard/js/onair.js`.
3. Add the scene name to the Design studio preview list if it should be previewable.

### Add a standalone screen

1. In `screens/screens.js`, add an entry to `VIEWS` with its `title`, the data it `needs` (`live`, `matches`, `standings`, `leaders`, `detail`) and a `render()` function.
2. Add its name to `SCREENS` in `extension/api/index.js` and to the launcher list.

### Add something to the live view

1. Compute it in `views.liveView()` (`extension/views.js`). The scorer and overlay get it at once.
2. To make it public, add it to `live()` in `extension/api/public.js` and to `docs/API.md`.

### Change a scoring rule

1. Change `shared/engine.js`. Rules are in `DEFAULT_RULES`, and the Matches panel offers them through `cleanRules()` in `actions/matches.js`.
2. Add a test in `tests/engine.test.js`. Every stored match replays through the engine, so a rule change applies to old matches too. Check that they still replay (`npm test`, then open the matches).

## Testing

`npm test` runs everything with Node's built-in test runner (no extra packages):

- `tests/engine.test.js`: the Laws. Strike, extras, free hits, every dismissal, all out, chases, ties, super overs, last man stands, retirements, revised targets, editing history.
- `tests/tournament.test.js`: points, net run rate, knockout slots, statistics, themes.
- `tests/server.test.js`: the whole server on `tests/helpers/fake-nodecg.js`, a stand-in for NodeCG with the same replicant behaviour, a real Express app, gzip and body parsing. It covers:
  - scoring through actions
  - the air delay
  - every API endpoint
  - the live stream, with one event per ball and undo arriving as a correction
  - API keys
  - the ticker queue: order, once and loop, play next, expiry, ownership
- `tests/accounts.test.js`: scrypt, and 1.0's hashes upgraded at sign-in; changing a password (rules, old one stops working, new one works without a restart, an earlier one may be reused), the admin's reset (a second reset cancels the first), one-time passwords used once (even by two sign-ins at the same moment) and expiring after 24 hours, the sign-in check NodeCG runs, signing other sessions out, and the account routes (roles, dashboard-only, the block until a new password is chosen).
- `tests/managers.test.js`: images (type from the bytes, metadata stripped), invites (once, 48 hours, capped at the deadline, opened twice at once), sign-in and lock-out, a new invite or cancel signing the manager out, drafts using only the team's own images, uploads private until approval (also from a folder whose name starts with a dot), submit, send back with a note, approve (live, files moved), and the deadline.
- `tests/roles.test.js`: each role's tabs and the screen it opens on (with NodeCG's own page renderer), each role's allowed and refused actions, signed-out and cross-site requests, what panels are told, `graphics:set` checks, restoring a backup larger than NodeCG's 100 KB body limit (ACOS accepts up to 10 MB), and that the graphics, screens and API stay public with the login on.
- `tests/server.test.js` also checks the public graphics: the injected script, the files, blocked `../` paths, the feed's contents (no `live`, no login-only addresses) and that changes reach it.

## Conventions

- **Plain JavaScript**, CommonJS on the server, classic scripts in the browser. No framework and no build. `shared/` files work in both (UMD).
- **Every file starts with a comment** saying what it's for. Comments explain *why*; the code says *what*.
- **Errors for people**: `fail(CODE, "Plain sentence.")`. Panels show the sentence; the API returns `{ error: { code, message } }` with a proper HTTP status.
- **Copy between replicants** with `plain()`. NodeCG won't let one object belong to two replicants.
- **Public shapes only grow.** New fields are fine; renamed or removed fields need `/api/v2`.

## Known limits

- One server process holds the state. A backup laptop can show the overlay from the same server, but a second server would be a separate copy (use **Download/Restore a backup** to move between them).
- Reading the API is open to the network by design, with no request limit in ACOS. On a server, limit requests at the HTTPS proxy. See the security model above.
- Each role is one shared account, and sessions live in memory: a restart signs everyone out, team managers included. Backups hold the approved teams, not managers' drafts or accounts. NodeCG doesn't lock an account after wrong passwords; rate-limit `/login` at the reverse proxy ([DEPLOYMENT.md](../DEPLOYMENT.md)).
- The ticker's timing assumes the default ticker font and size. A much wider custom font can leave bigger gaps between messages, but never overlaps.
- No AI and no predictions are built in. Both plug in as described in "How to extend it".
