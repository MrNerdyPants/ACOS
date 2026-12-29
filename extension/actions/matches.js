"use strict";
/*
 * Fixtures and the tournament: create and edit matches (teams, toss, playing XI, rules),
 * choose the live match, fill the knockouts from the points table, tournament settings.
 */
const E = require("../../shared/engine.js");
const T = require("../../shared/tournament.js");
const seed = require("../seed.js");
const { plain, clamp, text, newId, fail } = require("../util.js");

const STAGES = ["group", "semi", "final", "friendly", "other"];

/** Match rules with every value checked; anything missing comes from `base`, then the ASL defaults. */
function cleanRules(r, base) {
  const d = Object.assign({}, seed.RULES, base || {});
  r = r || {};
  return {
    oversPerInnings: clamp(r.oversPerInnings ?? d.oversPerInnings, 1, 50, 4) | 0,
    ballsPerOver: clamp(r.ballsPerOver ?? d.ballsPerOver, 4, 8, 6) | 0,
    playersPerSide: clamp(r.playersPerSide ?? d.playersPerSide, 2, 15, 11) | 0,
    wideRuns: clamp(r.wideRuns ?? d.wideRuns, 0, 2, 1) | 0,
    noBallRuns: clamp(r.noBallRuns ?? d.noBallRuns, 0, 2, 1) | 0,
    freeHit: !!(r.freeHit ?? d.freeHit),
    newBatterOnStrikeAfterCatch: !!(r.newBatterOnStrikeAfterCatch ?? d.newBatterOnStrikeAfterCatch),
    maxOversPerBowler: clamp(r.maxOversPerBowler ?? d.maxOversPerBowler, 0, 20, 0) | 0,
    consecutiveOvers: !!(r.consecutiveOvers ?? d.consecutiveOvers),
    lastManStands: !!(r.lastManStands ?? d.lastManStands),
    superOverOvers: clamp(r.superOverOvers ?? d.superOverOvers, 1, 2, 1) | 0,
    superOverWickets: clamp(r.superOverWickets ?? d.superOverWickets, 1, 5, 2) | 0,
  };
}

module.exports = function matchActions({ store, handle, managers }) {
  const { matches, teams, tournament, liveMatchId } = store;
  const teamIds = () => new Set((teams.value || []).map((t) => t.id));
  const findMatch = (id) => (matches.value || []).find((x) => x.id === id) || fail("NO_MATCH", "That match doesn't exist.");

  handle("match:save", (data) => {
    const list = matches.value;
    const existing = data.id ? list.find((x) => x.id === data.id) : null;
    const known = teamIds();
    const ids = Array.isArray(data.teams) ? data.teams.map((t) => (t && known.has(t) ? t : null)) : existing ? existing.teams : [null, null];
    if (ids[0] && ids[0] === ids[1]) fail("SAME_TEAM", "Pick two different teams.");
    const next = {
      ...(existing ? plain(existing) : { id: newId("m"), no: list.length + 1, events: [], slots: null }),
      title: text(data.title, 60) || (existing ? existing.title : `Match ${list.length + 1}`),
      stage: STAGES.includes(data.stage) ? data.stage : existing ? existing.stage : "friendly",
      group: text(data.group ?? (existing ? existing.group : ""), 4),
      venue: text(data.venue ?? (existing ? existing.venue : ""), 60),
      time: text(data.time ?? (existing ? existing.time : ""), 20),
      teams: ids,
      rules: cleanRules(data.rules || (existing && existing.rules), (tournament.value || {}).defaults),
      toss: data.toss === null ? null : data.toss && ids.includes(data.toss.winner)
        ? { winner: data.toss.winner, decision: data.toss.decision === "bowl" ? "bowl" : "bat" } : existing ? plain(existing.toss) : null,
      xi: {},
    };
    // Only players from each team's squad can be in its XI.
    const xiIn = data.xi || (existing ? existing.xi : {}) || {};
    for (const tid of ids.filter(Boolean)) {
      const squad = new Set(((teams.value || []).find((t) => t.id === tid) || {}).players?.map((p) => p.id) || []);
      const pick = Array.isArray(xiIn[tid]) ? xiIn[tid].filter((p) => squad.has(p)) : [];
      if (pick.length) next.xi[tid] = [...new Set(pick)];
    }
    if (existing && existing.events.length) {
      const before = plain(existing);
      if (before.teams.join() !== next.teams.join()) fail("LOCKED", "Teams can't change once scoring has started. Reset the match first.");
      if (JSON.stringify(before.toss) !== JSON.stringify(next.toss)) fail("LOCKED", "The toss can't change once scoring has started. Reset the match first.");
      E.compute(next); // rules or XI changes must still fit the balls already scored
    }
    if (existing) Object.assign(existing, next);
    else list.push(next);
    return { id: next.id };
  });

  handle("match:delete", ({ id }) => {
    const i = matches.value.findIndex((x) => x.id === id);
    if (i < 0) fail("NO_MATCH", "That match doesn't exist.");
    if (matches.value[i].events.length) fail("LOCKED", "This match has been scored. Reset it before deleting.");
    matches.value.splice(i, 1);
    if (liveMatchId.value === id) liveMatchId.value = null;
  });
  handle("match:reset", ({ id }) => {
    findMatch(id).events = [];
  });
  handle("match:setLive", ({ id }) => {
    if (id) findMatch(id);
    liveMatchId.value = id || null;
  });

  // Fills semi-final and final slots ("A#1" = winner of group A, "W:M13" = winner of match M13).
  handle("tournament:resolve", () => {
    const ms = plain(matches.value);
    const groups = T.standings(ms, plain(teams.value), { points: (tournament.value || {}).points });
    const filled = [];
    // A group slot is only final once every match in that group has a result.
    const groupDone = (g) => ms.filter((m) => m.stage === "group" && m.group === g).every((m) => T.statusOf(m) === "completed");
    const ready = (slot) => {
      const gm = /^([A-Za-z0-9]+)#\d+$/.exec(slot || "");
      return gm ? groupDone(gm[1]) : true;
    };
    for (const m of matches.value) {
      if (!m.slots || m.events.length) continue;
      const resolved = m.slots.map((s) => (ready(s) ? T.resolveSlot(s, groups, ms) : null));
      if (resolved[0] && resolved[1] && resolved[0] !== resolved[1]) {
        m.teams = resolved;
        filled.push(m.title);
      }
    }
    return { filled };
  });

  handle("tournament:save", (data) => {
    const t = tournament.value;
    for (const k of ["name", "fullName", "host", "date", "venue"]) if (typeof data[k] === "string") t[k] = text(data[k], 80);
    if (data.points) t.points = { win: clamp(data.points.win, 0, 10, 2), tie: clamp(data.points.tie, 0, 10, 1), noResult: clamp(data.points.noResult, 0, 10, 1) };
    if (data.defaults) t.defaults = cleanRules(data.defaults);
    if (data.squadDeadline !== undefined) {
      const when = Date.parse(data.squadDeadline);
      if (!Number.isFinite(when)) fail("BAD_DATE", "Pick a date and time for the squad deadline.");
      t.squadDeadline = new Date(when).toISOString();
      if (managers) managers.syncStatus();
    }
  });
};

module.exports.cleanRules = cleanRules;
