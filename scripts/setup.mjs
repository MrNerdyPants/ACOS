#!/usr/bin/env node
// One-time set-up: writes cfg/nodecg.json with dashboard login turned on.
//
//   npm run setup                         generate a strong password and print it once
//   npm run setup -- --password "..."     use your own (12+ characters)
//   npm run setup -- --no-login           local testing only: no password at all
//   npm run setup -- --port 9090
//
// Only an HMAC of the password is stored; the password itself is printed once and never saved.
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const port = Number(value("port") || 9090);
const noLogin = flag("no-login");
let password = value("password");
if (!noLogin && password && password.length < 12) {
  console.error("Use at least 12 characters for the password.");
  process.exit(1);
}
const generated = !noLogin && !password;
if (generated) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const pick = (n) => Array.from(randomBytes(n), (b) => alphabet[b % alphabet.length]).join("");
  password = `ASL-${pick(5)}-${pick(5)}-${pick(5)}`;
}

const sessionSecret = randomBytes(32).toString("hex");
const hash = (pw) => `sha256:${createHmac("sha256", sessionSecret).update(pw, "utf8").digest("hex")}`;

const config = {
  host: "0.0.0.0",
  port,
  exitOnUncaught: false,
  logging: {
    console: { enabled: true, level: "info", timestamps: true },
    file: { enabled: true, level: "info", path: "logs/nodecg.log", timestamps: true },
  },
  login: noLogin
    ? { enabled: false }
    : {
      enabled: true,
      sessionSecret,
      forceHttpsReturn: false,
      local: { enabled: true, allowedUsers: [{ username: "asl", password: hash(password) }] },
    },
};

mkdirSync(join(root, "cfg"), { recursive: true });
writeFileSync(join(root, "cfg", "nodecg.json"), JSON.stringify(config, null, 2) + "\n");

// The Abacus logo is the default brand mark on the overlay.
const logo = join(root, "..", "Abacus-logo.png");
const target = join(root, "assets", "asl-cricket", "brand", "Abacus-logo.png");
if (existsSync(logo) && !existsSync(target)) {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(logo, target);
}

console.log(`\nWrote cfg/nodecg.json (port ${port}).`);
if (noLogin) {
  console.log("Login is OFF. Use this only on a machine that isn't on a shared network.\n");
} else {
  console.log("Dashboard login:");
  console.log("  username  asl");
  console.log(`  password  ${generated ? password : "(the one you gave)"}`);
  if (generated) console.log("\nThis password is shown once and isn't stored anywhere. Keep it in your password manager.");
  console.log("Graphics URLs carry their own key: copy them from the dashboard's Graphics tab.\n");
}
console.log("Start with:  npm start   then open http://localhost:" + port);
