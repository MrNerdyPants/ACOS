"use strict";
/*
 * Roles: the server refuses actions outside the signed-in person's role, refuses requests that
 * don't come from the dashboard, and tells each panel who is signed in.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createFakeNodecg, settle } = require("./helpers/fake-nodecg.js");
const { can, canOpen, roleOf, whoCan } = require("../extension/roles.js");

process.env.NODECG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "asl-cricket-roles-"));

async function boot(login = true) {
  const fake = createFakeNodecg({ login });
  const ctx = require("../extension/index.js")(fake.nodecg);
  const http = await fake.listen();
  const me = async (user) => (await fetch(`${http.base}/asl-cricket/me`, { headers: user ? { "X-Test-User": user } : {} })).json();
  return { ...fake, ctx, http, me };
}

test("the role table", () => {
  assert.equal(roleOf({}, false), "admin", "no login: everyone is admin");
  assert.equal(roleOf({}, true), null);
  assert.equal(roleOf({ user: { name: "scorer" } }, true), "scorer");
  assert.equal(roleOf({ user: { name: "asl" } }, true), "admin", "the old shared account keeps full access");
  assert.equal(roleOf({ user: { name: "someone" } }, true), null);
  assert.ok(can("scorer", "score:undo") && can("scorer", "match:setLive") && !can("scorer", "graphics:set"));
  assert.ok(can("presenter", "ticker:preset:save") && !can("presenter", "team:save"));
  assert.ok(can("editor", "theme:apply") && !can("editor", "data:resetTournament") && !can("editor", "apikey:create"));
  assert.ok(can("admin", "apikey:create"));
  assert.ok(canOpen("scorer", "scorer") && !canOpen("scorer", "design") && canOpen("admin", "data"));
  assert.equal(whoCan("graphics:set"), "the Admin or Presenter role");
});

test("the server enforces roles on every action", async (t) => {
  const s = await boot(true);
  t.after(() => s.http.close());
  const as = (user) => (name, data) => s.send(name, data, { user });
  const scorer = as("scorer");
  const presenter = as("presenter");
  const editor = as("editor");
  const admin = as("admin");

  // Not signed in, or not a known account.
  let r = await s.send("score", { event: { t: "swap" } });
  assert.equal(r.status, 401);
  assert.equal(r.error.code, "SIGNED_OUT");
  r = await as("someone")("score", {});
  assert.equal(r.status, 401);

  // Only the dashboard can call actions.
  r = await s.send("ticker:clear", {}, { user: "admin", headers: { "X-ASL-Dashboard": "" } });
  assert.equal(r.error.code, "BAD_ORIGIN");
  r = await s.send("ticker:clear", {}, { user: "admin", headers: { Origin: "https://evil.example" } });
  assert.equal(r.error.code, "BAD_ORIGIN");

  // Scorer: scoring and air controls, nothing else.
  assert.ok((await admin("data:sampleSquads", {})).ok);
  await settle(5);
  const ids = (team) => s.ctx.store.teams.value.find((x) => x.id === team).players.map((p) => p.id);
  r = await scorer("score", { event: { t: "openers", striker: ids("A1")[0], nonStriker: ids("A1")[1], bowler: ids("A2")[0] } });
  assert.ok(r.ok, JSON.stringify(r));
  r = await scorer("settings:set", { airDelayMs: 2500, hold: true });
  assert.deepEqual(r.result, { airDelayMs: 2500, hold: true });
  r = await scorer("graphics:set", { scorebug: false });
  assert.equal(r.status, 403);
  assert.equal(r.error.code, "NOT_ALLOWED");
  assert.match(r.error.message, /signed in as Scorer.*Presenter/);
  assert.equal((await scorer("apikey:create", { name: "x" })).status, 403);

  // Presenter: graphics and ticker.
  r = await presenter("graphics:set", { autoHide: { lower: 8 }, lower: { type: "batter", who: "striker" } });
  assert.ok(r.ok);
  assert.ok(r.result.lower.token && r.result.lower.until > Date.now(), "the server sets the token and the auto-hide time");
  assert.ok((await presenter("ticker:add", { text: "Hello", mode: "loop" })).ok);
  assert.equal((await presenter("score", { event: { t: "swap" } })).status, 403);
  assert.equal((await presenter("team:save", { name: "X" })).status, 403);

  // Editor: matches, teams, design; not reset, restore or keys.
  r = await editor("team:save", { id: "A1", name: "Finance Falcons", short: "FIN", color: "#123456" });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok((await editor("theme:draft", { theme: s.ctx.store.theme.value })).ok);
  assert.equal((await editor("data:resetTournament", { confirm: "RESET" })).status, 403);
  assert.equal((await editor("data:import", { data: {} })).status, 403);
  assert.equal((await editor("graphics:set", { lower: null })).status, 403);

  // Admin: everything.
  assert.ok((await admin("apikey:create", { name: "ai" })).ok);
  assert.ok((await admin("graphics:set", { lower: null, card: null })).ok);

  // Panels learn who is signed in.
  let me = await s.me("presenter");
  assert.equal(me.role, "presenter");
  assert.deepEqual(me.panels, ["onair", "tournament", "account"]);
  me = await s.me();
  assert.equal(me.signedIn, false);
});

test("graphics:set checks what it puts on air", async (t) => {
  const s = await boot(false);
  t.after(() => s.http.close());
  let r = await s.send("graphics:set", { lower: { type: "nonsense" } });
  assert.equal(r.error.code, "BAD_GRAPHIC");
  r = await s.send("graphics:set", { lower: { type: "custom", title: "", text: "" } });
  assert.equal(r.error.code, "BAD_GRAPHIC");
  r = await s.send("graphics:set", { autoHide: { card: 0 }, card: { type: "points", group: "A", extra: "ignored" } });
  assert.ok(r.ok);
  assert.equal(r.result.card.until, null, "auto-hide 0 means it stays up");
  assert.equal(r.result.card.extra, undefined);
  assert.equal(s.ctx.store.graphics.value.card.group, "A");
  // With the login off, the panel is told everything is allowed.
  const me = await s.me();
  assert.equal(me.role, "admin");
  assert.equal(me.login, false);
});

test("a large backup can be restored (over NodeCG's 100 KB body limit)", async (t) => {
  const s = await boot(false);
  t.after(() => s.http.close());
  const backup = (await s.send("data:export", {})).result;
  const r = await s.send("data:import", { data: backup, padding: "x".repeat(300000) });
  assert.ok(r.ok, JSON.stringify(r.error));
  assert.equal(r.result.matches, 15);
});

test("with the login on, the graphics, screens and API still need no login", async (t) => {
  const s = await boot(true);
  t.after(() => s.http.close());
  for (const p of ["/asl-cricket/graphics/overlay.html", "/asl-cricket/graphics/bigscreen.html", "/asl-cricket/screens/score", "/asl-cricket/api/v1/live"]) {
    assert.equal((await fetch(s.http.base + p)).status, 200, p);
  }
  const ctrl = new AbortController();
  const res = await fetch(`${s.http.base}/asl-cricket/graphics/feed`, { signal: ctrl.signal });
  assert.equal(res.status, 200);
  ctrl.abort();
  // …but changing anything does.
  assert.equal((await s.send("graphics:set", { scorebug: false })).status, 401);
});
