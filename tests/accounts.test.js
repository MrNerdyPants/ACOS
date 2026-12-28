"use strict";
/*
 * Accounts: changing your own password, the admin's reset with a one-time password, scrypt and the
 * upgrade of older hashes, the sign-in check that NodeCG runs, signing other sessions out, and the
 * HTTP routes the Your account tab uses.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createFakeNodecg } = require("./helpers/fake-nodecg.js");
const { createAccounts, passwordMatches } = require("../extension/accounts.js");

const PASSWORDS = { admin: "admin pass phrase one", scorer: "scorer pass phrase two", presenter: "presenter pass three", editor: "editor pass phrase four" };

/**
 * A cfg folder as an older `npm run setup` made it: NodeCG-style HMAC-SHA256 hashes. (Today's
 * setup writes scrypt; these older hashes must keep working and be upgraded.) Returns its path.
 */
function makeCfg(root = fs.mkdtempSync(path.join(os.tmpdir(), "acos-accounts-"))) {
  const secret = crypto.randomBytes(32).toString("hex");
  const hash = (pw) => `sha256:${crypto.createHmac("sha256", secret).update(pw, "utf8").digest("hex")}`;
  fs.mkdirSync(path.join(root, "cfg"), { recursive: true });
  const config = {
    host: "127.0.0.1", port: 9191, exitOnUncaught: false, logging: { console: { enabled: true, level: "info" } },
    login: { enabled: true, sessionSecret: secret, forceHttpsReturn: false, local: { enabled: true, allowedUsers: Object.entries(PASSWORDS).map(([username, pw]) => ({ username, password: hash(pw) })) } },
  };
  fs.writeFileSync(path.join(root, "cfg", "nodecg.json"), JSON.stringify(config, null, 2));
  return root;
}
const quietLog = { info() {}, warn() {}, error() {} };
const readCfg = (root) => JSON.parse(fs.readFileSync(path.join(root, "cfg", "nodecg.json"), "utf8"));
const storedOf = (root, user) => readCfg(root).login.local.allowedUsers.find((u) => u.username === user).password;

function accountsIn(root, clock = { t: Date.parse("2027-03-01T09:00:00Z") }) {
  const a = createAccounts({ nodecg: { config: { login: { enabled: true } } }, log: quietLog, cfgDir: path.join(root, "cfg"), now: () => clock.t });
  assert.equal(a.installStrategy(), true, "takes over NodeCG's sign-in check");
  return a;
}
const codeOf = async (promise) => {
  try {
    await promise;
  } catch (err) {
    return err.code;
  }
  return "no error";
};

test("older hashes still work and become scrypt at the next sign-in", async () => {
  const root = makeCfg();
  const a = accountsIn(root);
  assert.match(storedOf(root, "scorer"), /^sha256:/);
  assert.equal((await a.signIn("scorer", "nope")).ok, false);
  assert.match(storedOf(root, "scorer"), /^sha256:/, "a wrong password changes nothing");
  assert.deepEqual(await a.signIn("scorer", PASSWORDS.scorer), { ok: true, via: "password" });
  const stored = storedOf(root, "scorer");
  assert.match(stored, /^scrypt\$32768\$8\$3\$[\w-]{22}\$[\w-]{43}$/, "salted scrypt, settings kept with the hash");
  assert.ok(!stored.includes(PASSWORDS.scorer));
  assert.equal((await a.signIn("scorer", PASSWORDS.scorer)).ok, true, "and it still signs in");
  assert.match(storedOf(root, "editor"), /^sha256:/, "accounts that haven't signed in keep their hash until they do");
});

test("change your own password", async () => {
  const root = makeCfg();
  const a = accountsIn(root);
  assert.equal(a.available(), true);
  assert.equal((await a.signIn("nobody", PASSWORDS.scorer)).ok, false);

  assert.equal(await codeOf(a.changePassword("scorer", "wrong", "a brand new phrase")), "WRONG_PASSWORD");
  assert.equal(await codeOf(a.changePassword("scorer", PASSWORDS.scorer, "short")), "WEAK_PASSWORD");
  assert.equal(await codeOf(a.changePassword("scorer", PASSWORDS.scorer, PASSWORDS.scorer)), "WEAK_PASSWORD", "must differ from the current one");
  assert.equal(await codeOf(a.changePassword("scorer", PASSWORDS.scorer, "the scorer is great")), "WEAK_PASSWORD", "no username inside");
  assert.equal(await codeOf(a.changePassword("scorer", PASSWORDS.scorer, " ".repeat(14))), "WEAK_PASSWORD");

  await a.changePassword("scorer", PASSWORDS.scorer, "green grass at the ground");
  assert.equal((await a.signIn("scorer", PASSWORDS.scorer)).ok, false, "the old password stops working at once");
  assert.equal((await a.signIn("scorer", "green grass at the ground")).ok, true, "the new one works without a restart");
  assert.equal((await a.signIn("admin", PASSWORDS.admin)).ok, true, "other accounts are untouched");

  // NodeCG's file keeps its settings; the password is a salted scrypt hash, never text.
  const cfg = readCfg(root);
  assert.equal(cfg.port, 9191);
  assert.equal(cfg.logging.console.level, "info");
  const stored = storedOf(root, "scorer");
  assert.match(stored, /^scrypt\$/);
  assert.ok(await passwordMatches("green grass at the ground", stored));
  assert.ok(!fs.readFileSync(path.join(root, "cfg", "acos-accounts.json"), "utf8").includes("green grass"), "no password in the account file");
  assert.equal(a.history()[0].event, "changed");

  // Only the current password is refused: an earlier one may be used again.
  await a.changePassword("scorer", "green grass at the ground", "blue sky over the pavilion");
  await a.changePassword("scorer", "blue sky over the pavilion", "green grass at the ground");
  assert.equal((await a.signIn("scorer", "green grass at the ground")).ok, true);
});

