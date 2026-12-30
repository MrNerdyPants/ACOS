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

// The dashboard context NodeCG builds (bootstrap.js → getDashboardContext and parseWorkspaces),
// from this bundle's panels in package.json.
function nodecgDashboardContext() {
  const panels = require("../package.json").nodecg.dashboardPanels.map((p) => ({ ...p, workspace: (p.workspace || "default").toLowerCase(), fullbleed: !!p.fullbleed }));
  const workspaces = [];
  const names = new Set();
  for (const p of panels) {
    if (p.dialog) continue;
    if (p.fullbleed) workspaces.push({ name: `__nodecg_fullbleed__asl-cricket_${p.name}`, label: p.title, route: `fullbleed/${p.name}`, fullbleed: true });
    else names.add(p.workspace);
  }
  for (const name of names) workspaces.push({ name, label: name, route: `workspace/${name}` });
  workspaces.sort((a, b) => a.label.localeCompare(b.label));
  return { bundles: [{ name: "asl-cricket", dashboard: { panels } }], workspaces, publicConfig: {} };
}

test("each role sees only its own dashboard tabs, and its main screen opens first", () => {
  const { tabsFor } = require("../extension/tabs.js");
  const ctx = nodecgDashboardContext();
  const before = JSON.stringify(ctx);
  const tabs = (role) => tabsFor(ctx, role, "asl-cricket").workspaces.map((w) => w.label);
  const panels = (role) => tabsFor(ctx, role, "asl-cricket").bundles[0].dashboard.panels.map((p) => p.name);
  assert.equal(ctx.workspaces[0].label, "Design studio", "NodeCG on its own opens everyone on Design studio (QA bug 1)");
  assert.deepEqual(tabs("scorer"), ["Scorer", "tournament", "Your account"]);
  assert.deepEqual(tabs("presenter"), ["On air", "tournament", "Your account"]);
  assert.deepEqual(tabs("editor"), ["Matches", "Teams & players", "Design studio", "tournament", "Your account"]);
  assert.deepEqual(panels("scorer"), ["scorer", "tournament", "account"], "Backup & settings (admin) leaves the Tournament tab");
  assert.equal(tabsFor(ctx, "admin", "asl-cricket"), ctx, "the admin keeps every tab");
  assert.equal(tabsFor(ctx, null, "asl-cricket"), ctx);
  assert.equal(JSON.stringify(ctx), before, "NodeCG's cached context is never changed");
  for (const role of ["scorer", "presenter", "editor"]) {
    for (const p of panels(role)) assert.ok(canOpen(role, p), `${role} gets only panels it may open`);
  }
});

test("the dashboard page NodeCG renders is trimmed for the person signed in", async (t) => {
  const { installTabFilter } = require("../extension/tabs.js");
  const express = require("express");
  const ctx = nodecgDashboardContext();
  const loginOn = { value: true };
  assert.ok(installTabFilter({ bundleName: "asl-cricket", roleOf: (req) => roleOf(req, loginOn.value), log: console }));
  const views = fs.mkdtempSync(path.join(os.tmpdir(), "acos-tabs-"));
  for (const f of ["dashboard.tmpl", "other.tmpl"]) fs.writeFileSync(path.join(views, f), "");
  const app = express();
  app.engine("tmpl", (file, options, cb) => cb(null, JSON.stringify(options.workspaces.map((w) => w.route))));
  app.get("/dashboard/", (req, res) => {
    req.user = req.get("x-test-user") ? { name: req.get("x-test-user") } : undefined;
    res.render(path.join(views, "dashboard.tmpl"), ctx); // the same call NodeCG makes
  });
  app.get("/other", (req, res) => res.render(path.join(views, "other.tmpl"), ctx));
  const server = app.listen(0);
  t.after(() => server.close());
  const get = async (p, user) => (await fetch(`http://127.0.0.1:${server.address().port}${p}`, { headers: user ? { "X-Test-User": user } : {} })).json();
  assert.deepEqual(await get("/dashboard/", "scorer"), ["fullbleed/scorer", "workspace/tournament", "fullbleed/account"]);
  assert.deepEqual(await get("/dashboard/", "presenter"), ["fullbleed/onair", "workspace/tournament", "fullbleed/account"]);
  assert.equal((await get("/dashboard/", "editor"))[0], "fullbleed/matches");
  assert.equal((await get("/dashboard/", "admin")).length, ctx.workspaces.length);
  assert.equal((await get("/other", "scorer")).length, ctx.workspaces.length, "other pages are left alone");
  loginOn.value = false;
  assert.equal((await get("/dashboard/")).length, ctx.workspaces.length, "login off: every tab");
});
