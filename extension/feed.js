"use strict";
/*
 * The live feed: a stream of small events that other programs can follow, for example an AI
 * commentary service, a website, or the standalone screens. The HTTP API sends it out as
 * Server-Sent Events (GET /asl-cricket/api/v1/stream).
 *
 * Events follow `air`, not `live`, so they match what viewers see and never include a slip
 * the scorer undid within the air delay.
 *
 *   match       a different match is now live
 *   ball        a delivery went on air (one event per ball, even if two arrive together)
 *   status      the match moved on: started, innings break, tied, completed
 *   correction  the scorer changed earlier entries (undo, edit, insert, delete); re-read the match
 *   live        the full live snapshot changed (sent with every update; good for scoreboards)
 *   standings   the points table changed
 *   ticker      the ticker queue changed
 *
 * Each event has a numeric id that keeps growing (it starts from the clock, so it also grows
 * across restarts). A client that reconnects with Last-Event-ID gets what it missed, as long as
 * it's among the last 200 events.
 */
const KEEP = 200;

/**
 * Compares two air views and lists the events between them. Pure: no state, easy to test.
 * `ballsBetween(fromSeq, toSeq)` returns the ball events for entries fromSeq+1 … toSeq.
 */
function diff(prev, next, ballsBetween) {
  const out = [];
  if (!next) return out;
  const pid = prev && prev.match ? prev.match.id : null;
  const nid = next.match ? next.match.id : null;
  if (pid !== nid) {
    out.push({ type: "match", data: { matchId: nid } });
    return out;
  }
  if (!nid) return out;

  const pseq = prev.seq || 0;
  const nseq = next.seq || 0;
  const scoreKey = (v) => JSON.stringify((v.innings || []).map((i) => [i.runs, i.wickets, i.balls]));
  const pLast = prev.last && prev.last.eid;
  const nLast = next.last && next.last.eid;

  if (nseq > pseq && pLast !== nLast && next.last && next.last.isLatest) {
    // New entries at the end: one ball event per delivery.
    for (const b of ballsBetween(pseq, nseq)) out.push({ type: "ball", data: b });
  } else if (nseq !== pseq || pLast !== nLast || scoreKey(prev) !== scoreKey(next)) {
    out.push({ type: "correction", data: { matchId: nid, seq: nseq } });
  }
  if (prev.status !== next.status || (prev.innings || []).length !== (next.innings || []).length) {
    out.push({ type: "status", data: { matchId: nid, status: next.status, innings: (next.innings || []).length, headline: next.headline || "", result: next.resultText || null } });
  }
  return out;
}

function createFeed({ store, views, publicLive }) {
  let nextId = Date.now();
  const recent = []; // the last KEEP events, for clients that reconnect
  const listeners = new Set();

  function emit(type, data) {
    const ev = { id: ++nextId, type, at: new Date().toISOString(), data };
    recent.push(ev);
    if (recent.length > KEEP) recent.shift();
    for (const fn of listeners) {
      try {
        fn(ev);
      } catch (_) {
        /* one broken listener must not stop the others */
      }
    }
    return ev;
  }

  /** Calls fn(event) for every new event. Returns a function that stops it. */
  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /** Events after `lastId` that are still remembered (for reconnects). */
  const since = (lastId) => recent.filter((e) => e.id > lastId);

  const ballsBetween = (matchId) => (from, to) => {
    const m = (store.matches.value || []).find((x) => x.id === matchId);
    if (!m) return [];
    const list = [];
    for (let seq = from + 1; seq <= to; seq++) {
      const b = views.ballEvent(m, seq);
      if (b) list.push(b);
    }
    return list;
  };

  let prevAir = store.air.value;
  store.air.on("change", (next) => {
    const prev = prevAir;
    prevAir = next;
    if (!next || prev === next) return;
    const nid = next.match ? next.match.id : null;
    for (const ev of diff(prev, next, ballsBetween(nid))) emit(ev.type, ev.data);
    emit("live", publicLive(next));
  });

  let prevTable = JSON.stringify(store.standings.value);
  store.standings.on("change", (v) => {
    const s = JSON.stringify(v);
    if (s !== prevTable) {
      prevTable = s;
      emit("standings", { groups: Object.keys(v || {}).sort() });
    }
  });

  return { emit, subscribe, since };
}

module.exports = { createFeed, diff };
