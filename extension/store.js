"use strict";
/*
 * Every piece of state the app keeps, in one place.
 *
 * Each entry is a NodeCG Replicant: a value that the server and every open dashboard panel
 * and graphic share. A change made anywhere reaches everyone within milliseconds. The ones
 * marked "saved" are written to db/ and survive a restart; the others are rebuilt at start.
 *
 * Only the server writes them. Panels ask for changes through actions (actions/*.js), which
 * check the signed-in role (roles.js) and validate the input first.
 */
const Themes = require("../shared/themes.js");
const seed = require("./seed.js");
const { plain } = require("./util.js");

const DEFAULT_GRAPHICS = {
  scorebug: true, brand: true, flashes: true,
  lower: null, // the lower third on air: { type, id, who, title, text, token, until }
  card: null, // the full-screen card on air: { type, innings, team, group, pom, token, until }
  autoHide: { lower: 8, card: 0 }, // seconds; 0 = stays until taken off
};

const DEFAULT_TICKER = {
  on: false, // the ticker bar is switched on
  speed: 150, // crawl speed in pixels per second
  now: null, // the item crawling now: { id, text, mode, source, playId, startedAt, slotMs }
  items: [], // up next, in order: { id, text, mode: "loop" | "once", source, addedAt, expiresAt }
  presets: [], // saved messages for the On air panel
};

module.exports = function createStore(nodecg) {
  const rep = (name, defaultValue, opts = {}) => nodecg.Replicant(name, { defaultValue, ...opts });

  const store = {
    // ---- saved
    teams: rep("teams", seed.teams()), // [{ id, name, short, group, color, color2, text, logo, players: [...] }]
    matches: rep("matches", seed.matches()), // [{ id, no, title, stage, group, teams, slots, rules, toss, xi, events: [...] }]
    tournament: rep("tournament", seed.tournament()), // { name, fullName, venue, date, host, points, defaults }
    liveMatchId: rep("liveMatchId", "M01"), // the match the scorer and the graphics follow
    theme: rep("theme", Themes.normalize(Themes.DEFAULT)), // the look on air
    themePresets: rep("themePresets", Themes.PRESETS.map(Themes.normalize)), // saved designs
    themeDraft: rep("themeDraft", null), // the Design studio's work in progress; "Apply to air" copies it to theme
    graphics: rep("graphics", DEFAULT_GRAPHICS), // what the On air panel has switched on
    ticker: rep("ticker", DEFAULT_TICKER), // the ticker queue; see ticker.js
    settings: rep("settings", { airDelayMs: 1500, hold: false }), // air delay and Hold air
    apiKeys: rep("apiKeys", []), // [{ id, name, hash, hint, createdAt, lastUsedAt }]; see apikeys.js
    teamDrafts: rep("teamDrafts", {}), // { [teamId]: the team manager's draft and its status }; see managers.js

    // ---- rebuilt at start from cfg/acos-team-managers.json (managers.js); no secrets
    teamManagers: rep("teamManagers", {}, { persistent: false }), // { [teamId]: { state, inviteExpiresAt, activeSince, lockedUntil } }

    // ---- rebuilt at start (publisher.js)
    live: rep("live", null, { persistent: false }), // the live match as the scorer sees it, updated at once
    air: rep("air", null, { persistent: false }), // the same, after the air delay: what the graphics and the API show
    standings: rep("standings", {}, { persistent: false }), // points tables by group
    stats: rep("stats", { bat: {}, bowl: {}, leaders: { runs: [], wkts: [], sixes: [] } }, { persistent: false }),
  };

  // Repair anything an older version or a hand edit left behind.
  if (!store.tournament.value.squadDeadline) store.tournament.value.squadDeadline = seed.tournament().squadDeadline;
  store.theme.value = Themes.normalize(plain(store.theme.value));
  store.themeDraft.value = Themes.normalize(plain(store.themeDraft.value || store.theme.value));
  const g = Object.assign(plain(DEFAULT_GRAPHICS), plain(store.graphics.value));
  const oldTicker = g.ticker; // before version 1.1 the ticker was one line of text inside `graphics`
  delete g.ticker;
  store.graphics.value = g;
  const tk = Object.assign(plain(DEFAULT_TICKER), plain(store.ticker.value));
  if (oldTicker && !tk.items.length && !tk.presets.length) {
    if (oldTicker.text) tk.items.push({ id: "tk_migrated", text: oldTicker.text, mode: "loop", source: "console", addedAt: Date.now(), expiresAt: null });
    tk.presets = Array.isArray(oldTicker.presets) ? oldTicker.presets.slice(0, 20) : [];
    tk.on = !!oldTicker.on;
  }
  store.ticker.value = tk;

  return store;
};

module.exports.DEFAULT_GRAPHICS = DEFAULT_GRAPHICS;
module.exports.DEFAULT_TICKER = DEFAULT_TICKER;
