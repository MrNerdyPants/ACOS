"use strict";
/*
 * Accounts: signing in, changing your own password, and the admin's password reset with a
 * one-time password.
 *
 * Where things are kept (both files are in cfg/, which Git ignores):
 *   cfg/nodecg.json        NodeCG's login settings. Each role's password is stored there as a
 *                          salted scrypt hash ("scrypt$N$r$p$salt$hash"), never as text. `npm run
 *                          setup` writes it; this module rewrites it when a password changes.
 *                          Older NodeCG-style hashes (HMAC-SHA256 keyed with login.sessionSecret)
 *                          still work, and are replaced with scrypt at the account's next sign-in.
 *   cfg/acos-accounts.json what NodeCG doesn't know about: who must choose a new password, when a
 *                          one-time password expires, and a short history (who changed or reset
 *                          which password, and when; never the passwords).
 *
 * Signing in: NodeCG's own check reads the passwords once at start, so a changed password would
 * only work after a restart. This module registers its own "local" sign-in check with NodeCG's
 * passport instead. It reads the files on every sign-in, so a change works at once, and it
 * creates the signed-in user exactly as NodeCG does. NodeCG's own check can't read scrypt hashes,
 * so this check is required: if it can't be installed, the server log says so loudly.
 *
 * One-time passwords: an admin's reset replaces the password with a random one-time password,
 * shown to the admin once. It works for one sign-in within OTP_HOURS; a second reset replaces it.
 * That sign-in can only choose a new password (the API refuses everything else until then).
 *
 * Hashing is asynchronous (scrypt runs on Node's thread pool), so a sign-in never pauses the live
 * graphics. Every file change happens after the last await, in one synchronous step, and checks
 * that the stored hash is still the one it verified: two sign-ins with the same one-time password
 * can't both succeed, and a change can't overwrite a reset made a moment earlier.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { ROLES } = require("./roles.js");
const { UserError } = require("./util.js");

const OTP_HOURS = 24;
const MIN_LENGTH = 12;
const MAX_LENGTH = 128;
const HISTORY = 100;
const LEGACY_ADMIN = ["asl"];
const OTP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // easy to read aloud: no 0/O, 1/I/L
// OWASP's scrypt settings for 32 MiB of memory (equivalent to N=2^17, p=1): about 0.25 s per hash.
const SCRYPT = { N: 2 ** 15, r: 8, p: 3, keylen: 32 };
const DISABLED = "disabled$"; // a used one-time password: nothing can sign in until a reset or change

/** A one-time password such as OTP-7KQM-2XRP-9DHT (about 59 random bits). */
function newOneTimePassword() {
  const pick = () => Array.from(crypto.randomBytes(4), (b) => OTP_ALPHABET[b % OTP_ALPHABET.length]).join("");
  return `OTP-${pick()}-${pick()}-${pick()}`;
}

/** NodeCG's format: "<hash>:<hex HMAC keyed with the session secret>", or (old configs) plain text. */
function hashMatches(password, stored, secret) {
  if (typeof password !== "string" || typeof stored !== "string" || !stored) return false;
  const m = /^([^:]+):(.+)$/.exec(stored);
  let expected = stored;
  let actual = password;
  if (m && crypto.getHashes().includes(m[1])) {
    expected = m[2];
    actual = crypto.createHmac(m[1], secret || "").update(password, "utf8").digest("hex");
  }
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(actual));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const scrypt = (password, salt, { N, r, p, keylen }) => new Promise((resolve, reject) => {
  crypto.scrypt(password.normalize("NFC"), salt, keylen, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
});
const isScrypt = (stored) => typeof stored === "string" && stored.startsWith("scrypt$");

/** A new password hash: "scrypt$N$r$p$<salt>$<hash>" (base64url). */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

/** Checks a password against what's stored: scrypt, or an older NodeCG-style hash. */
async function passwordMatches(password, stored, secret) {
  if (typeof password !== "string" || typeof stored !== "string" || !stored || stored.startsWith(DISABLED)) return false;
  if (!isScrypt(stored)) return hashMatches(password, stored, secret);
  const [, n, r, p, salt, hash] = stored.split("$");
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  // Refuse odd settings rather than spend minutes (or gigabytes) on a damaged file.
  if (!(params.N >= 2 ** 10 && params.N <= 2 ** 20 && (params.N & (params.N - 1)) === 0) || !(params.r >= 1 && params.r <= 32) || !(params.p >= 1 && params.p <= 16)) return false;
  const expected = Buffer.from(hash || "", "base64url");
  if (!expected.length) return false;
  const actual = await scrypt(password, Buffer.from(salt || "", "base64url"), { ...params, keylen: expected.length });
  return crypto.timingSafeEqual(actual, expected);
}

/** Writes a file so a reader never sees half of it (temp file, then rename). */
function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* nothing to clean */ }
    if (!["EBUSY", "EXDEV", "EPERM"].includes(err.code)) throw err;
    fs.writeFileSync(file, text, { mode: 0o600 }); // a file mounted on its own can't be replaced, only rewritten
  }
}

