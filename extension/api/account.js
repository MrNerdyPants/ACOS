"use strict";
/*
 * Account routes for the dashboard (extension/accounts.js does the work):
 *
 *   POST /asl-cricket/account/password                 change my own password { current, next }
 *   GET  /asl-cricket/account/users                    admin: every account and its state
 *   POST /asl-cricket/account/users/:username/reset    admin: reset someone's password; returns a
 *                                                      one-time password, shown once
 *
 * Same protections as actions: only this app's dashboard can call them (custom header, same
 * origin), and nothing is cached. Passwords are never logged or returned, except a new
 * one-time password, once, to the admin who asked for it.
 */
const { ROLES, can } = require("../roles.js");

module.exports = function mountAccountRoutes({ router, accounts, roleOf, fromDashboard, readJson, log }) {
  const reply = (res, status, code, message) => res.status(status).json({ ok: false, error: { code, message } });

  /** Common checks. Returns { role, user } or sends the error and returns null. */
  function who(req, res, { write = true } = {}) {
    res.set("Cache-Control", "no-store");
    if (write && !fromDashboard(req)) return reply(res, 403, "BAD_ORIGIN", "This can only come from this app's dashboard."), null;
    if (!accounts.available()) return reply(res, 409, "NO_ACCOUNTS", "Sign-in is off on this computer, so there are no passwords to change. `npm run setup` turns it on."), null;
    const role = roleOf(req);
    if (!role || !req.user) return reply(res, 401, "SIGNED_OUT", "You're signed out. Reload the dashboard and sign in again."), null;
    return { role, user: req.user.name };
  }
  const handle = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err.code && err.status) return reply(res, err.status, err.code, err.message);
      log.error("Account request %s %s failed: %s", req.method, req.originalUrl, err.stack || err);
      reply(res, 500, "SERVER_ERROR", "Something went wrong on the server.");
    }
  };

  router.post("/account/password", handle(async (req, res) => {
    const me = who(req, res);
    if (!me) return;
    const body = await readJson(req);
    await accounts.changePassword(me.user, body.current, body.next);
    // Anyone else signed in with this account (another tablet, an old session) is signed out.
    const signedOut = await accounts.signOutEverywhere(req, me.user, req.sessionID);
    res.json({ ok: true, result: { changed: true, signedOut } });
  }));

  router.get("/account/users", handle(async (req, res) => {
    const me = who(req, res, { write: false });
    if (!me) return;
    if (!can(me.role, "account:manage")) return reply(res, 403, "NOT_ALLOWED", `You're signed in as ${ROLES[me.role].label}. Only the Admin role can see every account.`);
    res.json({ ok: true, result: { you: me.user, hours: accounts.OTP_HOURS, users: accounts.list(), history: accounts.history(20) } });
  }));

  router.post("/account/users/:username/reset", handle(async (req, res) => {
    const me = who(req, res);
    if (!me) return;
    if (!can(me.role, "account:manage")) return reply(res, 403, "NOT_ALLOWED", `You're signed in as ${ROLES[me.role].label}. Only the Admin role can reset passwords.`);
    const result = await accounts.resetPassword(req.params.username, me.user);
    result.signedOut = await accounts.signOutEverywhere(req, req.params.username);
    res.json({ ok: true, result });
  }));
};
