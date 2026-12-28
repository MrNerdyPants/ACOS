#!/usr/bin/env node
// Sets up the dashboard login: one account per role (admin, scorer, presenter, editor), each
// with its own password. Writes cfg/nodecg.json. After that, people change their own passwords
// in the dashboard's Your account tab, and the admin resets anyone else's there (with a one-time
// password). This script is for the first set-up, and for when the admin password itself is lost.
//
//   npm run setup                                 first time: makes a password for every role and prints them once
//   npm run setup -- --reset scorer               a new password for one role; the others keep theirs
//                                                 (works at the next sign-in, no restart needed)
//   npm run setup -- --reset scorer --password "your own phrase"   choose it yourself (12+ characters)
//   npm run setup -- --reset all                  new passwords for every role (signs everyone out)
//   npm run setup -- --status                     shows which accounts exist (never the passwords)
//   npm run setup -- --port 9090 --host 127.0.0.1 where the app listens (127.0.0.1 behind a reverse proxy)
//   npm run setup -- --no-login                   local testing only: no passwords at all
//
// Passwords are never saved: only a salted scrypt hash of each, in the same format the app uses
// (extension/accounts.js). If one is lost, reset it. What each role may do is in extension/roles.js.
// The dashboard keeps who must choose a new password in cfg/acos-accounts.json; a reset here
// clears that for the role.
import { randomBytes, scryptSync } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { ROLES } = createRequire(import.meta.url)("../extension/roles.js");
const ROLE_NAMES = Object.keys(ROLES);
const cfgPath = join(root, "cfg", "nodecg.json");
const accountsPath = join(root, "cfg", "acos-accounts.json"); // written by the dashboard (extension/accounts.js)

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const stop = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};

const existing = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, "utf8")) : null;
const users = (existing && existing.login && existing.login.enabled && existing.login.local && existing.login.local.allowedUsers) || [];
const hasRoles = users.some((u) => ROLE_NAMES.includes(u.username));

// ---- --status: list the accounts, then stop
if (flag("status")) {
  if (!existing || !existing.login || !existing.login.enabled) console.log("\nLogin is OFF. Run `npm run setup` to turn it on.\n");
  else {
    console.log("\nLogin is ON. Accounts:");
    for (const u of users) console.log(`  ${u.username.padEnd(10)} ${ROLES[u.username] ? ROLES[u.username].about : "(old shared account: full access)"}`);
    console.log("\nPasswords can't be shown: only their hashes are stored. Reset one with: npm run setup -- --reset <role>\n");
  }
  process.exit(0);
}

// ---- what to (re)create
const noLogin = flag("no-login");
const reset = value("reset");
const chosen = value("password");
if (reset && reset !== "all" && !ROLE_NAMES.includes(reset)) stop(`Unknown role "${reset}". Roles: ${ROLE_NAMES.join(", ")}, or all.`);
if (chosen && chosen.length < 12) stop("Use at least 12 characters for the password.");
if (chosen && (!reset || reset === "all")) stop('--password goes with one role, e.g. --reset scorer --password "..."');
if (reset && reset !== "all" && !hasRoles) stop("The role accounts don't exist yet. Run `npm run setup` first; it makes all of them.");
if (!noLogin && hasRoles && !reset) {
  stop("The login is already set up, so nothing was changed.\n" +
    "  A new password for one role:   npm run setup -- --reset scorer\n" +
    "  New passwords for every role:  npm run setup -- --reset all\n" +
    "  See the accounts:              npm run setup -- --status");
}
const singleRole = !noLogin && hasRoles && reset && reset !== "all";
const toMake = noLogin ? [] : singleRole ? [reset] : ROLE_NAMES;

