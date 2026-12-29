"use strict";
/*
 * Team managers: invites that work once, passwords and sign-in lock-out, drafts, uploads (type
 * checked, location data stripped, private until approved), submit, the editor's approval or
 * send-back, and the squad deadline.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { createFakeNodecg } = require("./helpers/fake-nodecg.js");
const { createManagers } = require("../extension/managers.js");
const { cleanImage } = require("../extension/images.js");

// ---- tiny test images
function pngWithText() {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2; // 2×2, 8-bit RGB
  const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr),
    chunk("tEXt", Buffer.from("Location\0Lahore 31.52N 74.35E")), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function jpegWithExif() {
  const seg = (marker, data) => { const len = Buffer.alloc(2); len.writeUInt16BE(data.length + 2); return Buffer.concat([Buffer.from([0xff, marker]), len, data]); };
  const sof = Buffer.from([8, 0, 40, 0, 30, 1, 1, 0x11, 0]); // 30×40, one component
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "binary")),
    seg(0xe1, Buffer.from("Exif\0\0GPSLatitude 31.52 GPSLongitude 74.35", "binary")), seg(0xfe, Buffer.from("taken at the ground")),
    seg(0xc0, sof), seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.from([0x12, 0x34, 0x56]), Buffer.from([0xff, 0xd9])]);
}

test("images: type from the bytes, size, and location data stripped", () => {
  const p = cleanImage(pngWithText());
  assert.equal(p.type, "png");
  assert.deepEqual([p.width, p.height], [2, 2]);
  assert.ok(!p.data.includes("Lahore") && p.data.includes("IDAT"));
  const j = cleanImage(jpegWithExif());
  assert.equal(j.type, "jpg");
  assert.deepEqual([j.width, j.height], [30, 40]);
  assert.ok(!j.data.includes("GPS") && !j.data.includes("taken at") && j.data.includes("JFIF"));
  assert.throws(() => cleanImage(Buffer.from("<svg onload=alert(1)>")), /JPEG, PNG or WebP/);
  assert.throws(() => cleanImage(Buffer.from("not a picture at all")), (e) => e.code === "BAD_IMAGE");
});

test("invites: work once, expire after 48 hours, never outlast the deadline", async () => {
  const clock = { t: Date.parse("2027-02-01T09:00:00Z") };
  const store = {
    teams: { value: [{ id: "A1", name: "Team A1", short: "TA1", players: [] }] },
    tournament: { value: { squadDeadline: "2027-03-06T18:59:00.000Z" } },
    teamDrafts: { value: {} }, teamManagers: { value: {} },
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acos-managers-"));
  const m = createManagers({ store, log: { info() {}, warn() {}, error() {} }, cfgDir: dir, assetsDir: dir, now: () => clock.t });

  const a = m.invite("A1", "editor");
  assert.equal(a.expiresAt, "2027-02-03T09:00:00.000Z");
  clock.t += 49 * 3600e3;
  await assert.rejects(m.acceptInvite(a.token, "a long enough password"), (e) => e.code === "INVITE_EXPIRED");

  const b = m.invite("A1", "editor");
  // Two people open the same link at the same moment: only one gets in.
  const both = await Promise.allSettled([m.acceptInvite(b.token, "first long password"), m.acceptInvite(b.token, "second long password")]);
  assert.deepEqual(both.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(both.find((x) => x.status === "rejected").reason.code, "INVITE_USED");
  assert.equal(store.teamManagers.value.A1.state, "active");

  clock.t = Date.parse("2027-03-06T09:00:00Z"); // ten hours before the deadline
  const c = m.invite("A1", "editor");
  assert.equal(c.expiresAt, "2027-03-06T18:59:00.000Z", "capped at the deadline");
  assert.equal(store.teamManagers.value.A1.state, "invited", "a new invite replaces the password");
  assert.ok(!fs.readFileSync(path.join(dir, "acos-team-managers.json"), "utf8").includes(c.token), "only a hash of the invite is stored");
});

async function boot() {
  // A folder starting with a dot, as in ~/.local: uploads must still be served from under it.
  process.env.NODECG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), ".acos-team-"));
  const fake = createFakeNodecg({ login: true });
  const ctx = require("../extension/index.js")(fake.nodecg);
  const { base, close } = await fake.listen();
  const as = (user) => (name, data) => fake.send(name, data, { user });
  const call = async (p, { cookie, body, raw, type, headers = {}, method } = {}) => {
    const h = { ...headers };
    if (cookie) h.Cookie = cookie;
    if (body !== undefined || raw) h["X-ACOS-Team"] = h["X-ACOS-Team"] ?? "1";
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (raw) h["Content-Type"] = type;
    const r = await fetch(`${base}/asl-cricket/team/${p}`, { method: method || (body !== undefined || raw ? "POST" : "GET"), headers: h, body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
    const set = r.headers.get("set-cookie") || "";
    const text = r.headers.get("content-type")?.includes("json") ? await r.json() : await r.arrayBuffer();
    return { status: r.status, set, cookie: (/acos_team=([\w-]*)/.exec(set) || [])[0], ...(text instanceof ArrayBuffer ? { bytes: Buffer.from(text) } : text) };
  };
  return { fake, ctx, base, close, editor: as("editor"), scorer: as("scorer"), call };
}

test("HTTP: invite, password, sign-in, lock-out, new invite and cancel", async (t) => {
  const s = await boot();
  t.after(s.close);
  let r = await s.scorer("team:invite", { id: "A1" });
  assert.equal(r.status, 403, "only the editor and admin invite");
  r = await s.editor("team:invite", { id: "A1" });
  assert.ok(r.ok);
  const token = r.result.token;

  r = await s.call("api/invite", { body: { token, password: "short" } });
  assert.equal(r.error.code, "WEAK_PASSWORD");
  r = await s.call("api/invite", { body: { token, password: "our team plays on saturday" }, headers: { "X-ACOS-Team": "" } });
  assert.equal(r.error.code, "BAD_ORIGIN", "same protections as the dashboard");
  r = await s.call("api/invite", { body: { token, password: "our team plays on saturday" } });
  assert.ok(r.ok);
  assert.equal(r.result.team.id, "A1");
  assert.match(r.set, /HttpOnly/);
  assert.match(r.set, /SameSite=Strict/);
  assert.match(r.set, /Path=\/asl-cricket\/team/);
  const cookie = r.cookie;
  r = await s.call("api/invite", { body: { token, password: "someone else tries it" } });
  assert.equal(r.error.code, "INVITE_USED");

  assert.equal((await s.call("api/me", { cookie })).result.team.id, "A1");
  assert.equal((await s.call("api/me")).status, 401);
  assert.equal(s.ctx.store.teamManagers.value.A1.state, "active");
  const list = (await s.call("api/teams")).result;
  assert.equal(list.find((x) => x.id === "A1").hasManager, true);
  assert.ok(!JSON.stringify(list).includes("hash"));

  r = await s.call("api/signin", { body: { team: "A1", password: "our team plays on saturday" } });
  assert.ok(r.ok && r.cookie);
  for (let i = 0; i < 4; i++) assert.equal((await s.call("api/signin", { body: { team: "A1", password: "wrong guess " + i } })).status, 401);
  r = await s.call("api/signin", { body: { team: "A1", password: "wrong guess 5" } });
  assert.equal(r.error.code, "LOCKED");
  r = await s.call("api/signin", { body: { team: "A1", password: "our team plays on saturday" } });
  assert.equal(r.error.code, "LOCKED", "even the right password waits 15 minutes");
  assert.ok(s.ctx.store.teamManagers.value.A1.lockedUntil);

  // A new invite replaces the password and signs the manager out.
  await s.editor("team:invite", { id: "A1" });
  assert.equal((await s.call("api/me", { cookie })).status, 401);
  r = await s.call("api/signin", { body: { team: "A1", password: "our team plays on saturday" } });
  assert.equal(r.error.code, "NO_MANAGER");
  const again = (await s.editor("team:invite", { id: "A1" })).result.token;
  r = await s.call("api/invite", { body: { token: again, password: "a brand new password" } });
  assert.ok(r.ok);
  await s.editor("team:cancelAccess", { id: "A1" });
  assert.equal((await s.call("api/me", { cookie: r.cookie })).status, 401, "cancelling signs them out");
  assert.equal(s.ctx.store.teamManagers.value.A1.state, "none");
});

test("HTTP: draft, uploads, submit, approve, send back, and the deadline", async (t) => {
  const s = await boot();
  t.after(s.close);
  const tok = (await s.editor("team:invite", { id: "B1" })).result.token;
  const cookie = (await s.call("api/invite", { body: { token: tok, password: "b1 manager long password" } })).cookie;
  const tokB2 = (await s.editor("team:invite", { id: "B2" })).result.token;
  const otherTeam = (await s.call("api/invite", { body: { token: tokB2, password: "b2 manager long password" } })).cookie;

  // Uploads: checked, cleaned, and private until approved.
  let r = await s.call("api/upload?kind=photo", { cookie, raw: jpegWithExif(), type: "image/jpeg" });
  assert.ok(r.ok, JSON.stringify(r.error));
  const photo = r.result.url;
  assert.match(photo, /^\/asl-cricket\/team\/media\/B1-photo-[0-9a-f]{12}\.jpg$/);
  r = await s.call("api/upload?kind=logo", { cookie, raw: pngWithText(), type: "image/png" });
  const logo = r.result.url;
  r = await s.call("api/upload?kind=photo", { cookie, raw: Buffer.from("<script>alert(1)</script>"), type: "image/png" });
  assert.equal(r.error.code, "BAD_IMAGE");
  r = await s.call("api/upload?kind=photo", { raw: jpegWithExif(), type: "image/jpeg" });
  assert.equal(r.status, 401);

  const media = (p, opts) => fetch(`${s.base}${p}`, opts);
  let m = await media(photo, { headers: { Cookie: cookie } });
  assert.equal(m.status, 200);
  assert.ok(!Buffer.from(await m.arrayBuffer()).includes("GPS"), "location data stripped");
  assert.equal((await media(photo)).status, 404, "not public");
  assert.equal((await media(photo, { headers: { Cookie: otherTeam } })).status, 404, "not for another team");
  assert.equal((await media(photo, { headers: { "X-Test-User": "editor" } })).status, 200, "the crew can see it");

  // The draft: only this team's own images; nothing on air yet.
  r = await s.call("api/draft", { cookie, body: { logo, players: [{ name: "Ali Raza", number: "7", role: "bat", photo: "/assets/asl-cricket/photos/someone-else.jpg" }] } });
  assert.equal(r.error.code, "BAD_IMAGE");
  r = await s.call("api/draft", { cookie, body: { logo, players: [{ name: "Ali Raza", number: "7a", role: "bat", photo, captain: true }, { name: "Usman Khan", role: "wk", keeper: true }] } });
  assert.ok(r.ok);
  assert.equal(r.result.draft.status, "draft");
  assert.equal(r.result.draft.players[0].number, "7");
  assert.equal(s.ctx.store.teams.value.find((x) => x.id === "B1").players.length, 0, "nothing on air before approval");
  r = await s.call("api/submit", { cookie, body: {} });
  assert.equal(r.result.draft.status, "submitted");
  const api = await (await fetch(`${s.base}/asl-cricket/api/v1/teams/B1`)).json();
  assert.equal(api.players.length, 0, "the public API never shows a draft");

  // The editor sends it back with a note, the manager changes it, the editor approves.
  assert.equal((await s.scorer("team:approve", { id: "B1" })).status, 403);
  assert.equal((await s.editor("team:sendBack", { id: "B1", note: "x" })).error.code, "NEED_NOTE");
  assert.ok((await s.editor("team:sendBack", { id: "B1", note: "Please add the shirt number for Usman." })).ok);
  r = await s.call("api/me", { cookie });
  assert.equal(r.result.draft.status, "sent-back");
  assert.equal(r.result.draft.note, "Please add the shirt number for Usman.");
  const players = r.result.draft.players;
  players[1].number = "1";
  r = await s.call("api/draft", { cookie, body: { logo, players } });
  assert.equal(r.result.draft.status, "draft");
  assert.equal(r.result.draft.note, "Please add the shirt number for Usman.", "the note stays while they fix it");
  await s.call("api/submit", { cookie, body: {} });
  r = await s.editor("team:approve", { id: "B1" });
  assert.ok(r.ok, JSON.stringify(r.error));

  const team = s.ctx.store.teams.value.find((x) => x.id === "B1");
  assert.deepEqual(team.players.map((p) => [p.name, p.number, p.captain]), [["Ali Raza", "7", true], ["Usman Khan", "1", false]]);
  assert.ok(team.players.every((p) => /^p_[0-9a-f]{10}$/.test(p.id)));
  assert.match(team.players[0].photo, /^\/assets\/asl-cricket\/photos\/B1-photo-[0-9a-f]{12}\.jpg$/);
  assert.match(team.logo, /^\/assets\/asl-cricket\/logos\/B1-logo-[0-9a-f]{12}\.png$/);
  assert.ok(fs.existsSync(path.join(process.env.NODECG_ROOT, team.players[0].photo.replace("/assets/", "assets/"))));
  assert.equal((await media(photo, { headers: { Cookie: cookie } })).status, 404, "moved out of the waiting folder");
  assert.equal(team.name, "Team B1", "the name stays as the editor set it");
  r = await s.call("api/me", { cookie });
  assert.equal(r.result.draft.status, "approved");
  assert.equal(r.result.draft.decidedBy, "editor");
  r = await s.call("api/submit", { cookie, body: {} });
  assert.equal(r.error.code, "NO_CHANGES");

  // A second round, then the deadline passes before the editor looks at it.
  const livePlayers = (await s.call("api/me", { cookie })).result.team.players;
  await s.call("api/draft", { cookie, body: { logo: team.logo, players: [...livePlayers, { name: "Hamza Malik", role: "all" }] } });
  await s.call("api/submit", { cookie, body: {} });
  assert.ok((await s.editor("tournament:save", { squadDeadline: "2026-01-01T00:00:00Z" })).ok);
  r = await s.call("api/me", { cookie });
  assert.equal(r.result.open, false);
  assert.equal((await s.call("api/draft", { cookie, body: { players: [] } })).error.code, "DEADLINE");
  assert.equal((await s.call("api/upload?kind=photo", { cookie, raw: jpegWithExif(), type: "image/jpeg" })).error.code, "DEADLINE");
  assert.equal((await s.editor("team:invite", { id: "A3" })).error.code, "DEADLINE");
  assert.ok((await s.editor("team:approve", { id: "B1" })).ok, "what was submitted in time can still be approved");
  assert.equal(s.ctx.store.teams.value.find((x) => x.id === "B1").players.length, 3);
  assert.equal((await s.editor("tournament:save", { squadDeadline: "not a date" })).error.code, "BAD_DATE");
});
