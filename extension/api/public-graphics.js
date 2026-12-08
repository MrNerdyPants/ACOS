"use strict";
/*
 * The OBS graphics without a login:
 *
 *   /asl-cricket/graphics/overlay.html     the on-air overlay (same options as always: ?layers=…)
 *   /asl-cricket/graphics/bigscreen.html   the lawn-screen scoreboard
 *   /asl-cricket/graphics/testfeed.html    the dummy camera feed
 *
 * NodeCG serves the graphics at /bundles/asl-cricket/graphics/… only to signed-in browsers or
 * with ?key=… in the address. These copies need neither. The pages are the same files; instead of
 * NodeCG's own (login-protected) connection, they get their values from a read-only stream,
 * /asl-cricket/graphics/feed, through a small stand-in for NodeCG's browser API
 * (graphics/js/public-nodecg.js). Nothing can be changed through this route.
 *
 * The stream carries only what viewers see anyway: the on-air match (`air`, never the undelayed
 * `live`), what's on screen (`graphics`, `ticker`), the design (`theme`), tables, teams, fixtures
 * and the list of uploaded fonts. Upload addresses are rewritten to the public /asl-cricket/media/….
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..", "..");
const GRAPHICS = path.join(ROOT, "graphics");
const SHARED = path.join(ROOT, "shared");
const REPLICANTS = ["air", "graphics", "ticker", "theme", "standings", "stats", "teams", "matches"];
const PAGES_WITH_DATA = ["overlay.html", "bigscreen.html"];

module.exports = function publicGraphics({ router, nodecg, store }) {
  const publicUrls = (json) => json.split('"/assets/asl-cricket/').join('"/asl-cricket/media/');
  const sources = Object.fromEntries(REPLICANTS.map((n) => [n, store[n]]));
  sources["assets:fonts"] = nodecg.Replicant("assets:fonts"); // NodeCG's list of uploaded fonts

  // ------------------------------------------------------------------ the read-only stream
  const clients = new Set();
  const message = (name, value) => `event: rep\ndata: ${publicUrls(JSON.stringify({ name, value: value === undefined ? null : value }))}\n\n`;
  for (const [name, rep] of Object.entries(sources)) {
    rep.on("change", (value) => {
      if (!clients.size) return;
      const msg = message(name, value);
      for (const send of clients) send(msg);
    });
  }

  router.get("/graphics/feed", (req, res) => {
    // "no-transform" stops NodeCG's gzip from holding messages back.
    res.set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.flushHeaders && res.flushHeaders();
    const send = (text) => {
      res.write(text);
      if (typeof res.flush === "function") res.flush();
    };
    send("retry: 2000\n\n");
    for (const [name, rep] of Object.entries(sources)) send(message(name, rep.value));
    send(`event: ready\ndata: ${JSON.stringify(Object.keys(sources))}\n\n`);
    clients.add(send);
    const ping = setInterval(() => send(": ping\n\n"), 20000);
    req.on("close", () => {
      clients.delete(send);
      clearInterval(ping);
    });
  });

  // ------------------------------------------------------------------ the pages and their files
  const sendFrom = (dir) => (req, res, next) => res.sendFile(req.params[0], { root: dir, dotfiles: "deny" }, (err) => err && next());

  // The two pages that show live data get the stand-in API, loaded before their own scripts.
  router.get("/graphics/:file", (req, res, next) => {
    if (!PAGES_WITH_DATA.includes(req.params.file)) return next();
    fs.readFile(path.join(GRAPHICS, req.params.file), "utf8", (err, html) => {
      if (err) return next();
      res.set("Cache-Control", "no-store");
      res.type("html").send(html.replace(/<script\b/, '<script src="js/public-nodecg.js"></script>\n  <script'));
    });
  });
  router.get("/graphics/testfeed.html", (req, res, next) => res.sendFile("testfeed.html", { root: GRAPHICS }, (err) => err && next()));
  router.get(/^\/graphics\/((?:css|js)\/[\w.-]+)$/, sendFrom(GRAPHICS));
  router.get(/^\/shared\/((?:fonts\/)?[\w.-]+)$/, sendFrom(SHARED)); // overlay.css imports ../../shared/fonts/fonts.css
};

module.exports.REPLICANTS = REPLICANTS;