// A single-role reset keeps the session secret; anything else starts a new one, which signs everyone out.
const sessionSecret = singleRole ? existing.login.sessionSecret : randomBytes(32).toString("hex");
const { SCRYPT } = createRequire(import.meta.url)("../extension/accounts.js");
const hash = (pw) => {
  const salt = randomBytes(16);
  const params = { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 256 * SCRYPT.N * SCRYPT.r + 1024 * 1024 };
  const key = scryptSync(pw.normalize("NFC"), salt, SCRYPT.keylen, params);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), key.toString("base64url")].join("$");
};
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"; // no 0/O, 1/l/I
const generate = () => {
  const pick = (n) => Array.from(randomBytes(n), (b) => alphabet[b % alphabet.length]).join("");
  return `ASL-${pick(5)}-${pick(5)}-${pick(5)}`;
};

const made = toMake.map((role) => ({ role, password: chosen || generate() }));
const keep = singleRole ? users.filter((u) => u.username !== reset && ROLE_NAMES.includes(u.username)) : [];
const allowedUsers = [...keep, ...made.map((m) => ({ username: m.role, password: hash(m.password) }))]
  .sort((a, b) => ROLE_NAMES.indexOf(a.username) - ROLE_NAMES.indexOf(b.username));

const config = {
  ...(existing || {}),
  host: value("host") || (existing && existing.host) || "0.0.0.0",
  port: Number(value("port") || (existing && existing.port) || 9090),
  exitOnUncaught: false,
  logging: (existing && existing.logging) || {
    console: { enabled: true, level: "info", timestamps: true },
    file: { enabled: true, level: "info", path: "logs/nodecg.log", timestamps: true },
  },
  login: noLogin
    ? { enabled: false }
    : { enabled: true, sessionSecret, forceHttpsReturn: false, local: { enabled: true, allowedUsers } },
};

mkdirSync(join(root, "cfg"), { recursive: true });
writeFileSync(cfgPath, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });

// A password set here replaces any one-time password or "must choose a new password" state.
if (existsSync(accountsPath) || !noLogin) {
  let state = { accounts: {}, history: [] };
  try { state = { accounts: {}, history: [], ...JSON.parse(readFileSync(accountsPath, "utf8")) }; } catch (_) { /* none yet */ }
  const at = new Date().toISOString();
  if (singleRole) {
    delete state.accounts[reset];
    state.history.push({ at, event: "setup-reset", user: reset, by: "npm run setup" });
  } else {
    state.accounts = {};
    state.history.push({ at, event: "setup", user: "all", by: "npm run setup" });
  }
  state.history = state.history.slice(-100);
  writeFileSync(accountsPath, JSON.stringify({ ...state, version: 1 }, null, 2) + "\n", { mode: 0o600 });
}

// The Abacus logo is the default brand mark on the overlay.
const logo = join(root, "..", "Abacus-logo.png");
const target = join(root, "assets", "asl-cricket", "brand", "Abacus-logo.png");
if (existsSync(logo) && !existsSync(target)) {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(logo, target);
}

// ---- tell the person what happened
console.log(`\nWrote cfg/nodecg.json (listening on ${config.host}:${config.port}).`);
if (noLogin) {
  console.log("Login is OFF: anyone who can reach this PC can use the dashboard. Local testing only.\n");
} else {
  console.log("\nDashboard sign-in. Shown ONCE and not stored anywhere: put them in your password manager now.\n");
  console.log("  Role        Username    Password                  Can use");
  for (const m of made) {
    const r = ROLES[m.role];
    console.log(`  ${r.label.padEnd(11)} ${m.role.padEnd(11)} ${(chosen ? "(the one you chose)" : m.password).padEnd(25)} ${r.about}`);
  }
  if (singleRole) console.log("\nThe other roles keep their passwords.");
  else console.log("\nEveryone who was signed in is signed out.");
  console.log("Give each person only their own role's password. The OBS overlay needs no password:");
  console.log("http://<this-machine>:" + config.port + "/asl-cricket/graphics/overlay.html");
}
if (singleRole) console.log("\nThe new password works at the next sign-in; no restart needed. From now on, people can change their own password in the dashboard's Your account tab.\n");
else console.log("\nRestart the app for this to take effect:  npm start   then open http://localhost:" + config.port + "\nAfter that, people change their own passwords in the dashboard's Your account tab, and the admin resets anyone else's there.\n");
