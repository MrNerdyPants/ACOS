"use strict";
/*
 * Actions: everything the dashboard panels can ask the server to do.
 *
 * A panel calls send("score", { event }) (dashboard/js/common.js). The server runs the matching
 * function below, and the panel gets back { ok: true, result } or { ok: false, error: { code, message } }.
 * Every action validates its input before it changes anything, so a panel can't store bad data.
 *
 * One file per area. To add an action: pick the file, call handle("area:verb", (data) => …),
 * throw fail(CODE, "Plain message.") for anything the person can fix, and call it from the panel
 * with send("area:verb", data).
 */
const E = require("../../shared/engine.js");
const { UserError } = require("../util.js");

const AREAS = [
  require("./scoring.js"), // score, undo, edit, insert, delete, send to air
  require("./matches.js"), // fixtures, toss, playing XI, rules, knockouts, tournament settings
  require("./teams.js"), // teams and squads
  require("./design.js"), // the on-air look and saved designs
  require("./graphics.js"), // the ticker queue, and the auto-hide timers for lower thirds and cards
  require("./data.js"), // backup, restore, sample squads, reset, API keys
];

module.exports = function registerActions(ctx) {
  const { nodecg, log } = ctx;

  function handle(name, fn) {
    nodecg.listenFor(name, (data, ack) => {
      let result = null;
      let error = null;
      try {
        result = fn(data || {});
      } catch (err) {
        error = { code: err.code || "ERROR", message: err.message || String(err), index: err.index };
        if (!(err instanceof UserError) && !(err instanceof E.EngineError)) log.error("%s failed: %s", name, err.stack || err);
      }
      if (ack && !ack.handled) ack(null, error ? { ok: false, error } : { ok: true, result });
    });
  }

  for (const register of AREAS) register({ ...ctx, handle });
};
