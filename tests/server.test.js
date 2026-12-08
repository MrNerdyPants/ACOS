"use strict";
/*
 * The server as a whole, on a stand-in for NodeCG: dashboard actions, the air delay, the
 * HTTP API, API keys, the ticker queue and the live stream.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createFakeNodecg, settle } = require("./helpers/fake-nodecg.js");
const { diff } = require("../extension/feed.js");

// Backups go to a temporary folder, not the project.
process.env.NODECG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "asl-cricket-test-"));

async function boot() {
  const fake = createFakeNodecg();
  const ctx = require("../extension/index.js")(fake.nodecg);
  ctx.store.settings.value = { airDelayMs: 0, hold: false };
  await fake.send("data:sampleSquads", {});
  await settle(5);
  const http = await fake.listen();
  const get = async (p) => {
    const r = await fetch(http.base + p);
    return { status: r.status, body: r.headers.get("content-type").includes("json") ? await r.json() : await r.text() };
  };
  const call = async (method, p, body, key) => {
    const headers = { "Content-Type": "application/json" };
    if (key) headers.Authorization = `Bearer ${key}`;
    const r = await fetch(http.base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  return { ...fake, ctx, http, get, call };
}

/** Opens the live stream and collects events. */
async function openStream(base, query = "") {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/asl-cricket/api/v1/stream${query}`, { signal: ctrl.signal });
  const events = [];
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const type = (/^event: (.+)$/m.exec(block) || [])[1];
          const data = (/^data: (.+)$/m.exec(block) || [])[1];
          if (type) events.push({ type, data: JSON.parse(data) });
        }
      }
    } catch (_) {
      /* closed */
    }
  })();
  return { events, close: () => ctrl.abort() };
}

const squad = (ctx, teamId) => ctx.store.teams.value.find((t) => t.id === teamId).players.map((p) => p.id);

test("scoring, the public API and the live stream", async (t) => {
  const s = await boot();
  t.after(() => s.http.close());
  const a = squad(s.ctx, "A1");
  const b = squad(s.ctx, "A2");

  // Before anything is scored.
  let r = await s.get("/asl-cricket/api/v1/live");
  assert.equal(r.status, 200);
  assert.equal(r.body.match.id, "M01");
  assert.equal(r.body.status, "scheduled");
  assert.equal(r.body.teams.length, 2);

  const stream = await openStream(s.http.base, "?events=ball,status,correction");
  await settle(20);

  const score = async (event) => {
    const res = await s.send("score", { event });
    assert.ok(res.ok, res.error && res.error.message);
    await settle(10);
  };
  await score({ t: "openers", striker: a[0], nonStriker: a[1], bowler: b[0] });
  await score({ t: "ball", runs: 4, boundary: true });
  await score({ t: "ball", runs: 1 });
  await score({ t: "ball", runs: 0, wicket: { kind: "bowled" } });

  r = await s.get("/asl-cricket/api/v1/live");
  assert.equal(r.body.status, "live");
  assert.equal(r.body.current.runs, 5);
  assert.equal(r.body.current.wickets, 1);
  assert.equal(r.body.current.overs, "0.3");
  assert.deepEqual(r.body.current.thisOver.map((x) => x.label), ["4", "1", "W"]);
  assert.deepEqual(r.body.current.thisOver.map((x) => x.kind), ["four", "run", "wicket"]);
  assert.equal(r.body.bowler.wickets, 1);

  // The stream sent one ball event per delivery, with a description.
  const balls = stream.events.filter((e) => e.type === "ball");
  assert.equal(balls.length, 3);
  assert.equal(balls[0].data.kind, "four");
  assert.match(balls[0].data.text, /FOUR/);
  assert.equal(balls[0].data.score.runs, 4);
  assert.equal(balls[2].data.kind, "wicket");
  assert.match(balls[2].data.text, /OUT!/);
  assert.equal(balls[2].data.wicket.kind, "bowled");
  assert.ok(stream.events.some((e) => e.type === "status" && e.data.status === "live"));

  // Undo is a correction, not a ball.
  await s.send("score:undo", {});
  await settle(10);
  assert.equal(stream.events.at(-1).type, "correction");
  stream.close();

  // Ball by ball and the full scorecard.
  r = await s.get("/asl-cricket/api/v1/matches/M01/balls");
  assert.equal(r.body.length, 2);
  assert.equal(r.body[1].score.runs, 5);
  r = await s.get("/asl-cricket/api/v1/matches/M01");
  assert.equal(r.body.innings[0].batting[0].runs, 5, "4 then 1 by the same batter");
  assert.equal(r.body.innings[0].bowling[0].runs, 5);
  assert.equal(r.body.status, "live");
  r = await s.get("/asl-cricket/api/v1/matches/NOPE");
  assert.equal(r.status, 404);
  assert.equal(r.body.error.code, "NO_MATCH");

  // Lists.
  r = await s.get("/asl-cricket/api/v1/matches?status=live");
  assert.deepEqual(r.body.map((m) => m.id), ["M01"]);
  r = await s.get("/asl-cricket/api/v1/matches?stage=final");
  assert.equal(r.body[0].teams[0].name, "Winner Semi-final 1");
  r = await s.get("/asl-cricket/api/v1/teams/A1");
  assert.equal(r.body.players.length, 13);
  r = await s.get("/asl-cricket/api/v1/standings");
  assert.deepEqual(r.body.groups.map((g) => g.name), ["A", "B"]);
  r = await s.get(`/asl-cricket/api/v1/players/${a[0]}`);
  assert.equal(r.body.batting.runs, 5);
  r = await s.get("/asl-cricket/api/v1/leaders");
  assert.ok(Array.isArray(r.body.runs));
  r = await s.get("/asl-cricket/api/v1/theme");
  assert.match(r.body.brand.logo, /^http:\/\/127\.0\.0\.1:\d+\/asl-cricket\/media\/brand\/Abacus-logo\.png$/);
  r = await s.get("/asl-cricket/api/v1/nothing-here");
  assert.equal(r.status, 404);

  // Version 0 still answers.
  r = await s.get("/asl-cricket/api/live");
  assert.equal(r.body.match.id, "M01");
  r = await s.get("/asl-cricket/api/fixtures");
  assert.equal(r.body.length, 15);

  // Screens and media.
  r = await s.get("/asl-cricket/screens/table");
  assert.equal(r.status, 200);
  assert.match(r.body, /<html/);
  r = await s.get("/asl-cricket/screens/nope");
  assert.equal(r.status, 404);
  r = await s.get("/asl-cricket/media/secrets/x.png");
  assert.equal(r.status, 404);
});

test("the air delay holds back the API and the stream", async (t) => {
  const s = await boot();
  t.after(() => s.http.close());
  s.ctx.store.settings.value = { airDelayMs: 300, hold: false };
  const a = squad(s.ctx, "A1");
  const b = squad(s.ctx, "A2");
  await s.send("score", { event: { t: "openers", striker: a[0], nonStriker: a[1], bowler: b[0] } });
  await s.send("score", { event: { t: "ball", runs: 6, boundary: true } });
  await settle(30);
  let r = await s.get("/asl-cricket/api/v1/live");
  assert.equal(r.body.current, null, "not on air yet");
  await settle(400);
  r = await s.get("/asl-cricket/api/v1/live");
  assert.equal(r.body.current.runs, 6);
});

test("ticker: keys, queue, once and loop, play next, expiry", async (t) => {
  const s = await boot();
  t.after(() => s.http.close());
  const T = "/asl-cricket/api/v1/ticker";

  // Writing needs a key.
  let r = await s.call("POST", T, { text: "Hello" });
  assert.equal(r.status, 401);
  assert.equal(r.body.error.code, "NO_KEY");
  r = await s.call("POST", T, { text: "Hello" }, "asl_wrong");
  assert.equal(r.body.error.code, "BAD_KEY");

  const made = await s.send("apikey:create", { name: "AI Commentary" });
  assert.ok(made.ok);
  assert.equal(made.result.name, "ai-commentary");
  const key = made.result.key;
  assert.ok(!JSON.stringify(s.ctx.store.apiKeys.value).includes(key), "only a hash is stored");

  // Bad input is refused with a reason.
  r = await s.call("POST", T, { text: "   " }, key);
  assert.equal(r.body.error.code, "NO_TEXT");
  r = await s.call("POST", T, { text: "x", mode: "twice" }, key);
  assert.equal(r.body.error.code, "BAD_MODE");

  // The operator's message loops; the API's messages play once.
  await s.send("ticker:add", { text: "Sponsor", mode: "loop" });
  r = await s.call("POST", T, { items: [{ text: "One" }, { text: "Two", next: true }, { text: "Old", expiresIn: 5 }] }, key);
  assert.equal(r.status, 201);
  assert.equal(r.body.added.length, 3);
  assert.equal(r.body.added[0].mode, "once");
  r = await s.get(T);
  assert.deepEqual(r.body.queue.map((i) => i.text), ["Two", "Sponsor", "One", "Old"]);
  assert.equal(r.body.queue[0].source, "api:ai-commentary");
  assert.equal(r.body.now, null, "nothing plays while the ticker is off");

  // Expire "Old" before it plays.
  const tk = s.ctx.store.ticker.value;
  tk.items.find((i) => i.text === "Old").expiresAt = Date.now() - 1;

  // An empty body is fine (and must not hang).
  r = await s.call("PATCH", T, {}, key);
  assert.equal(r.status, 200);

  // Ticker on, fast: plays in order; "once" items drop off, "loop" comes round again.
  r = await s.call("PATCH", T, { on: true, speed: 400 }, key);
  assert.equal(r.status, 200);
  const played = [];
  const deadline = Date.now() + 6000;
  while (played.length < 5 && Date.now() < deadline) {
    const now = s.ctx.store.ticker.value.now;
    if (now && played[played.length - 1] !== now.playId + now.text) played.push(now.playId + now.text);
    await settle(20);
  }
  const texts = played.map((p) => p.replace(/^play_[0-9a-f]+/, ""));
  assert.deepEqual(texts.slice(0, 4), ["Two", "Sponsor", "One", "Sponsor"]);
  r = await s.get(T);
  assert.deepEqual(r.body.queue.map((i) => i.text).filter((x) => x !== "Sponsor"), [], "once items and expired items are gone");

  // A key can remove only its own messages.
  const sponsorId = s.ctx.store.ticker.value.items.find((i) => i.text === "Sponsor").id;
  r = await s.call("DELETE", `${T}/${sponsorId}`, null, key);
  assert.equal(r.status, 404);
  r = await s.call("POST", T, { text: "Mine" }, key);
  r = await s.call("DELETE", T, null, key);
  assert.equal(r.body.removed, 1);

  // The panel: play next, switch mode, off.
  await s.send("ticker:add", { text: "Later", mode: "once" });
  const later = s.ctx.store.ticker.value.items.find((i) => i.text === "Later");
  assert.ok((await s.send("ticker:mode", { id: later.id, mode: "loop" })).ok);
  assert.ok((await s.send("ticker:next", { id: later.id })).ok);
  assert.equal(s.ctx.store.ticker.value.items[0].text, "Later");
  await s.send("ticker:set", { on: false });
  assert.equal(s.ctx.store.ticker.value.now, null);

  // Revoked keys stop working at once.
  await s.send("apikey:revoke", { id: made.result.id });
  r = await s.call("POST", T, { text: "After" }, key);
  assert.equal(r.body.error.code, "BAD_KEY");
});

test("feed diff: new balls, corrections and match changes", () => {
  const view = (seq, eid, runs, extra = {}) => ({ match: { id: "M01" }, seq, last: { eid, isLatest: true }, status: "live", innings: [{ runs, wickets: 0, balls: seq }], ...extra });
  const balls = (from, to) => Array.from({ length: to - from }, (_, i) => ({ seq: from + i + 1 }));
  assert.deepEqual(diff(view(1, "a", 0), view(3, "c", 5), balls).map((e) => e.type), ["ball", "ball"]);
  assert.deepEqual(diff(view(3, "c", 5), view(2, "b", 4), balls).map((e) => e.type), ["correction"]);
  assert.deepEqual(diff(view(3, "c", 5), view(3, "c", 7), balls).map((e) => e.type), ["correction"], "an edit further back");
  assert.deepEqual(diff(view(3, "c", 5), view(3, "c", 5, { status: "break" }), balls).map((e) => e.type), ["status"]);
  assert.deepEqual(diff(view(3, "c", 5), { match: { id: "M02" } }, balls).map((e) => e.type), ["match"]);
});

test("the OBS graphics are public: pages, files and a read-only feed", async (t) => {
  const s = await boot();
  t.after(() => s.http.close());

  // The pages are the same files, with the stand-in for NodeCG's API added before their scripts.
  let r = await s.get("/asl-cricket/graphics/overlay.html");
  assert.equal(r.status, 200);
  assert.match(r.body, /<script src="js\/public-nodecg.js"><\/script>\s*<script src="js\/gfx.js">/);
  r = await s.get("/asl-cricket/graphics/bigscreen.html");
  assert.match(r.body, /public-nodecg\.js/);
  for (const p of ["/asl-cricket/graphics/js/overlay.js", "/asl-cricket/graphics/css/overlay.css", "/asl-cricket/graphics/testfeed.html", "/asl-cricket/shared/fonts/fonts.css"]) {
    assert.equal((await fetch(s.http.base + p)).status, 200, p);
  }
  for (const p of ["/asl-cricket/graphics/../package.json", "/asl-cricket/graphics/js/..%2F..%2Fpackage.json", "/asl-cricket/shared/../cfg/nodecg.json"]) {
    assert.equal((await fetch(s.http.base + p)).status, 404, p);
  }

  // The feed: every value the graphics need, upload addresses made public, then "ready".
  const ctrl = new AbortController();
  const res = await fetch(`${s.http.base}/asl-cricket/graphics/feed`, { signal: ctrl.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = "";
  const until = async (pattern) => {
    const end = Date.now() + 3000;
    while (!pattern.test(text) && Date.now() < end) text += dec.decode((await reader.read()).value || new Uint8Array(), { stream: true });
    return pattern.test(text);
  };
  assert.ok(await until(/event: ready/), "the feed says when the first values are in");
  const names = [...text.matchAll(/^data: (\{"name":"([^"]+)")/gm)].map((m) => m[2]);
  assert.deepEqual(names.sort(), ["air", "assets:fonts", "graphics", "matches", "standings", "stats", "teams", "theme", "ticker"]);
  assert.ok(!/"name":"live"/.test(text), "the undelayed live view is never sent");
  assert.match(text, /\/asl-cricket\/media\/brand\/Abacus-logo\.png/);
  assert.ok(!text.includes('"/assets/asl-cricket/'), "no login-only addresses");

  // Changes follow.
  text = "";
  await s.send("graphics:set", { lower: { type: "custom", title: "Next up", text: "Final at 19:45" } });
  assert.ok(await until(/"name":"graphics".*Final at 19:45/), "a change on air reaches the feed");
  ctrl.abort();
});
