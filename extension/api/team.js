"use strict";
/*
 * The team page for team managers (managers.js does the work). Outside the dashboard: managers
 * never get a dashboard sign-in, so they can't reach NodeCG's own tabs either.
 *
 *   GET  /asl-cricket/team                 the page (team/index.html); an invite opens it as
 *                                          /asl-cricket/team/#invite=<secret>
 *   GET  /asl-cricket/team/api/teams       teams to pick from when signing in
 *   POST /asl-cricket/team/api/invite      { token, password }: open an invite, choose a password
 *   POST /asl-cricket/team/api/signin      { team, password }
 *   POST /asl-cricket/team/api/signout
 *   GET  /asl-cricket/team/api/me          the team, the draft and its status, the deadline
 *   POST /asl-cricket/team/api/draft       { logo, players }: save the draft
 *   POST /asl-cricket/team/api/submit      send the draft for the editor's approval
 *   POST /asl-cricket/team/api/upload?kind=photo|logo   the image as the body (JPEG, PNG, WebP)
 *   GET  /asl-cricket/team/media/<file>    an upload waiting for approval: that team's manager
 *                                          and the signed-in crew only
 *
 * The session is a cookie (HttpOnly, SameSite=Strict, only for /asl-cricket/team). Every POST
 * must also carry "X-ACOS-Team: 1" and come from this site, like the dashboard's actions.
 */
const path = require("node:path");
const { UserError } = require("../util.js");

const COOKIE = "acos_team";

module.exports = function mountTeamRoutes({ router, managers, shapes, roleOf, sameOrigin, readJson, log, root }) {
  const dir = path.join(root, "team");
  const reply = (res, status, code, message) => res.status(status).json({ ok: false, error: { code, message } });
  const tokenOf = (req) => {
    const m = /(?:^|;\s*)acos_team=([\w-]{20,100})/.exec(req.get("cookie") || "");
    return m ? m[1] : null;
  };
  const secure = (req) => req.secure || req.get("x-forwarded-proto") === "https";
  const cookie = (req, value, maxAge) => `${COOKIE}=${value}; Path=/asl-cricket/team; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure(req) ? "; Secure" : ""}`;

  /** Wraps a handler: no caching, the POST checks, one error format. */
  const route = (fn, { post = false, signedIn = false } = {}) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (post && (req.get("x-acos-team") !== "1" || !sameOrigin(req))) return reply(res, 403, "BAD_ORIGIN", "This can only come from the team page.");
      let team = null;
      if (signedIn) {
        team = managers.sessionTeam(tokenOf(req));
        if (!team) return reply(res, 401, "SIGNED_OUT", "You're signed out. Sign in again.");
      }
      const result = await fn(req, res, team);
      if (!res.headersSent) res.json({ ok: true, result });
    } catch (err) {
      if (err instanceof UserError) return reply(res, err.status || 400, err.code, err.message);
      log.error("Team page %s %s failed: %s", req.method, req.originalUrl, err.stack || err);
      reply(res, 500, "SERVER_ERROR", "Something went wrong on the server.");
    }
  };

  function readRaw(req, limit) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on("data", (c) => {
        size += c.length;
        if (size > limit) {
          reject(new UserError("TOO_LARGE", "Use an image of at most 5 MB.", 413));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }
  const signedInAs = (req, res, session) => {
    res.append("Set-Cookie", cookie(req, session.token, session.maxAge));
    return managers.view(session.team);
  };

  // ---------------------------------------------------------------- the page
  const page = (req, res, next) => res.set("Cache-Control", "no-cache").sendFile("index.html", { root: dir }, (err) => err && next(err));
  router.get(["/team", "/team/"], page);
  router.get("/team/assets/:file", (req, res, next) => res.sendFile(req.params.file, { root: dir, dotfiles: "deny" }, (err) => err && next()));

  // ---------------------------------------------------------------- signing in
  router.get("/team/api/teams", route(() => managers.signInList().map((t) => ({ ...t, logo: shapes.media(t.logo) }))));
  router.post("/team/api/invite", route(async (req, res) => {
    const body = await readJson(req);
    return signedInAs(req, res, await managers.acceptInvite(body.token, body.password));
  }, { post: true }));
  router.post("/team/api/signin", route(async (req, res) => {
    const body = await readJson(req);
    return signedInAs(req, res, await managers.signIn(body.team, body.password));
  }, { post: true }));
  router.post("/team/api/signout", route((req, res) => {
    const token = tokenOf(req);
    if (token) managers.endSession(token);
    res.append("Set-Cookie", cookie(req, "", 0));
    return { signedOut: true };
  }, { post: true }));

  // ---------------------------------------------------------------- the squad
  router.get("/team/api/me", route((req, res, team) => managers.view(team), { signedIn: true }));
  router.post("/team/api/draft", route(async (req, res, team) => managers.saveDraft(team, await readJson(req)), { post: true, signedIn: true }));
  router.post("/team/api/submit", route((req, res, team) => managers.submit(team), { post: true, signedIn: true }));
  router.post("/team/api/upload", route(async (req, res, team) => managers.upload(team, String(req.query.kind || ""), await readRaw(req, managers.MAX_UPLOAD)), { post: true, signedIn: true }));

  // ---------------------------------------------------------------- uploads waiting for approval
  router.get("/team/media/:file", (req, res) => {
    const team = managers.sessionTeam(tokenOf(req));
    const crew = !team && roleOf(req);
    const file = team || crew ? managers.uploadPath(req.params.file, team) : null;
    if (!file) return res.status(404).end();
    res.set("Cache-Control", "private, no-store");
    // Relative to the upload folder, so a dot in the install path (~/.local/…) doesn't matter.
    res.sendFile(file.file, { root: file.root, dotfiles: "deny" }, (err) => err && !res.headersSent && res.status(404).end());
  });
};
