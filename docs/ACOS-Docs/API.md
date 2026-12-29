# ACOS API

The app publishes the following over plain HTTP, so other programs can use them without the dashboard:
- live scores, matches, teams and tables
- a live event stream
- a ticker queue

How it fits into the app: [ARCHITECTURE.md](ARCHITECTURE.md).

## Basics

| | |
|---|---|
| **Base URL** | `http://<app-pc>:9090/asl-cricket/api/v1`. It's the same port as the dashboard. `GET /asl-cricket/api/v1` lists every endpoint. |
| **Format** | JSON in and out, UTF-8. |
| **Reading** | No login and no key. Open to anyone who can reach the app on the network. |
| **Writing** | The ticker needs an API key ([below](#api-keys)). |
| **CORS** | `Access-Control-Allow-Origin: *`, so a web page on another site can call it. |
| **Timing** | Scores follow **what's on air**: they change after the air delay (1.5 s by default), exactly when the broadcast graphics do. A slip the scorer undoes within the delay never appears. |
| **Limits** | Reading has no key and no request limit in ACOS. On a server, the HTTPS proxy should limit requests ([Deployment Guide](../DEPLOYMENT.md), step 5). |
| **Not the API** | `/asl-cricket/team` is the page team managers use to keep their squads; its routes are for that page only. |
| **Images** | Logo and photo URLs are absolute and public (`…/asl-cricket/media/logos/…`). `null` when there's no image. |
| **Errors** | An HTTP status plus `{ "error": { "code": "NO_MATCH", "message": "No match with id M99." } }`. The `message` is written to be shown to a person. |
| **Stability** | Fields are only ever added. Renaming or removing one would mean a new version (`/api/v2`). Ignore fields you don't know. |

## Endpoints

| Method and path | Returns |
|---|---|
| `GET /live` | What's on air now: match, status, headline, teams, innings totals, current over, batters, bowler, partnership. |
| `GET /stream` | The live event stream (Server-Sent Events). [See below](#live-stream). |
| `GET /matches` | Every fixture with status, scores and result. Filters: `?status=live\|scheduled\|break\|completed\|tied`, `?group=A`, `?stage=group\|semi\|final`. |
| `GET /matches/{id}` | One match with full scorecards: batting, bowling, extras, fall of wickets, runs per over. |
| `GET /matches/{id}/balls` | Every delivery, oldest first, with a one-line description and the score after it. |
| `GET /teams` | Teams with colours, logo and squad. |
| `GET /teams/{id}` | One team. |
| `GET /players/{id}` | One player with tournament batting and bowling. |
| `GET /standings` | Points tables per group, with net run rate. |
| `GET /leaders` | Most runs, wickets and sixes. |
| `GET /tournament` | Name, venue, date, the live match id. |
| `GET /theme` | The on-air colours, fonts and brand, to match your page to the broadcast. |
| `GET /ticker` | The ticker: on or off, what's crawling now, the queue. |
| `POST /ticker` 🔑 | Add messages to the ticker queue. |
| `DELETE /ticker/{id}` 🔑 | Remove one of your messages. |
| `DELETE /ticker` 🔑 | Remove all of your messages. |
| `PATCH /ticker` 🔑 | Switch the ticker on or off, set the speed. |

🔑 = needs an API key.

### `GET /live`

```json
{
  "updatedAt": "2026-12-08T14:27:27.311Z",
  "tournament": { "name": "ASL 2027", "fullName": "Abacus Super League 2027", "venue": "Lahore", "date": "Saturday 20 March 2027", "host": "Hosted by DTS" },
  "match": { "id": "M01", "no": 1, "title": "Match 1", "stage": "group", "group": "A", "venue": "Lahore", "overs": 4 },
  "status": "live",
  "headline": "Run rate 16.50 · projected 66",
  "result": null,
  "toss": "Team A2 won the toss and chose to bowl",
  "teams": [
    { "id": "A1", "name": "Team A1", "short": "TA1", "group": "A", "colors": { "primary": "#0B4EA2", "secondary": "#4DB848", "text": "#FFFFFF" }, "logo": null },
    { "id": "A2", "name": "Team A2", "short": "TA2", "group": "A", "colors": { "primary": "#C62828", "secondary": "#FFB300", "text": "#FFFFFF" }, "logo": null }
  ],
  "innings": [
    { "no": 1, "team": "A1", "runs": 11, "wickets": 1, "overs": "0.4", "maxOvers": 4, "target": null, "superOver": false, "closed": false }
  ],
  "current": {
    "innings": 1, "battingTeam": "A1", "bowlingTeam": "A2",
    "runs": 11, "wickets": 1, "overs": "0.4", "balls": 4, "maxOvers": 4,
    "runRate": 16.5, "target": null, "need": null, "ballsLeft": null, "requiredRate": null, "projected": 66,
    "thisOver": [{ "label": "1", "kind": "run" }, { "label": "4", "kind": "four" }, { "label": "W", "kind": "wicket" }, { "label": "6", "kind": "six" }],
    "recent": [{ "label": "1", "kind": "run" }, { "label": "4", "kind": "four" }, { "label": "W", "kind": "wicket" }, { "label": "6", "kind": "six" }],
    "freeHit": false, "closed": false
  },
  "batters": [
    { "id": "p_ce0f8fc22a", "name": "Hamza Hussain", "short": "Hamza Hussain", "photo": null, "runs": 6, "balls": 1, "fours": 0, "sixes": 1, "strikeRate": 600, "onStrike": true },
    { "id": "p_ddb1e0af10", "name": "Ali Raza", "short": "Ali Raza", "photo": null, "runs": 1, "balls": 1, "fours": 0, "sixes": 0, "strikeRate": 100, "onStrike": false }
  ],
  "bowler": { "id": "p_971468a3f9", "name": "Bilal Khan", "short": "Bilal Khan", "photo": null, "overs": "0.4", "maidens": 0, "runs": 11, "wickets": 1, "economy": 16.5 },
  "partnership": { "runs": 6, "balls": 1 }
}
```

- `status`:
  - `none`: no live match is set
  - `scheduled`: not started
  - `live`
  - `break`: between innings
  - `tied`: waiting for a super over
  - `completed`
  - `error`: the scorer must fix an entry
- `current`: the innings in progress, or the one that just ended. It's `null` before the first ball. In a chase, `target`, `need`, `ballsLeft` and `requiredRate` are filled; otherwise `projected` is.
- `kind` of a ball: `dot`, `run`, `four`, `six`, `wicket` or `extra`.

### `GET /matches/{id}/balls`

```json
[
  {
    "seq": 4, "innings": 1, "over": "0.3", "legal": true, "label": "W", "kind": "wicket",
    "runs": 0, "batRuns": 0, "extra": null, "freeHit": false,
    "batter": { "id": "p_820b7b4e08", "name": "Usman Sheikh" },
    "bowler": { "id": "p_971468a3f9", "name": "Bilal Khan" },
    "wicket": { "kind": "caught", "batter": { "id": "p_820b7b4e08", "name": "Usman Sheikh" }, "how": "c Zain Raza b Bilal Khan" },
    "text": "0.3 Bilal Khan to Usman Sheikh, OUT! Usman Sheikh c Zain Raza b Bilal Khan",
    "score": { "runs": 5, "wickets": 1, "overs": "0.3" }
  }
]
```

- `over` follows the commentary convention: `"0.3"` is the third ball of the first over. A wide or no-ball shows the number of the ball still to come, because it doesn't count.
- `extra`: `wd`, `nb`, `b`, `lb` or `null`.

The other endpoints follow the same style. The quickest way to see them is to open them in a browser.

## Live stream

`GET /asl-cricket/api/v1/stream` is a [Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) stream. Browsers read it with `EventSource`; other languages have SSE libraries, or read the lines directly.

| Event | When | Data |
|---|---|---|
| `live` | Right after you connect, then after every change on air | The same object as `GET /live` |
| `ticker` | Right after you connect, then whenever the ticker changes | The same object as `GET /ticker` |
| `ball` | A delivery went on air: one event per ball, even if two arrive together | [See below](#the-ball-event) |
| `status` | The match moved on: started, innings break, tied, completed | `{ matchId, status, innings, headline, result }` |
| `correction` | The scorer changed earlier entries (undo, edit, insert, delete) | `{ matchId, seq }`. Read the match again if you keep your own copy. |
| `match` | A different match is now live | `{ matchId }` |
| `standings` | The points table changed | `{ groups: ["A", "B"] }` |

- **Only some events:** `?events=ball,status,match`.
- **Reconnecting:** every event except the opening snapshots has an `id`. `EventSource` sends `Last-Event-ID` when it reconnects, and the server replays anything you missed from its last 200 events. Ids keep growing across server restarts.
- **Keep-alive:** a comment line (`: ping`) every 20 seconds.

### The ball event

```json
{
  "matchId": "M01", "seq": 6, "innings": 1, "over": "0.4", "legal": true,
  "label": "6", "kind": "six", "runs": 6, "batRuns": 6, "extra": null, "freeHit": false,
  "text": "0.4 Bilal Khan to Hamza Hussain, SIX",
  "batter": { "id": "p_ce0f8fc22a", "name": "Hamza Hussain", "runs": 6, "balls": 1, "fours": 0, "sixes": 1, "out": false },
  "bowler": { "id": "p_971468a3f9", "name": "Bilal Khan", "wickets": 1, "runs": 11, "overs": "0.4" },
  "wicket": null,
  "score": { "runs": 11, "wickets": 1, "overs": "0.4" },
  "battingTeam": "Team A1", "bowlingTeam": "Team A2",
  "milestone": null, "overComplete": false,
  "chase": null, "runRate": 16.5, "partnership": { "runs": 6, "balls": 1 },
  "result": null
}
```

- `milestone`: 25, 50, 75 or 100 when the batter just reached it.
- `chase`: `{ target, need, balls, rrr }` in a chase.
- `result`: set by the ball that ends the match.

```js
// In a browser, or Node 22+ with an EventSource package
const es = new EventSource("http://app-pc:9090/asl-cricket/api/v1/stream?events=ball,status");
es.addEventListener("ball", (e) => console.log(JSON.parse(e.data).text));
```

```bash
curl -N "http://app-pc:9090/asl-cricket/api/v1/stream?events=ball"
```

## API keys

Writing needs a key. In the dashboard, open **Backup & settings → API keys**:
1. Type a name, for example `ai-commentary`.
2. Press **Create key**.
3. Copy the key (`asl_…`). It's shown once, and only a hash is stored.

Send it with every write, as either of these headers:

```
Authorization: Bearer asl_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
X-API-Key: asl_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

- The key's name is shown next to each message it adds, in the On air panel and in the API (`"source": "api:ai-commentary"`).
- A key can remove only messages it added.
- Each key can make 120 changes a minute. More gets `429 SLOW_DOWN`.
- **Revoke** in the same panel stops the key at once (`401 BAD_KEY`).

## Ticker

The ticker crawls along the bottom of the overlay. It plays a **queue** of messages in order:
- **`once`** messages play one time and are gone.
- **`loop`** messages go to the back of the queue and come round again until someone removes them.
- When the queue runs out, the bar slides away.

The operator sees every message in the On air panel, with where it came from, and can remove any of them or switch the ticker off.

### `POST /ticker`: add messages

| Field | | |
|---|---|---|
| `text` | required | One line, up to 300 characters. Line breaks become spaces. |
| `mode` | `"once"` (default) or `"loop"` | Play once, or repeat until removed. |
| `next` | `true` / `false` (default) | Jump the queue and play after the current message. |
| `expiresIn` | seconds, 5 to 86400 | Drop the message if it hasn't started by then. Good for commentary that's stale after a minute. |

To add several at once, send `{ "items": [ {…}, {…} ] }`, up to 20.

```bash
curl -X POST http://app-pc:9090/asl-cricket/api/v1/ticker \
  -H "Authorization: Bearer asl_…" -H "Content-Type: application/json" \
  -d '{ "text": "Hamza Hussain launches the first six of the night", "mode": "once", "next": true, "expiresIn": 60 }'
```

```json
201 Created
{ "added": [{ "id": "tk_9f2c41a7b0", "text": "Hamza Hussain launches the first six of the night", "mode": "once", "expiresAt": "2026-12-08T14:29:31.000Z" }], "on": true, "queueLength": 3 }
```

Messages queue up even while the ticker is off; they play when the operator (or `PATCH`) switches it on.

### The other ticker calls

| Call | Does |
|---|---|
| `GET /ticker` | `{ on, speed, now: { id, text, mode, source, startedAt } \| null, queue: [{ id, text, mode, source, addedAt, expiresAt }] }` |
| `DELETE /ticker/{id}` | Removes one of your messages. `404 NO_ITEM` if it isn't yours or isn't queued. A message that's already crawling finishes crossing. |
| `DELETE /ticker` | Removes all of your messages: `{ "removed": 2 }`. The operator's messages stay. |
| `PATCH /ticker` | `{ "on": true }` or `false`. `{ "speed": "slow" \| "normal" \| "fast" }`, or pixels per second (60 to 400). |

### Errors

| Status | Code | Meaning |
|---|---|---|
| 400 | `NO_TEXT`, `TOO_LONG`, `BAD_MODE`, `BAD_JSON`, `TOO_MANY` | The request needs fixing; `message` says how. |
| 401 | `NO_KEY`, `BAD_KEY` | No key, or a revoked or unknown key. |
| 404 | `NO_ITEM`, `NO_MATCH`, `NO_TEAM`, `NO_PLAYER`, `NOT_FOUND` | Nothing there. |
| 409 | `QUEUE_FULL` | 100 messages are already queued. |
| 413 | `TOO_LARGE` | Body over 64 KB. |
| 429 | `SLOW_DOWN` | Over 120 changes a minute for this key. |

## Example: a commentary service

The app has no AI built in. This is how one plugs in from outside. It's a sketch in Node.js 20+: it listens for balls, turns each one into a line (your AI model would go where `writeLine` is), and queues it on the ticker. It only needs the API.

```js
// commentary.mjs — run with: ASL_API_KEY=asl_… node commentary.mjs
const BASE = "http://app-pc:9090/asl-cricket/api/v1";
const KEY = process.env.ASL_API_KEY; // created in Backup & settings → API keys

async function writeLine(ball) {
  // Replace with a call to your model. Give it the facts in `ball` (and /matches/{id} for
  // context); keep it to one sentence and only the facts given.
  if (ball.kind === "six") return `${ball.batter.name} goes big: six! ${ball.batter.runs} off ${ball.batter.balls}`;
  if (ball.kind === "wicket") return `Wicket! ${ball.wicket.batter.name} ${ball.wicket.how}`;
  if (ball.milestone) return `${ball.batter.name} reaches ${ball.milestone}`;
  return null; // most balls need no line
}

async function post(text, big) {
  await fetch(`${BASE}/ticker`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text, mode: "once", next: big, expiresIn: 60 }),
  });
}

// Read the stream line by line (or use an EventSource package).
const res = await fetch(`${BASE}/stream?events=ball`);
const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
let buf = "";
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;
  buf += value;
  let i;
  while ((i = buf.indexOf("\n\n")) >= 0) {
    const block = buf.slice(0, i);
    buf = buf.slice(i + 2);
    const data = /^data: (.*)$/m.exec(block);
    if (!/^event: ball$/m.test(block) || !data) continue;
    const ball = JSON.parse(data[1]);
    const line = await writeLine(ball);
    if (line) await post(line, ball.kind === "wicket" || ball.kind === "six");
  }
}
```

For a production service, also:
- reconnect on errors, sending `Last-Event-ID`
- check each line before posting
- keep the service's key to itself

## Version 0

The first version's three endpoints still work unchanged, for set-ups that already use them (for example a vMix Data Source):
- `GET /asl-cricket/api/live` returns the raw internal live view.
- `GET /asl-cricket/api/standings`
- `GET /asl-cricket/api/fixtures`

New work should use v1: its shapes are documented and kept stable.

## Standalone screens

Ready-made pages built on this API, for TVs and phones: `http://<app-pc>:9090/asl-cricket/screens/`. See [ARCHITECTURE.md → Standalone screens](ARCHITECTURE.md#standalone-screens).
