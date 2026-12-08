"use strict";
/*
 * Read models: turns the stored data (teams, and matches as lists of scoring entries) into
 * the shapes the screens need. Nothing here changes state.
 *
 *   liveView(matchId)  everything the scorer, the overlay and the On air panel show for one
 *                      match: score, batters, bowler, scorecards, headline, what to ask next
 *   ballLog(match)     every delivery with a one-line description, for the API and commentary
 *   ballEvent(...)     one delivery with the score after it, for the live feed
 *   matchRow(match)    one line of the fixtures list
 *
 * Matches are event-sourced: CricketEngine.compute(match) replays the entries from the start,
 * so every number here is always consistent with the ball-by-ball record.
 */
const E = require("../shared/engine.js");
const T = require("../shared/tournament.js");

module.exports = function createViews(store, log) {
  // ------------------------------------------------------------------ lookups
  let ix = { byTeam: new Map(), byPlayer: new Map() };
  /** Rebuilds the team and player lookups. Call after teams change. */
  function refresh() {
    const byTeam = new Map();
    const byPlayer = new Map();
    for (const t of store.teams.value || []) {
      byTeam.set(t.id, t);
      for (const p of t.players || []) byPlayer.set(p.id, { p, t });
    }
    ix = { byTeam, byPlayer };
  }
  refresh();

  const shortName = (name) => {
    const parts = String(name || "").trim().split(/\s+/);
    if (name.length <= 14 || parts.length < 2) return name;
    return `${parts[0][0]}. ${parts[parts.length - 1]}`;
  };
  const sr = (r, b) => (b ? (r * 100) / b : 0);

  function team(id) {
    const t = ix.byTeam.get(id);
    if (!t) return { id, name: id || "TBD", short: (id || "TBD").slice(0, 4).toUpperCase(), color: "#0B4EA2", color2: "#4DB848", text: "#FFFFFF", logo: "" };
    return { id: t.id, name: t.name, short: t.short, color: t.color, color2: t.color2, text: t.text || "#FFFFFF", logo: t.logo || "", group: t.group || "" };
  }
  function player(id) {
    if (!id) return null;
    const e = ix.byPlayer.get(id);
    if (!e) return { id, name: "Unknown player", short: "Unknown", photo: "", team: null };
    return { id, name: e.p.name, short: e.p.short || shortName(e.p.name), photo: e.p.photo || "", role: e.p.role || "", number: e.p.number || "", team: e.t.id, captain: !!e.p.captain, keeper: !!e.p.keeper };
  }
  const nameOf = (id) => (ix.byPlayer.get(id) ? ix.byPlayer.get(id).p.short || shortName(ix.byPlayer.get(id).p.name) : "?");
  const teamName = (id) => team(id).name;

  /** "Winner Group A", "Winner Semi-final 1"…, for knockout matches whose teams aren't known yet. */
  function slotName(slot) {
    if (!slot) return "TBD";
    let m = /^([A-Za-z0-9]+)#(\d+)$/.exec(slot);
    if (m) return `${m[2] === "1" ? "Winner" : m[2] === "2" ? "Runner-up" : `#${m[2]}`} Group ${m[1]}`;
    m = /^W:(.+)$/.exec(slot);
    if (m) {
      const mt = (store.matches.value || []).find((x) => x.id === m[1]);
      return `Winner ${mt ? mt.title : m[1]}`;
    }
    return slot;
  }

  /** The playing XI if one was picked, otherwise the whole active squad. */
  function squadOf(m, teamId) {
    const xi = m.xi && m.xi[teamId];
    if (xi && xi.length) return xi.slice();
    const t = ix.byTeam.get(teamId);
    return t ? (t.players || []).filter((p) => !p.inactive).map((p) => p.id) : [];
  }

  function tossText(m) {
    if (!m.toss || !m.toss.winner) return "";
    return `${teamName(m.toss.winner)} won the toss and chose to ${m.toss.decision === "bowl" ? "bowl" : "bat"}`;
  }

  // ------------------------------------------------------------------ scorecards
  function scorecard(st, inn, m) {
    const bpo = st.rules.ballsPerOver;
    const s = E.summary(st, inn.no - 1);
    return {
      no: inn.no, batting: inn.batting, bowling: inn.bowling, superOver: inn.superOver,
      runs: inn.runs, wickets: inn.wickets, overs: s.overs, balls: inn.balls, maxOvers: inn.maxOvers,
      target: inn.target, closed: inn.closed, closeReason: inn.closeReason, extras: inn.extras, extrasTotal: s.extrasTotal, crr: s.crr,
      bat: inn.battingOrder.map((id) => {
        const r = inn.batters[id];
        return { ...player(id), runs: r.runs, balls: r.balls, fours: r.fours, sixes: r.sixes, sr: sr(r.runs, r.balls),
          out: !!r.out, retired: r.retired, how: r.retired && !r.out ? "retired hurt" : E.howOut(r.out, nameOf),
          atCrease: id === inn.striker || id === inn.nonStriker, onStrike: id === inn.striker };
      }),
      dnb: squadOf(m, inn.batting).filter((id) => !inn.batters[id]).map((id) => player(id)),
      bowl: inn.bowlingOrder.map((id) => {
        const r = inn.bowlers[id];
        return { ...player(id), overs: E.oversText(r.balls, bpo), balls: r.balls, maidens: r.maidens, runs: r.runs, wickets: r.wickets,
          econ: E.rate(r.runs, r.balls, bpo), wides: r.wides, noballs: r.noballs, dots: r.dots, current: id === inn.bowler };
      }),
      fow: inn.fow.map((f) => ({ n: f.n, runs: f.runs, overs: E.oversText(f.balls, bpo), name: nameOf(f.batter), id: f.batter })),
      overs_: inn.overs.map((o) => ({ no: o.no, runs: o.runs, wickets: o.wickets })),
    };
  }

  /** scheduled | live | break | tied | completed, from a computed match state. */
  function statusOf(st) {
    const inn = st.innings[st.innings.length - 1];
    if (st.result && (st.result.type !== "tie" || st.result.final)) return "completed";
    if (st.result) return "tied";
    if (inn && inn.closed) return "break";
    if (inn) return "live";
    return "scheduled";
  }

  // ------------------------------------------------------------------ the live view
  /** Everything the consoles and graphics show for one match. */
  function liveView(matchId) {
    const m = (store.matches.value || []).find((x) => x.id === matchId);
    const tour = store.tournament.value || {};
    const base = { rev: Date.now(), tournament: { name: tour.name, fullName: tour.fullName, venue: tour.venue, date: tour.date, host: tour.host } };
    if (!m) return { ...base, match: null };
    const match = { id: m.id, no: m.no, title: m.title, stage: m.stage, group: m.group, venue: m.venue || tour.venue || "", overs: (m.rules || {}).oversPerInnings };
    if (!m.teams || !m.teams[0] || !m.teams[1]) {
      return { ...base, match, teams: (m.slots || [null, null]).map((s) => ({ ...team(null), name: s ? slotName(s) : "TBD", short: "TBD" })), status: "scheduled", headline: "Teams to be decided" };
    }
    const tv = m.teams.map(team);
    let st;
    try {
      st = E.compute(m);
    } catch (err) {
      log.error("Match %s doesn't replay: %s", m.id, err.message);
      return { ...base, match, teams: tv, status: "error", error: err.message, headline: "" };
    }
    const inn = st.innings[st.innings.length - 1];
    const cur = inn ? E.summary(st) : null;
    const resultText = E.resultText(st.result, teamName);
    const bpo = st.rules.ballsPerOver;
    const status = statusOf(st);

    let headline = "";
    let chase = null;
    if (resultText) headline = resultText;
    else if (!inn) headline = tossText(m) || `${tv[0].name} v ${tv[1].name}`;
    else if (inn.closed && st.needs && st.needs.what === "openers") {
      const next = st.needs.batting;
      const tgt = inn.no % 2 === 1 ? inn.runs + 1 : null;
      headline = tgt ? `${teamName(next)} need ${tgt} to win` : `Innings break`;
    } else if (cur && cur.target != null) {
      chase = { need: cur.need, balls: cur.ballsLeft, rrr: cur.rrr };
      headline = `${teamName(inn.batting)} need ${cur.need} run${cur.need === 1 ? "" : "s"} from ${cur.ballsLeft} ball${cur.ballsLeft === 1 ? "" : "s"}`;
    } else if (inn && inn.balls === 0 && st.innings.length === 1) headline = tossText(m);
    else if (cur) headline = `Run rate ${E.fixed(cur.crr)}${cur.projected != null ? ` · projected ${cur.projected}` : ""}`;

    const batterView = (pid) => {
      if (!pid || !inn) return null;
      const r = inn.batters[pid];
      return { ...player(pid), runs: r.runs, balls: r.balls, fours: r.fours, sixes: r.sixes, sr: sr(r.runs, r.balls), onStrike: pid === inn.striker };
    };
    const bowlerId = inn ? inn.bowler || inn.lastOverBowler : null;
    let bowlerView = null;
    if (bowlerId && inn.bowlers[bowlerId]) {
      const r = inn.bowlers[bowlerId];
      bowlerView = { ...player(bowlerId), overs: E.oversText(r.balls, bpo), maidens: r.maidens, runs: r.runs, wickets: r.wickets, econ: E.rate(r.runs, r.balls, bpo), current: bowlerId === inn.bowler };
    }

    // The latest entry, for the 4 / 6 / WICKET / milestone flashes.
    let last = null;
    if (st.last) {
      const ev = m.events[st.last.seq - 1];
      last = { ...st.last, eid: ev ? ev.id : null, isLatest: st.last.seq === m.events.length };
      if (st.last.bat) last.batter = { ...player(st.last.bat.id), ...st.last.bat };
      if (st.last.bowl) last.bowler = { ...player(st.last.bowl.id), ...st.last.bowl };
      if (st.last.out) {
        const sc = scorecard(st, st.innings[st.last.innings - 1], m);
        const row = sc.bat.find((b) => b.id === st.last.out.id);
        last.outBatter = row ? { id: row.id, name: row.name, short: row.short, photo: row.photo, runs: row.runs, balls: row.balls, fours: row.fours, sixes: row.sixes, how: row.how } : null;
      }
    }

    return {
      ...base, match, teams: tv, status, headline, chase, resultText, result: st.result,
      toss: m.toss || null, tossText: tossText(m), battingFirst: st.battingFirst,
      rules: { overs: st.rules.oversPerInnings, ballsPerOver: bpo, players: st.rules.playersPerSide },
      innings: st.innings.map((i) => scorecard(st, i, m)),
      cur: cur ? { ...cur, battingTeam: team(inn.batting), bowlingTeam: team(inn.bowling) } : null,
      striker: inn ? batterView(inn.striker) : null,
      nonStriker: inn ? batterView(inn.nonStriker) : null,
      bowler: bowlerView,
      partnership: inn ? { ...inn.partnership } : null,
      needs: st.needs, // what the scorer must enter next (openers, batter, bowler, ball)
      freeHit: !!(inn && !inn.closed && inn.freeHit),
      last,
      seq: m.events.length, // number of scoring entries; the scorer sends it back to avoid double entries
      squads: { [m.teams[0]]: squadOf(m, m.teams[0]), [m.teams[1]]: squadOf(m, m.teams[1]) },
      options: inn && !inn.closed
        ? { batters: E.availableBatters(st, squadOf(m, inn.batting)), bowlers: E.bowlerOptions(st, squadOf(m, inn.bowling)) }
        : null,
    };
  }

  // ------------------------------------------------------------------ ball by ball
  /** "no run", "2 runs", "FOUR", "1 wide", "no-ball + 4", "OUT! caught"… */
  function outcome(b) {
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    let s;
    if (b.extra === "wd") s = b.runs > 1 ? `${plural(b.runs, "wide", "wides")}` : "wide";
    else if (b.extra === "nb") s = b.batRuns ? `no-ball, ${b.boundary && b.batRuns >= 4 ? (b.batRuns === 6 ? "SIX" : "FOUR") : plural(b.batRuns, "run", "runs")} off the bat` : `no-ball${b.runs > 1 ? `, ${b.runs - 1} more` : ""}`;
    else if (b.extra === "b") s = plural(b.runs, "bye", "byes");
    else if (b.extra === "lb") s = plural(b.runs, "leg-bye", "leg-byes");
    else if (b.boundary && b.batRuns === 6) s = "SIX";
    else if (b.boundary && b.batRuns === 4) s = "FOUR";
    else s = b.runs === 0 ? "no run" : plural(b.runs, "run", "runs");
    return s;
  }

  /** Every delivery of a match, oldest first, each with a one-line description and the score after it. */
  function ballLog(m) {
    const st = T.safeCompute(m);
    if (!st) return [];
    const bpo = st.rules.ballsPerOver;
    const out = [];
    for (const inn of st.innings) {
      for (const ov of inn.overs) {
        for (const b of ov.balls) {
          const kind = E.ballKind(b);
          let wicket = null;
          if (b.outId) {
            const rec = inn.batters[b.outId];
            wicket = { kind: b.wicket, batter: { id: b.outId, name: player(b.outId).name }, how: E.howOut(rec && rec.out, nameOf) };
          }
          const over = b.over; // "3.2" = the 2nd ball of the 4th over
          const desc = `${over} ${nameOf(b.bowler)} to ${nameOf(b.striker)}, ${wicket ? `OUT! ${wicket.batter.name} ${wicket.how}` : outcome(b)}`;
          out.push({
            seq: b.seq, innings: inn.no, over, legal: b.legal, label: b.label, kind,
            runs: b.runs, batRuns: b.batRuns, extra: b.extra || null, freeHit: !!b.freeHit,
            batter: { id: b.striker, name: player(b.striker).name },
            bowler: { id: b.bowler, name: player(b.bowler).name },
            wicket, text: desc,
            score: b.score ? { runs: b.score.runs, wickets: b.score.wickets, overs: E.oversText(b.score.balls, bpo) } : null,
          });
        }
      }
    }
    return out;
  }

  /**
   * One delivery as it went on air, with the state of the match just after it: the batter's and
   * bowler's figures, the chase, milestones. Used by the live feed (feed.js).
   */
  function ballEvent(m, seq) {
    const prefix = { ...m, events: m.events.slice(0, seq) };
    const st = T.safeCompute(prefix);
    if (!st || !st.last || st.last.seq !== seq || !st.last.bat) return null;
    const row = ballLog(prefix).find((b) => b.seq === seq);
    if (!row) return null;
    const inn = st.innings[st.last.innings - 1];
    const s = E.summary(st, inn.no - 1);
    const bpo = st.rules.ballsPerOver;
    const bat = inn.batters[st.last.bat.id];
    const bw = inn.bowlers[st.last.bowl.id];
    const milestones = [25, 50, 75, 100].filter((x) => st.last.bat.before < x && st.last.bat.after >= x);
    return {
      matchId: m.id, ...row,
      battingTeam: team(inn.batting).name, bowlingTeam: team(inn.bowling).name,
      batter: { ...row.batter, runs: bat.runs, balls: bat.balls, fours: bat.fours, sixes: bat.sixes, out: !!bat.out },
      bowler: { ...row.bowler, wickets: bw.wickets, runs: bw.runs, overs: E.oversText(bw.balls, bpo) },
      milestone: row.wicket ? null : milestones.pop() || null,
      overComplete: !!st.last.overEnd,
      chase: s.target != null ? { target: s.target, need: s.need, balls: s.ballsLeft, rrr: s.rrr } : null,
      runRate: s.crr,
      partnership: { ...inn.partnership },
      result: st.result ? E.resultText(st.result, teamName) : null,
    };
  }

  // ------------------------------------------------------------------ fixtures
  /** One fixture with its status, score and result. Teams not known yet show their slot ("Winner Group A"). */
  function matchRow(m) {
    const st = T.safeCompute(m);
    const teams = [0, 1].map((i) => (m.teams && m.teams[i] ? team(m.teams[i]) : { id: null, name: slotName(m.slots && m.slots[i]), short: "TBD", color: "#5C6B80", color2: "#5C6B80", text: "#FFFFFF", logo: "" }));
    return {
      id: m.id, no: m.no, title: m.title, stage: m.stage, group: m.group || "", time: m.time || "", venue: m.venue || "",
      teams, status: st ? statusOf(st) : "scheduled", live: m.id === store.liveMatchId.value,
      result: st ? E.resultText(st.result, teamName) : "",
      winner: st && st.result && st.result.winner ? st.result.winner : null,
      scores: st ? st.innings.map((i) => ({ team: i.batting, runs: i.runs, wickets: i.wickets, overs: E.oversText(i.balls, st.rules.ballsPerOver), superOver: !!i.superOver })) : [],
      overs: (m.rules || {}).oversPerInnings,
    };
  }

  return { refresh, team, player, nameOf, slotName, squadOf, statusOf, liveView, ballLog, ballEvent, matchRow };
};
