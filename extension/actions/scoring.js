"use strict";
/*
 * Scoring. A match is stored as its list of entries (openers, ball, bowler, wicket…); the
 * scorecard is always recalculated from that list by the engine. So every change here is a
 * list operation (append, pop, replace, insert, remove), and it's only kept if the whole
 * match still replays under the Laws. Otherwise the engine's message goes back to the scorer.
 */
const E = require("../../shared/engine.js");
const { plain, clamp, newId, fail } = require("../util.js");

const KINDS = Object.keys(E.DISMISSALS);

/** Copies only the fields an entry of this type may have, with their values checked. */
function cleanEvent(ev) {
  if (!ev || typeof ev !== "object") fail("BAD_EVENT", "Nothing to record.");
  const id = (v) => (typeof v === "string" && v.length < 40 ? v : null);
  const out = { t: ev.t, id: newId("e"), at: Date.now() };
  switch (ev.t) {
    case "ball":
      out.runs = clamp(ev.runs, 0, 9, 0) | 0;
      if (ev.extra) out.extra = ["wd", "nb", "b", "lb"].includes(ev.extra) ? ev.extra : fail("BAD_EXTRA", "Unknown extra.");
      if (ev.boundary) out.boundary = true;
      if (ev.extra === "nb" && ev.nbRuns && ev.nbRuns !== "bat") out.nbRuns = ev.nbRuns === "lb" ? "lb" : "b";
      if (ev.wicket) {
        if (!KINDS.includes(ev.wicket.kind)) fail("BAD_WICKET", "Unknown way of getting out.");
        out.wicket = { kind: ev.wicket.kind, who: ev.wicket.who === "nonStriker" ? "nonStriker" : "striker" };
        if (id(ev.wicket.fielder)) out.wicket.fielder = ev.wicket.fielder;
      }
      break;
    case "openers":
      Object.assign(out, { striker: id(ev.striker), nonStriker: id(ev.nonStriker) });
      if (id(ev.bowler)) out.bowler = ev.bowler;
      break;
    case "bowler": out.bowler = id(ev.bowler); break;
    case "batter": out.batter = id(ev.batter); if (ev.end === "striker" || ev.end === "nonStriker") out.end = ev.end; break;
    case "swap": case "superOver": break;
    case "retire": out.who = ev.who === "nonStriker" ? "nonStriker" : "striker"; out.out = !!ev.out; break;
    case "penalty": out.runs = clamp(ev.runs, 1, 10, 5) | 0; break;
    case "revise":
      if (ev.overs != null && ev.overs !== "") out.overs = clamp(ev.overs, 0.1, 50, null);
      if (ev.target != null && ev.target !== "") out.target = clamp(ev.target, 1, 999, null) | 0;
      break;
    case "endInnings": out.reason = ev.reason === "declared" ? "declared" : "manual"; break;
    case "conclude":
      out.winner = id(ev.winner);
      out.text = typeof ev.text === "string" && ev.text.trim() ? ev.text.trim().slice(0, 120) : null;
      if (ev.tie) out.tie = true;
      break;
    default: fail("BAD_EVENT", "Unknown entry type.");
  }
  return out;
}

module.exports = function scoringActions({ store, publisher, handle }) {
  const findMatch = (id) => (store.matches.value || []).find((x) => x.id === id) || fail("NO_MATCH", "That match doesn't exist.");

  /**
   * Applies a change to a match's entry list, but only if the whole match still replays.
   * `expectSeq` is the number of entries the scorer's screen had: if another device scored in
   * the meantime, the change is refused instead of recording the same ball twice.
   */
  function mutateEvents(data, change) {
    const m = findMatch(data.matchId || store.liveMatchId.value);
    if (!m.teams[0] || !m.teams[1]) fail("NO_TEAMS", "Pick both teams for this match first.");
    if (data.expectSeq != null && data.expectSeq !== m.events.length) {
      fail("STALE", "The score changed on another device a moment ago. Check the ball log, then enter it again if it's still needed.");
    }
    const events = plain(m.events);
    change(events);
    const st = E.compute({ ...plain(m), events }); // throws EngineError with a plain message if it breaks the Laws
    m.events = events;
    return { seq: events.length, needs: st.needs, last: st.last };
  }

  const at = (evs, i, { end = false } = {}) => {
    const n = i | 0;
    if (n < 0 || n > evs.length || (!end && n === evs.length)) fail("BAD_INDEX", end ? "Can't insert there." : "That entry doesn't exist.");
    return n;
  };

  handle("score", (data) => mutateEvents(data, (evs) => evs.push(cleanEvent(data.event))));
  handle("score:undo", (data) => mutateEvents(data, (evs) => {
    if (!evs.length) fail("NOTHING_TO_UNDO", "There's nothing to undo.");
    evs.pop();
  }));
  handle("score:edit", (data) => mutateEvents(data, (evs) => { evs[at(evs, data.index)] = cleanEvent(data.event); }));
  handle("score:insert", (data) => mutateEvents(data, (evs) => evs.splice(at(evs, data.index, { end: true }), 0, cleanEvent(data.event))));
  handle("score:delete", (data) => mutateEvents(data, (evs) => evs.splice(at(evs, data.index), 1)));

  handle("air:flush", () => publisher.flushAir());

  // The scorer's air controls: delay (ms) and Hold air (freezes what viewers see).
  handle("settings:set", (data) => {
    const s = { ...plain(store.settings.value) };
    if (data.airDelayMs != null) s.airDelayMs = clamp(data.airDelayMs, 0, 10000, 1500) | 0;
    if (data.hold != null) s.hold = !!data.hold;
    store.settings.value = s;
    return s;
  });
};

module.exports.cleanEvent = cleanEvent;
