"use strict";
/*
 * Keeps the derived state up to date whenever the stored data changes:
 *
 *   live       the live match view, rebuilt at once (the scorer's own screen follows this)
 *   air        a copy of live that waits for the air delay, or is held during a review.
 *              The overlay, the screens and the public API all read `air`, so a slip that
 *              is undone within the delay never reaches the stream.
 *   standings  points tables; stats: player totals and leaders
 *
 * Changes are batched: ten changes in the same moment cause one rebuild.
 */
const T = require("../shared/tournament.js");
const { plain, clamp } = require("./util.js");

module.exports = function createPublisher({ store, views, log }) {
  let airTimer = null;
  let pendingSince = 0;

  function publish() {
    // A fresh copy: NodeCG doesn't let one object belong to two replicants.
    const view = plain(views.liveView(store.liveMatchId.value));
    store.live.value = view;
    const s = store.settings.value || {};
    if (s.hold) return;
    const delay = clamp(s.airDelayMs, 0, 10000, 0);
    if (!delay) {
      store.air.value = plain(view);
      return;
    }
    const now = Date.now();
    if (!airTimer) pendingSince = now;
    clearTimeout(airTimer);
    // Restart the delay on every change, but never hold an update for more than 2× the delay.
    const wait = Math.max(0, Math.min(delay, pendingSince + 2 * delay - now));
    airTimer = setTimeout(flushAir, wait);
  }

  /** Sends the live view to air now (the scorer's "Send now" button, or releasing Hold). */
  function flushAir() {
    clearTimeout(airTimer);
    airTimer = null;
    store.air.value = plain(store.live.value);
  }

  function updateTables() {
    const ms = plain(store.matches.value) || [];
    const ts = plain(store.teams.value) || [];
    store.standings.value = T.standings(ms, ts, { points: (store.tournament.value || {}).points });
    const s = T.playerStats(ms);
    store.stats.value = { ...s, leaders: T.leaders(s) };
  }

  let pending = null;
  function rebuildSoon() {
    if (pending) return;
    pending = setImmediate(() => {
      pending = null;
      views.refresh();
      try {
        publish();
        updateTables();
      } catch (err) {
        log.error("Couldn't rebuild the live view: %s", err.stack || err.message);
      }
    });
  }

  // The first values go straight to air: after a restart the graphics are right at once.
  views.refresh();
  store.live.value = plain(views.liveView(store.liveMatchId.value));
  store.air.value = plain(store.live.value);
  updateTables();

  for (const r of [store.teams, store.matches, store.liveMatchId, store.tournament]) r.on("change", rebuildSoon);
  store.settings.on("change", (nv, ov) => {
    if (ov && ov.hold && !nv.hold) flushAir();
  });

  return { flushAir };
};