test("admin reset: one-time password, used once, then a new password", async () => {
  const root = makeCfg();
  const clock = { t: Date.parse("2027-03-01T09:00:00Z") };
  const a = accountsIn(root, clock);

  assert.equal(await codeOf(a.resetPassword("admin", "admin")), "RESET_SELF");
  assert.equal(await codeOf(a.resetPassword("nobody", "admin")), "NO_ACCOUNT");

  const first = await a.resetPassword("scorer", "admin");
  const r = await a.resetPassword("scorer", "admin");
  assert.match(r.oneTimePassword, /^OTP-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.notEqual(r.oneTimePassword, first.oneTimePassword);
  assert.equal(r.expiresAt, "2027-03-02T09:00:00.000Z", "valid for 24 hours");
  assert.equal((await a.signIn("scorer", first.oneTimePassword)).ok, false, "a second reset cancels the first one-time password");
  assert.equal((await a.signIn("scorer", PASSWORDS.scorer)).ok, false, "the old password stops working at once");
  let s = a.status("scorer");
  assert.ok(s.otpPending && !s.mustChange && !s.otpExpired);
  assert.ok(!JSON.stringify(a.list()).includes(r.oneTimePassword) && !JSON.stringify(a.list()).includes("scrypt"), "the list never shows passwords or hashes");

  clock.t += 3600 * 1000;
  // Two sign-ins with the same one-time password at the same moment: only one gets in.
  const both = await Promise.all([a.signIn("scorer", r.oneTimePassword), a.signIn("scorer", r.oneTimePassword)]);
  assert.deepEqual(both.map((x) => x.ok).sort(), [false, true]);
  assert.equal(both.find((x) => x.ok).via, "otp");
  assert.equal((await a.signIn("scorer", r.oneTimePassword)).ok, false, "a one-time password works once");
  s = a.status("scorer");
  assert.ok(s.mustChange && !s.otpPending, "that sign-in must choose a new password");

  // No current password to give after a one-time password.
  await a.changePassword("scorer", undefined, "my own new phrase here");
  assert.equal(a.status("scorer").mustChange, false);
  assert.equal((await a.signIn("scorer", "my own new phrase here")).ok, true);
  assert.deepEqual(a.history().map((e) => e.event), ["changed", "otp-used", "reset", "reset"]);
  assert.equal(a.history()[2].by, "admin");
});

test("a one-time password expires after 24 hours", async () => {
  const root = makeCfg();
  const clock = { t: Date.parse("2027-03-01T09:00:00Z") };
  const a = accountsIn(root, clock);
  const r = await a.resetPassword("presenter", "admin");
  clock.t += 25 * 3600 * 1000;
  assert.ok(a.status("presenter").otpExpired);
  assert.deepEqual(await a.signIn("presenter", r.oneTimePassword), { ok: false, reason: "expired" });
  // A second reset gives a fresh one.
  const again = await a.resetPassword("presenter", "admin");
  assert.equal((await a.signIn("presenter", again.oneTimePassword)).ok, true);
});

test("NodeCG's sign-in check and signing other sessions out", async () => {
  const root = makeCfg();
  const a = accountsIn(root);
  const upserts = [];
  const db = {
    getSuperUserRole: async () => ({ name: "superuser" }),
    upsertUser: async (u) => (upserts.push(u), { id: `id-${u.name}`, ...u }),
  };
  const req = { res: { locals: { databaseAdapter: db } } };
  const run = (user, pw) => new Promise((resolve) => a.verify(req, user, pw, (err, u) => resolve({ err, u })));

  let r = await run("editor", "wrong password");
  assert.equal(r.u, false);
  r = await run("editor", PASSWORDS.editor);
  assert.equal(r.err, undefined);
  assert.equal(r.u.id, "id-editor");
  assert.deepEqual(upserts[0], { name: "editor", provider_type: "local", provider_hash: "editor", roles: [{ name: "superuser" }] }, "the same user NodeCG makes");

  // Sessions live in express-session's memory store, as in NodeCG.
  const { MemoryStore } = require("express-session");
  const store = new MemoryStore();
  const put = (sid, user) => new Promise((done) => store.set(sid, { cookie: { maxAge: 60000 }, passport: { user } }, done));
  await put("mine", "id-editor");
  await put("other-tablet", "id-editor");
  await put("someone-else", "id-admin");
  const ended = await a.signOutEverywhere({ sessionStore: store }, "editor", "mine");
  assert.equal(ended, 1);
  const left = await new Promise((done) => store.all((err, all) => done(Object.keys(all).sort())));
  assert.deepEqual(left, ["mine", "someone-else"]);
});

test("HTTP: the Account tab's routes, roles, and the block after a one-time password", async (t) => {
  process.env.NODECG_ROOT = makeCfg();
  const fake = createFakeNodecg({ login: true });
  const ctx = require("../extension/index.js")(fake.nodecg);
  const { base, close } = await fake.listen();
  t.after(close);
  const call = async (p, { user, body, headers = {} } = {}) => {
    const h = { "X-ASL-Dashboard": "1", ...headers };
    if (user) h["X-Test-User"] = user;
    if (body !== undefined) h["Content-Type"] = "application/vnd.asl-action+json";
    const r = await fetch(`${base}/asl-cricket/${p}`, { method: body === undefined ? "GET" : "POST", headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, cache: r.headers.get("cache-control"), ...(await r.json()) };
  };

  let me = await call("me", { user: "scorer" });
  assert.deepEqual(me.account, { available: true, mustChangePassword: false, canManage: false, minLength: 12 });
  assert.ok(me.panels.includes("account"));
  assert.equal((await call("me", { user: "admin" })).account.canManage, true);

  // Same protections as actions.
  let r = await call("account/password", { user: "scorer", body: { current: PASSWORDS.scorer, next: "a new scorer phrase" }, headers: { "X-ASL-Dashboard": "" } });
  assert.equal(r.error.code, "BAD_ORIGIN");
  r = await call("account/password", { body: { current: PASSWORDS.scorer, next: "a new phrase here" } });
  assert.equal(r.status, 401);
  r = await call("account/password", { user: "scorer", body: { current: "wrong", next: "a new phrase here" } });
  assert.equal(r.status, 403);
  assert.equal(r.error.code, "WRONG_PASSWORD");
  r = await call("account/password", { user: "scorer", body: { current: PASSWORDS.scorer, next: "a new phrase here" } });
  assert.equal(r.ok, true);
  assert.equal(r.cache, "no-store");

  // Only the admin sees every account and resets passwords.
  r = await call("account/users", { user: "scorer" });
  assert.equal(r.status, 403);
  r = await call("account/users/presenter/reset", { user: "editor", body: {} });
  assert.equal(r.status, 403);
  r = await call("account/users", { user: "admin" });
  assert.deepEqual(r.result.users.map((u) => u.username), ["admin", "scorer", "presenter", "editor"]);
  assert.equal(r.result.users.find((u) => u.username === "scorer").changedBy, "scorer");

  r = await call("account/users/scorer/reset", { user: "admin", body: {} });
  assert.equal(r.ok, true);
  const otp = r.result.oneTimePassword;
  assert.equal(r.cache, "no-store");
  assert.ok(!fake.logs.some((l) => JSON.stringify(l).includes(otp)), "the one-time password is never logged");

  // The scorer signs in with it (NodeCG's check), then can only choose a new password.
  assert.equal((await ctx.accounts.signIn("scorer", otp)).via, "otp");
  me = await call("me", { user: "scorer" });
  assert.equal(me.account.mustChangePassword, true);
  r = await fake.send("score:undo", {}, { user: "scorer" });
  assert.equal(r.status, 403);
  assert.equal(r.error.code, "CHANGE_PASSWORD");
  r = await call("account/password", { user: "scorer", body: { next: "picked at the venue today" } });
  assert.equal(r.ok, true);
  r = await fake.send("settings:set", { airDelayMs: 0 }, { user: "scorer" });
  assert.equal(r.ok, true, "back to normal");
  assert.equal((await ctx.accounts.signIn("scorer", "picked at the venue today")).ok, true);
});

test("HTTP: with sign-in off there are no passwords to change", async (t) => {
  process.env.NODECG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "acos-nologin-"));
  const fake = createFakeNodecg({ login: false });
  require("../extension/index.js")(fake.nodecg);
  const { base, close } = await fake.listen();
  t.after(close);
  const me = await (await fetch(`${base}/asl-cricket/me`)).json();
  assert.equal(me.account.available, false);
  const r = await fetch(`${base}/asl-cricket/account/users`, { headers: { "X-ASL-Dashboard": "1" } });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error.code, "NO_ACCOUNTS");
});