function roleOfUser(username) {
  if (ROLES[username]) return username;
  if (LEGACY_ADMIN.includes(username)) return "admin";
  return null;
}

function createAccounts({ nodecg, log, cfgDir, now = () => Date.now() }) {
  const dir = cfgDir || path.join(process.env.NODECG_ROOT || process.cwd(), "cfg");
  const nodecgFile = path.join(dir, "nodecg.json");
  const stateFile = path.join(dir, "acos-accounts.json");
  // What NodeCG started with. Turning the login on or off needs a restart, as before.
  const startedWithLogin = !!(nodecg.config && nodecg.config.login && nodecg.config.login.enabled);
  let strategyInstalled = false;
  const idsByName = new Map(); // username → NodeCG user ids seen at sign-in (to sign sessions out)

  // ---------------------------------------------------------------- files
  function readConfig() {
    try {
      return JSON.parse(fs.readFileSync(nodecgFile, "utf8"));
    } catch (_) {
      return null;
    }
  }
  function localLogin(cfg = readConfig()) {
    const login = cfg && cfg.login;
    if (!login || !login.enabled || !login.local || !login.local.enabled || !login.sessionSecret) return null;
    return { secret: login.sessionSecret, users: Array.isArray(login.local.allowedUsers) ? login.local.allowedUsers : [] };
  }
  function readState() {
    try {
      const s = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      return { accounts: s.accounts && typeof s.accounts === "object" ? s.accounts : {}, history: Array.isArray(s.history) ? s.history : [] };
    } catch (_) {
      return { accounts: {}, history: [] };
    }
  }
  function writeState(state) {
    state.history = state.history.slice(-HISTORY);
    writeAtomic(stateFile, JSON.stringify({ version: 1, ...state }, null, 2) + "\n");
  }
  function setStoredHash(cfg, username, stored) {
    const user = cfg.login.local.allowedUsers.find((u) => u.username === username);
    user.password = stored;
    writeAtomic(nodecgFile, JSON.stringify(cfg, null, 2) + "\n");
  }
  const record = (state, event) => state.history.push({ at: new Date(now()).toISOString(), ...event });

  // ---------------------------------------------------------------- questions
  const available = () => startedWithLogin && strategyInstalled && !!localLogin();
  function status(username) {
    const s = readState().accounts[username] || {};
    const otpPending = !!(s.mustChange && s.otpExpiresAt && !s.otpUsed);
    return {
      mustChange: !!(s.mustChange && s.otpUsed), // signed in with a one-time password, new password not chosen yet
      otpPending,
      otpExpiresAt: otpPending ? s.otpExpiresAt : null,
      otpExpired: otpPending && Date.parse(s.otpExpiresAt) <= now(),
      changedAt: s.changedAt || null,
      changedBy: s.changedBy || null,
    };
  }
  /** Every account, for the admin's list. Never includes a password or hash. */
  function list() {
    const login = localLogin();
    if (!login) return [];
    return login.users.map((u) => {
      const role = roleOfUser(u.username);
      return { username: u.username, role, label: role ? ROLES[role].label : "No access", legacy: LEGACY_ADMIN.includes(u.username), ...status(u.username) };
    });
  }
  const history = (n = 20) => readState().history.slice(-n).reverse();

  // ---------------------------------------------------------------- sign-in
  const storedHashOf = (username) => {
    const login = localLogin();
    const user = login && login.users.find((u) => u.username === username);
    return user ? user.password : null;
  };

  /** Checks a sign-in. A one-time password is used up here. Returns { ok, via, reason }. */
  async function signIn(username, password) {
    const login = localLogin();
    if (!login || typeof username !== "string" || typeof password !== "string") return { ok: false, reason: "no-login" };
    const user = login.users.find((u) => u.username === username);
    if (!user) return { ok: false, reason: "wrong" };
    const stored = user.password;
    if (!(await passwordMatches(password, stored, login.secret))) return { ok: false, reason: "wrong" };
    // From here on, no awaits until the files are written: nothing else can run in between.
    if (storedHashOf(username) !== stored) return { ok: false, reason: "changed" }; // changed or used meanwhile
    const state = readState();
    const s = state.accounts[username];
    if (s && s.mustChange && s.otpExpiresAt && !s.otpUsed) {
      if (Date.parse(s.otpExpiresAt) <= now()) return { ok: false, reason: "expired" };
      // Used once: nobody can sign in with it again. This session may only choose a new password.
      setStoredHash(readConfig(), username, DISABLED + crypto.randomBytes(16).toString("hex"));
      s.otpUsed = true;
      record(state, { event: "otp-used", user: username, by: username });
      writeState(state);
      return { ok: true, via: "otp" };
    }
    if (!isScrypt(stored)) {
      // An older NodeCG-style hash: store this correct password with scrypt instead.
      const upgraded = await hashPassword(password);
      if (storedHashOf(username) === stored) setStoredHash(readConfig(), username, upgraded);
    }
    return { ok: true, via: "password" };
  }

  // ---------------------------------------------------------------- changes
  function checkNew(username, next) {
    if (typeof next !== "string" || next.length < MIN_LENGTH) throw new UserError("WEAK_PASSWORD", `Use at least ${MIN_LENGTH} characters. A short sentence is easy to remember and hard to guess.`, 400);
    if (next.length > MAX_LENGTH) throw new UserError("WEAK_PASSWORD", `Use at most ${MAX_LENGTH} characters.`, 400);
    if (!next.trim()) throw new UserError("WEAK_PASSWORD", "The password can't be only spaces.", 400);
    const name = username.toLowerCase();
    const lower = next.toLowerCase();
    if (lower === name || (name.length >= 4 && lower.includes(name))) throw new UserError("WEAK_PASSWORD", "Don't put the username in the password.", 400);
  }
  function requireAccount(username) {
    if (!available()) throw new UserError("NO_ACCOUNTS", "Sign-in is off on this computer, so there are no passwords to change. `npm run setup` turns it on.", 409);
    const login = localLogin();
    const user = login.users.find((u) => u.username === username);
    if (!user) throw new UserError("NO_ACCOUNT", `There's no account called "${username}".`, 404);
    return { login, user };
  }

  /** The signed-in person changes their own password. */
  async function changePassword(username, current, next) {
    const { login, user } = requireAccount(username);
    const stored = user.password;
    const { mustChange } = status(username);
    checkNew(username, next);
    if (!mustChange && current === next) throw new UserError("WEAK_PASSWORD", "Choose a password different from the current one. Earlier passwords may be used again.", 400);
    // After a one-time password, the person has just proved who they are; there's no current password to ask for.
    if (!mustChange && !(await passwordMatches(String(current || ""), stored, login.secret))) {
      throw new UserError("WRONG_PASSWORD", "Your current password isn't right.", 403);
    }
    const hashed = await hashPassword(next);
    // No awaits from here: a reset made while we were hashing wins, and this change is refused.
    if (storedHashOf(username) !== stored) throw new UserError("CHANGED", "This account's password was just changed or reset elsewhere. Sign in again.", 409);
    setStoredHash(readConfig(), username, hashed);
    const state = readState();
    state.accounts[username] = { changedAt: new Date(now()).toISOString(), changedBy: username };
    record(state, { event: "changed", user: username, by: username });
    writeState(state);
    log.info("Password changed for %s", username);
    return { changed: true };
  }

  /** An admin resets someone else's password. Returns the one-time password (shown once). */
  async function resetPassword(target, by) {
    requireAccount(target);
    if (target === by) throw new UserError("RESET_SELF", "To change your own password, use Change my password.", 400);
    const otp = newOneTimePassword();
    const hashed = await hashPassword(otp);
    // Replaces the password and any earlier one-time password, which stops working at once.
    setStoredHash(readConfig(), target, hashed);
    const expiresAt = new Date(now() + OTP_HOURS * 3600 * 1000).toISOString();
    const state = readState();
    state.accounts[target] = { mustChange: true, otpExpiresAt: expiresAt, otpUsed: false, changedAt: new Date(now()).toISOString(), changedBy: by };
    record(state, { event: "reset", user: target, by });
    writeState(state);
    log.info("%s reset the password for %s (one-time password valid %d hours)", by, target, OTP_HOURS);
    return { username: target, oneTimePassword: otp, expiresAt, hours: OTP_HOURS };
  }

  // ---------------------------------------------------------------- sessions
  /**
   * Signs a person out everywhere (NodeCG keeps sessions in memory). keepSid: the session making
   * the request, when it should stay signed in. Returns how many sessions were ended.
   */
  function signOutEverywhere(req, username, keepSid) {
    const store = req && req.sessionStore;
    const ids = idsByName.get(username);
    if (!store || typeof store.all !== "function" || !ids || !ids.size) return Promise.resolve(0);
    return new Promise((resolve) => {
      store.all((err, sessions) => {
        if (err || !sessions) return resolve(0);
        let ended = 0;
        for (const [sid, s] of Object.entries(sessions)) {
          const id = s && s.passport && s.passport.user;
          if (sid === keepSid || id == null || !ids.has(id)) continue;
          store.destroy(sid, () => {});
          ended++;
        }
        resolve(ended);
      });
    });
  }

  // ---------------------------------------------------------------- NodeCG's sign-in
  /** The check NodeCG's /login/local runs. Mirrors NodeCG's own, with this module's passwords. */
  async function verify(req, username, password, done) {
    try {
      const r = await signIn(username, password);
      log.info("(Local) %s \"%s\" access%s", r.ok ? "Granting" : "Denying", username,
        r.via === "otp" ? " with a one-time password" : r.reason === "expired" ? " (one-time password expired)" : "");
      if (!r.ok) return done(undefined, false);
      const db = req && req.res && req.res.locals && req.res.locals.databaseAdapter;
      if (!db) throw new Error("NodeCG's user database isn't available to the sign-in check");
      const user = await db.upsertUser({ name: username, provider_type: "local", provider_hash: username, roles: [await db.getSuperUserRole()] });
      if (!idsByName.has(username)) idsByName.set(username, new Set());
      idsByName.get(username).add(user.id);
      done(undefined, user);
    } catch (err) {
      done(err);
    }
  }

  function installStrategy() {
    if (!startedWithLogin) return false;
    try {
      // NodeCG's own copy of passport, so the "local" check below replaces NodeCG's.
      const fromNodecg = createRequire(require.resolve("nodecg"));
      const passport = fromNodecg("passport");
      const { Strategy } = fromNodecg("passport-local");
      passport.use("local", new Strategy({ usernameField: "username", passwordField: "password", session: false, passReqToCallback: true }, verify));
      strategyInstalled = true;
    } catch (err) {
      log.error("Sign-in won't work: couldn't take over NodeCG's sign-in check (%s). Passwords are stored with scrypt, which NodeCG's own check can't read. Reinstall the dependencies (npm ci) and restart.", err.message);
    }
    return strategyInstalled;
  }

  return { available, status, list, history, signIn, changePassword, resetPassword, signOutEverywhere, verify, installStrategy, OTP_HOURS, MIN_LENGTH, files: { nodecgFile, stateFile } };
}

module.exports = { createAccounts, hashMatches, hashPassword, passwordMatches, newOneTimePassword, roleOfUser, writeAtomic, SCRYPT, OTP_HOURS, MIN_LENGTH };
