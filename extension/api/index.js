"use strict";
/*
 * The HTTP side of the app, all under /asl-cricket on the same port as the dashboard (9090):
 *
 *   /asl-cricket/api/v1/…        the public API: scores, matches, teams, tables, ticker, live stream
 *   /asl-cricket/api/live …      the first version (live, standings, fixtures), kept for vMix set-ups
 *   /asl-cricket/screens/<name>  standalone screens for TVs and phones (score, table, fixtures…)
 *   /asl-cricket/media/…         uploaded logos and photos, for the screens and the API
 *
 * None of these need the dashboard login. Reading is open to anyone who can reach the server
 * on the network. Writing (the ticker) needs an API key: see apikeys.js and docs/API.md.
 *
 * To add an endpoint: add a route in v1() below, shape its output in public.js, and document
 * it in docs/API.md. Never change the meaning of an existing field; add a new one instead.
 */
const path = require("node:path");
const { UserError, fail } = require("../util.js");

const ROOT = path.join(__dirname, "..", "..");
const SCREENS = ["score", "scorecard", "table", "fixtures", "leaders", "rotate"];
const MEDIA = ["logos", "photos", "brand", "backgrounds"];
const WRITES_PER_MINUTE = 120;
const BODY_LIMIT = 64 * 1024;

