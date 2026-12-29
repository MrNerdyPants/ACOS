"use strict";
/*
 * Actions: everything the dashboard panels can ask the server to do.
 *
 * A panel calls send("score", { event }) (dashboard/js/common.js). That becomes
 * POST /asl-cricket/actions/score (api/index.js), which checks the person's role (roles.js) and
 * then runs the function registered here. The panel gets back { ok: true, result } or
 * { ok: false, error: { code, message } }. Every action validates its input before it changes
 * anything, so a panel can't store bad data.
 *
 * One file per area. To add an action: pick the file, call handle("area:verb", (data) => …),
 * throw fail(CODE, "Plain message.") for anything the person can fix, give the right roles access
 * in roles.js, and call it from the panel with send("area:verb", data).
 */
const E = require("../../shared/engine.js");
const { UserError } = require("../util.js");

const AREAS = [
  require("./scoring.js"), // score, undo, edit, insert, delete, send to air, air delay
  require("./matches.js"), // fixtures, toss, playing XI, rules, knockouts, tournament settings
  require("./teams.js"), // teams and squads
  require("./design.js"), // the on-air look and saved designs
  require("./graphics.js"), // lower thirds, cards and toggles; the ticker queue; auto-hide
  require("./data.js"), // backup, restore, sample squads, reset, API keys
];

module.exports = function registerActions(ctx) {
  const { log } = ctx;
  const registry = new Map();

  function handle(name, fn) {
    if (registry.has(name)) throw new Error(`Action ${name} is registered twice`);
    registry.set(name, fn);
  }
  for (const register of AREAS) register({ ...ctx, handle });

  /**
   * Runs an action. Returns { ok: true, result } or { ok: false, error }; never throws.
   * `meta.by` is who asked (the signed-in username), for the history of manager approvals.
   */
  function run(name, data, meta = {}) {
    const fn = registry.get(name);
    if (!fn) return { ok: false, error: { code: "NO_ACTION", message: `Unknown action: ${name}` } };
    try {
      return { ok: true, result: fn(data && typeof data === "object" ? data : {}, { by: meta.by || "local" }) ?? null };
    } catch (err) {
      if (!(err instanceof UserError) && !(err instanceof E.EngineError)) log.error("%s failed: %s", name, err.stack || err);
      return { ok: false, error: { code: err.code || "ERROR", message: err.message || String(err), index: err.index } };
    }
  }

  return { run, has: (name) => registry.has(name), names: () => [...registry.keys()] };
};
