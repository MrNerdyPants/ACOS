/*
 * Tournament tables built from match results: the points table with net run rate,
 * semi-final slots, and player statistics across every match played so far.
 * Works in Node (require) and in the browser (window.CricketTournament).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.CricketTournament = factory(root.CricketEngine);
})(typeof globalThis !== "undefined" ? globalThis : this, function (E) {
  "use strict";

  const POINTS = { win: 2, tie: 1, noResult: 1 };

  const safeCompute = (m) => {
    if (!m || !m.teams || !m.teams[0] || !m.teams[1]) return null;
    try {
      return E.compute(m);
    } catch (err) {
      return null;
    }
  };

  /**
   * Points table per group. A tie that a super over settles counts as a win.
   * NRR: an all-out side is charged its full quota of overs, as in the ICC playing conditions.
   */
  function standings(matches, teams, opts = {}) {
    const pts = Object.assign({}, POINTS, opts.points || {});
    const rows = {};
    for (const t of teams) {
      rows[t.id] = { team: t.id, group: t.group || "", p: 0, w: 0, l: 0, t: 0, nr: 0, pts: 0, rf: 0, bf: 0, ra: 0, bb: 0, nrr: 0, form: [] };
    }
    for (const m of matches) {
      if (m.stage && m.stage !== "group") continue;
      const st = safeCompute(m);
      if (!st || !st.result || (st.result.type === "tie" && !st.result.final)) continue; // a tie waiting for a super over isn't final
      const [a, b] = m.teams;
      if (!rows[a] || !rows[b]) continue;
      const res = st.result;
      for (const id of [a, b]) rows[id].p += 1;
      if (res.type === "no-result") {
        for (const id of [a, b]) { rows[id].nr += 1; rows[id].pts += pts.noResult; rows[id].form.push("N"); }
        continue;
      }
      if (res.winner) {
        const loser = res.winner === a ? b : a;
        rows[res.winner].w += 1; rows[res.winner].pts += pts.win; rows[res.winner].form.push("W");
        rows[loser].l += 1; rows[loser].form.push("L");
      } else {
        for (const id of [a, b]) { rows[id].t += 1; rows[id].pts += pts.tie; rows[id].form.push("T"); }
      }
      for (const inn of st.innings) {
        if (inn.superOver) continue;
        const balls = inn.closeReason === "allout" ? inn.maxBalls : inn.balls;
        rows[inn.batting].rf += inn.runs; rows[inn.batting].bf += balls;
        rows[inn.bowling].ra += inn.runs; rows[inn.bowling].bb += balls;
      }
    }
    const groups = {};
    for (const r of Object.values(rows)) {
      const forRate = r.bf ? (r.rf * 6) / r.bf : 0;
      const againstRate = r.bb ? (r.ra * 6) / r.bb : 0;
      r.nrr = r.bf || r.bb ? forRate - againstRate : 0;
      (groups[r.group] = groups[r.group] || []).push(r);
    }
    const name = (id) => (teams.find((t) => t.id === id) || {}).name || id;
    for (const g of Object.keys(groups)) {
      groups[g].sort((x, y) => y.pts - x.pts || y.nrr - x.nrr || y.w - x.w || name(x.team).localeCompare(name(y.team)));
      groups[g].forEach((r, i) => (r.pos = i + 1));
    }
    return groups;
  }

  /** Resolves "A#1"-style slots (group A, 1st place) and "W:<matchId>" (winner of a match). */
  function resolveSlot(slot, table, matches) {
    if (!slot) return null;
    let m = /^([A-Za-z0-9]+)#(\d+)$/.exec(slot);
    if (m) {
      const g = table[m[1]];
      const row = g && g[Number(m[2]) - 1];
      return row && row.p > 0 ? row.team : null;
    }
    m = /^W:(.+)$/.exec(slot);
    if (m) {
      const match = matches.find((x) => x.id === m[1]);
      const st = match && safeCompute(match);
      return st && st.result && st.result.winner ? st.result.winner : null;
    }
    return null;
  }

  /** Batting and bowling figures per player, across every match (including the live one). */
  function playerStats(matches) {
    const bat = {};
    const bowl = {};
    for (const m of matches) {
      const st = safeCompute(m);
      if (!st) continue;
      const seenBat = new Set();
      const seenBowl = new Set();
      for (const inn of st.innings) {
        if (inn.superOver) continue;
        for (const id of inn.battingOrder) {
          const r = inn.batters[id];
          const s = (bat[id] = bat[id] || { inns: 0, runs: 0, balls: 0, fours: 0, sixes: 0, notOuts: 0, hs: 0, hsNotOut: false, matches: 0 });
          if (!seenBat.has(id)) { s.matches += 1; seenBat.add(id); }
          s.inns += 1; s.runs += r.runs; s.balls += r.balls; s.fours += r.fours; s.sixes += r.sixes;
          if (!r.out) s.notOuts += 1;
          if (r.runs > s.hs || (r.runs === s.hs && !r.out)) { s.hs = r.runs; s.hsNotOut = !r.out; }
        }
        for (const id of inn.bowlingOrder) {
          const r = inn.bowlers[id];
          const s = (bowl[id] = bowl[id] || { balls: 0, runs: 0, wickets: 0, maidens: 0, matches: 0, best: null });
          if (!seenBowl.has(id)) { s.matches += 1; seenBowl.add(id); }
          s.balls += r.balls; s.runs += r.runs; s.wickets += r.wickets; s.maidens += r.maidens;
          if (!s.best || r.wickets > s.best.w || (r.wickets === s.best.w && r.runs < s.best.r)) s.best = { w: r.wickets, r: r.runs };
        }
      }
    }
    return { bat, bowl };
  }

  /** Top run-scorers and wicket-takers, for leaderboard cards. */
  function leaders(stats, n = 5) {
    const runs = Object.entries(stats.bat).map(([id, s]) => ({ id, ...s })).sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, n);
    const wkts = Object.entries(stats.bowl).map(([id, s]) => ({ id, ...s })).filter((s) => s.wickets > 0)
      .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, n);
    const sixes = Object.entries(stats.bat).map(([id, s]) => ({ id, ...s })).filter((s) => s.sixes > 0).sort((a, b) => b.sixes - a.sixes).slice(0, n);
    return { runs, wkts, sixes };
  }

  const statusOf = (m) => {
    if (!m.teams || !m.teams[0] || !m.teams[1]) return "scheduled";
    if (!m.events || !m.events.length) return "scheduled";
    const st = safeCompute(m);
    if (!st) return "error";
    if (st.result && (st.result.type !== "tie" || st.result.final)) return "completed";
    return "live";
  };

  return { POINTS, standings, resolveSlot, playerStats, leaders, statusOf, safeCompute };
});