module.exports = function mountHttp(ctx) {
  const { nodecg, store, views, feed, ticker, apiKeys, log } = ctx;
  const out = ctx.shapes; // the public JSON shapes (public.js)
  const router = nodecg.Router();

  // ------------------------------------------------------------------ helpers
  const originOf = (req) => `${req.protocol}://${req.get("host")}`;
  const findMatch = (id) => (store.matches.value || []).find((m) => m.id === id) || fail("NO_MATCH", `No match with id ${id}.`, 404);
  const findTeam = (id) => (store.teams.value || []).find((t) => t.id === id) || fail("NO_TEAM", `No team with id ${id}.`, 404);

  /** Wraps a route: JSON out, UserError → its status and { error: { code, message } }. */
  const route = (fn) => async (req, res) => {
    try {
      const body = await fn(req, res);
      if (body !== undefined && !res.headersSent) res.json(body);
    } catch (err) {
      const known = err instanceof UserError;
      if (!known) log.error("API %s %s failed: %s", req.method, req.originalUrl, err.stack || err);
      if (!res.headersSent) res.status(known ? err.status || 400 : 500).json({ error: { code: known ? err.code : "SERVER_ERROR", message: known ? err.message : "Something went wrong on the server." } });
    }
  };

  /** The request body as JSON. NodeCG's body parser usually has read it already (req._body). */
  function readJson(req) {
    if (req._body || req.readableEnded) return Promise.resolve(req.body && typeof req.body === "object" ? req.body : {});
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on("data", (c) => {
        size += c.length;
        if (size > BODY_LIMIT) {
          reject(new UserError("TOO_LARGE", "The request body is too large.", 413));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        if (!raw) return resolve({});
        try {
          resolve(JSON.parse(raw));
        } catch (_) {
          reject(new UserError("BAD_JSON", "The request body isn't valid JSON.", 400));
        }
      });
      req.on("error", reject);
    });
  }

  /** Writing needs a key: "Authorization: Bearer asl_…" or "X-API-Key: asl_…". */
  const writeCounts = new Map();
  function requireKey(req) {
    const auth = req.get("authorization") || "";
    const secret = (/^Bearer\s+(.+)$/i.exec(auth) || [])[1] || req.get("x-api-key");
    if (!secret) fail("NO_KEY", "This needs an API key. Create one in Backup & settings → API keys.", 401);
    const key = apiKeys.verify(secret.trim());
    if (!key) fail("BAD_KEY", "That API key isn't valid. It may have been revoked.", 401);
    const minute = Math.floor(Date.now() / 60000);
    const c = writeCounts.get(key.id);
    const count = c && c.minute === minute ? c.count + 1 : 1;
    writeCounts.set(key.id, { minute, count });
    if (count > WRITES_PER_MINUTE) fail("SLOW_DOWN", `Too many changes: at most ${WRITES_PER_MINUTE} a minute per key.`, 429);
    return key;
  }

  router.use((req, res, next) => {
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-API-Key, Last-Event-ID");
    res.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    res.set("Cache-Control", "no-store");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  // ------------------------------------------------------------------ API v1
  const V1 = "/api/v1";
  router.get(V1, route((req) => {
    const base = `${originOf(req)}/asl-cricket${V1}`;
    return {
      name: "ASL cricket API", version: 1, docs: "docs/API.md in the app folder",
      endpoints: {
        live: `${base}/live`, stream: `${base}/stream`, matches: `${base}/matches`, match: `${base}/matches/{id}`, balls: `${base}/matches/{id}/balls`,
        teams: `${base}/teams`, team: `${base}/teams/{id}`, player: `${base}/players/{id}`, standings: `${base}/standings`,
        leaders: `${base}/leaders`, tournament: `${base}/tournament`, theme: `${base}/theme`, ticker: `${base}/ticker`,
      },
      screens: SCREENS.map((s) => `${originOf(req)}/asl-cricket/screens/${s}`),
    };
  }));

  router.get(`${V1}/live`, route((req) => out.live(store.air.value, originOf(req))));

  router.get(`${V1}/matches`, route((req) => {
    const { status, group, stage } = req.query;
    return (store.matches.value || [])
      .slice()
      .sort((a, b) => (a.no || 0) - (b.no || 0))
      .map((m) => out.matchRow(m, originOf(req)))
      .filter((m) => (!status || m.status === status) && (!group || m.group === group) && (!stage || m.stage === stage));
  }));
  router.get(`${V1}/matches/:id`, route((req) => out.matchDetail(findMatch(req.params.id), originOf(req))));
  router.get(`${V1}/matches/:id/balls`, route((req) => views.ballLog(findMatch(req.params.id))));

  router.get(`${V1}/teams`, route((req) => (store.teams.value || []).map((t) => out.teamDetail(t, originOf(req)))));
  router.get(`${V1}/teams/:id`, route((req) => out.teamDetail(findTeam(req.params.id), originOf(req))));
  router.get(`${V1}/players/:id`, route((req) => out.playerDetail(req.params.id, originOf(req)) || fail("NO_PLAYER", `No player with id ${req.params.id}.`, 404)));

  router.get(`${V1}/standings`, route((req) => out.standings(originOf(req))));
  router.get(`${V1}/leaders`, route((req) => out.leaders(originOf(req))));
  router.get(`${V1}/tournament`, route(() => out.tournament()));
  router.get(`${V1}/theme`, route((req) => out.theme(originOf(req))));

  // ---- ticker
  router.get(`${V1}/ticker`, route(() => out.ticker()));
  router.post(`${V1}/ticker`, route(async (req, res) => {
    const key = requireKey(req);
    const body = await readJson(req);
    const list = Array.isArray(body.items) ? body.items : [body];
    if (list.length > 20) fail("TOO_MANY", "Send at most 20 messages in one request.");
    const added = list.map((item) => ticker.add(item || {}, `api:${key.name}`));
    res.status(201);
    const shaped = out.ticker();
    return { added: added.map((a) => ({ id: a.id, text: a.text, mode: a.mode, expiresAt: a.expiresAt ? new Date(a.expiresAt).toISOString() : null })), on: shaped.on, queueLength: shaped.queue.length };
  }));
  router.delete(`${V1}/ticker/:id`, route((req) => {
    const key = requireKey(req);
    ticker.remove(req.params.id, { source: `api:${key.name}` });
    return { removed: 1 };
  }));
  router.delete(`${V1}/ticker`, route((req) => {
    const key = requireKey(req);
    return ticker.clear({ source: `api:${key.name}` });
  }));
  router.patch(`${V1}/ticker`, route(async (req) => {
    requireKey(req);
    const body = await readJson(req);
    ticker.configure({ on: body.on, speed: body.speed });
    return out.ticker();
  }));

  // ---- live stream (Server-Sent Events)
  router.get(`${V1}/stream`, (req, res) => {
    const origin = originOf(req);
    const want = req.query.events ? new Set(String(req.query.events).split(",").map((s) => s.trim())) : null;
    // "no-transform" stops NodeCG's gzip from holding events back in its buffer.
    res.set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.flushHeaders && res.flushHeaders();
    const write = (text) => {
      res.write(text);
      if (typeof res.flush === "function") res.flush();
    };
    const absolute = (json) => json.split('"/asl-cricket/media/').join(`"${origin}/asl-cricket/media/`);
    const send = (ev) => {
      if (want && !want.has(ev.type)) return;
      write(`${ev.id ? `id: ${ev.id}\n` : ""}event: ${ev.type}\ndata: ${absolute(JSON.stringify(ev.data))}\n\n`);
    };
    write("retry: 3000\n\n");
    const lastId = Number(req.get("last-event-id") || req.query.lastEventId || 0);
    if (lastId) for (const ev of feed.since(lastId)) send(ev);
    // Start with the current state, so a new client has something to show straight away.
    send({ type: "live", data: out.live(store.air.value) });
    send({ type: "ticker", data: out.ticker() });
    const stop = feed.subscribe(send);
    const ping = setInterval(() => write(": ping\n\n"), 20000);
    req.on("close", () => {
      stop();
      clearInterval(ping);
    });
  });

  router.use(V1, (req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: `No such endpoint: ${req.method} ${req.originalUrl}. See /asl-cricket/api/v1 for the list.` } }));

  // ------------------------------------------------------------------ version 0 (kept as it was)
  router.get("/api/live", (req, res) => res.json(store.air.value || {}));
  router.get("/api/standings", (req, res) => res.json({ groups: store.standings.value, teams: (store.teams.value || []).map(({ players, ...t }) => t) }));
  router.get("/api/fixtures", (req, res) => {
    res.json((store.matches.value || []).map((m) => {
      const r = views.matchRow(m);
      return {
        id: m.id, no: m.no, title: m.title, stage: m.stage, group: m.group, teams: (m.teams || []).map((t) => (t ? views.team(t).name : null)),
        slots: m.slots, status: r.status, result: r.result, scores: r.scores.map((s) => ({ team: views.team(s.team).name, runs: s.runs, wickets: s.wickets, overs: s.overs })),
      };
    }));
  });

  // ------------------------------------------------------------------ standalone screens and media
  const sendFrom = (dir) => (req, res, next) => res.sendFile(req.params.file, { root: dir, dotfiles: "deny" }, (err) => err && next());
  router.get("/screens/assets/:file", sendFrom(path.join(ROOT, "screens")));
  router.get("/screens/fonts/:file", sendFrom(path.join(ROOT, "shared", "fonts")));
  router.get(["/screens", "/screens/:view"], (req, res, next) => {
    if (req.params.view && !SCREENS.includes(req.params.view)) return next();
    res.sendFile("index.html", { root: path.join(ROOT, "screens") }, (err) => err && next(err));
  });
  router.get("/media/:category/:file", (req, res, next) => {
    if (!MEDIA.includes(req.params.category)) return next();
    res.set("Cache-Control", "public, max-age=300");
    sendFrom(path.join(process.env.NODECG_ROOT || process.cwd(), "assets", "asl-cricket", req.params.category))(req, res, next);
  });

  nodecg.mount("/asl-cricket", router);
  return router;
};

module.exports.SCREENS = SCREENS;
