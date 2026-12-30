"use strict";
/*
 * Server side of the ASL cricket graphics: the NodeCG extension. NodeCG calls this once at
 * start. It wires the parts together; each part lives in its own file and has a comment at
 * the top saying what it does. docs/ARCHITECTURE.md shows how they fit.
 *
 *   store.js       all state (NodeCG Replicants): teams, matches, theme, ticker…
 *   views.js       read models: live match view, scorecards, ball log, fixtures
 *   publisher.js   live view → air (after the air delay), points table, player stats
 *   ticker.js      the ticker queue and its playback clock
 *   feed.js        live events (ball, status, …) for the API's stream
 *   apikeys.js     keys for programs that write through the API
 *   roles.js       who may open which panel and run which action
 *   tabs.js        shows each role only its own dashboard tabs
 *   accounts.js    sign-in, changing passwords, the admin's reset with one-time passwords
 *   managers.js    team managers: invites, the team page, drafts, the editor's approval
 *   images.js      checks uploaded photos and logos, and strips their location data
 *   backups.js     backup files
 *   actions/       what the dashboard panels can ask the server to do
 *   api/           HTTP API, live stream, screens, media, and the role-checked action route
 *
 * Data flows one way: an action changes stored data → publisher rebuilds live and air →
 * graphics, screens and the feed follow air.
 */
const createStore = require("./store.js");
const createViews = require("./views.js");
const createPublisher = require("./publisher.js");
const createTicker = require("./ticker.js");
const { createFeed } = require("./feed.js");
const createApiKeys = require("./apikeys.js");
const createBackups = require("./backups.js");
const { createAccounts } = require("./accounts.js");
const { createManagers } = require("./managers.js");
const createPublic = require("./api/public.js");
const registerActions = require("./actions/index.js");
const mountHttp = require("./api/index.js");

module.exports = function (nodecg) {
  const log = nodecg.log;

  const store = createStore(nodecg);
  const views = createViews(store, log);
  const publisher = createPublisher({ store, views, log });
  const ticker = createTicker({ store, log });
  const shapes = createPublic({ store, views });
  const feed = createFeed({ store, views, publicLive: shapes.live });
  const apiKeys = createApiKeys({ store });
  const backups = createBackups({ store, log });
  const accounts = createAccounts({ nodecg, log });
  accounts.installStrategy(); // NodeCG's sign-in now reads passwords live, so changes work without a restart
  const managers = createManagers({ store, log });

  store.ticker.on("change", (nv, ov) => {
    if (ov) feed.emit("ticker", shapes.ticker());
  });

  const ctx = { nodecg, log, store, views, publisher, ticker, feed, apiKeys, backups, shapes, accounts, managers };
  ctx.actions = registerActions(ctx);
  mountHttp(ctx);

  log.info("ASL cricket ready: %d teams, %d matches, live match %s. API and screens at /asl-cricket/api/v1 and /asl-cricket/screens",
    store.teams.value.length, store.matches.value.length, store.liveMatchId.value || "none");
  return ctx; // for tests
};
