/*
 * ASL Cricket scoring engine.
 *
 * Event-sourced and deterministic: a match is its settings plus an ordered list of events
 * (openers, bowler, ball, batter, swap, retire, penalty, revise, endInnings, superOver,
 * conclude). compute(match) replays every event from scratch, so undo, editing a ball from
 * three overs ago and inserting a missed ball are all the same operation: change the list
 * and replay. Any event the laws of the game don't allow throws an EngineError and the
 * caller keeps the old list, so the score can never reach an impossible state.
 *
 * Works in Node (require) and in the browser (window.CricketEngine). No dependencies.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CricketEngine = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_RULES = Object.freeze({
    oversPerInnings: 4,
    ballsPerOver: 6,
    playersPerSide: 11,
    wideRuns: 1,
    noBallRuns: 1,
    freeHit: true,
    newBatterOnStrikeAfterCatch: true, // MCC Law 18.11 (2022): new batter faces after a catch
    maxOversPerBowler: 0, // 0 = no limit
    consecutiveOvers: false, // a bowler may not bowl two overs in a row
    lastManStands: false, // the last batter may bat on alone
    superOverOvers: 1,
    superOverWickets: 2,
  });

  // How each dismissal is credited and when it is possible.
  const DISMISSALS = Object.freeze({
    bowled: { credit: true, onWide: false, onNoBall: false, onFreeHit: false, fielder: false },
    caught: { credit: true, onWide: false, onNoBall: false, onFreeHit: false, fielder: true },
    lbw: { credit: true, onWide: false, onNoBall: false, onFreeHit: false, fielder: false },
    stumped: { credit: true, onWide: true, onNoBall: false, onFreeHit: false, fielder: true },
    "hit wicket": { credit: true, onWide: true, onNoBall: false, onFreeHit: false, fielder: false },
    "run out": { credit: false, onWide: true, onNoBall: true, onFreeHit: true, fielder: true, either: true },
    "obstructing the field": { credit: false, onWide: true, onNoBall: true, onFreeHit: true, fielder: false, either: true },
  });
  const EXTRAS = ["wd", "nb", "b", "lb"];

  class EngineError extends Error {
    constructor(code, message) {
      super(message);
      this.name = "EngineError";
      this.code = code;
    }
  }
  const fail = (code, message) => {
    throw new EngineError(code, message);
  };

  const rulesOf = (match) => Object.assign({}, DEFAULT_RULES, (match && match.rules) || {});
  const otherTeam = (match, id) => (match.teams[0] === id ? match.teams[1] : match.teams[0]);

  function battingFirstOf(match) {
    if (match.battingFirst) return match.battingFirst;
    const toss = match.toss || {};
    if (toss.winner && toss.decision) return toss.decision === "bowl" ? otherTeam(match, toss.winner) : toss.winner;
    return match.teams[0];
  }

  function makeInnings(no, batting, bowling, maxOvers, bpo, wicketsLimit, superOver) {
    return {
      no, batting, bowling, superOver: !!superOver,
      maxOvers, maxBalls: maxOvers * bpo, wicketsLimit, target: null, revised: false,
      runs: 0, wickets: 0, balls: 0,
      extras: { wd: 0, nb: 0, b: 0, lb: 0, pen: 0 },
      batters: {}, battingOrder: [], bowlers: {}, bowlingOrder: [],
      striker: null, nonStriker: null, bowler: null, lastOverBowler: null,
      overs: [], fow: [], partnership: { runs: 0, balls: 0 },
      freeHit: false, closed: false, closeReason: null,
    };
  }

  function batterRec(inn, id) {
    if (!inn.batters[id]) {
      inn.batters[id] = { id, runs: 0, balls: 0, fours: 0, sixes: 0, dots: 0, out: null, retired: false, order: inn.battingOrder.length + 1 };
      inn.battingOrder.push(id);
    }
    return inn.batters[id];
  }
  function bowlerRec(inn, id) {
    if (!inn.bowlers[id]) {
      inn.bowlers[id] = { id, balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noballs: 0, dots: 0, fours: 0, sixes: 0 };
      inn.bowlingOrder.push(id);
    }
    return inn.bowlers[id];
  }

  const swapEnds = (inn) => {
    const s = inn.striker;
    inn.striker = inn.nonStriker;
    inn.nonStriker = s;
  };
  const isLone = (inn, rules) => rules.lastManStands && inn.wickets === inn.wicketsLimit - 1;
  function settleLone(inn, rules) {
    if (!isLone(inn, rules)) return;
    inn.striker = inn.striker || inn.nonStriker;
    inn.nonStriker = null;
  }

  function inXI(match, team, id) {
    const xi = match.xi && match.xi[team];
    return !xi || !xi.length || xi.includes(id);
  }

  function ballLabel(extra, runs, wicket) {
    if (wicket) return "W";
    if (extra === "wd") return runs ? `Wd+${runs}` : "Wd";
    if (extra === "nb") return runs ? `Nb+${runs}` : "Nb";
    if (extra === "b") return `${runs}B`;
    if (extra === "lb") return `${runs}Lb`;
    return String(runs);
  }

  // ---------------------------------------------------------------------------------------
  // Event handlers
  // ---------------------------------------------------------------------------------------

  function liveInnings(st) {
    const inn = st.innings[st.innings.length - 1];
    if (!inn || inn.closed) fail("NO_LIVE_INNINGS", "No innings is in progress. Pick the openers first.");
    if (st.result) fail("MATCH_OVER", "The match has a result. Undo the last entry to keep scoring.");
    return inn;
  }

  function onOpeners(st, match, ev) {
    if (st.result) fail("MATCH_OVER", "The match has a result.");
    const cur = st.innings[st.innings.length - 1];
    const { striker, nonStriker } = ev;
    if (!striker) fail("NEED_STRIKER", "Pick the striker.");
    if (!st.rules.lastManStands && !nonStriker) fail("NEED_NON_STRIKER", "Pick the non-striker.");
    if (striker === nonStriker) fail("SAME_BATTER", "The striker and non-striker must be different players.");

    let inn = cur;
    if (!cur || cur.closed) {
      const idx = st.innings.length;
      if (idx >= st.plannedInnings) fail("NO_MORE_INNINGS", "Both innings are complete.");
      const pair = Math.floor(idx / 2);
      const superOver = pair > 0;
      let batting;
      if (idx === 0) batting = st.battingFirst;
      else if (idx % 2 === 1) batting = otherTeam(match, st.innings[idx - 1].batting);
      else batting = st.innings[idx - 1].batting; // super over: the side that batted second bats first
      const bowling = otherTeam(match, batting);
      const r = st.rules;
      inn = superOver
        ? makeInnings(idx + 1, batting, bowling, r.superOverOvers, r.ballsPerOver, r.superOverWickets, true)
        : makeInnings(idx + 1, batting, bowling, r.oversPerInnings, r.ballsPerOver, r.lastManStands ? r.playersPerSide : r.playersPerSide - 1, false);
      if (idx % 2 === 1) inn.target = st.innings[idx - 1].runs + 1;
      st.innings.push(inn);
    } else if (cur.balls > 0 || cur.overs.length) {
      fail("INNINGS_STARTED", "The innings has started. Use Swap strike or Next batter instead.");
    } else {
      // Re-picking openers before the first ball: start the record again.
      cur.batters = {};
      cur.battingOrder = [];
    }
    for (const id of [striker, nonStriker].filter(Boolean)) {
      if (!inXI(match, inn.batting, id)) fail("NOT_IN_XI", "That player isn't in the batting side's playing XI.");
      batterRec(inn, id);
    }
    inn.striker = striker;
    inn.nonStriker = nonStriker || null;
    if (ev.bowler) onBowler(st, match, { bowler: ev.bowler });
  }

  function onBowler(st, match, ev) {
    const inn = liveInnings(st);
    const id = ev.bowler;
    if (!id) fail("NEED_BOWLER", "Pick a bowler.");
    if (!inXI(match, inn.bowling, id)) fail("NOT_IN_XI", "That player isn't in the fielding side's playing XI.");
    const bpo = st.rules.ballsPerOver;
    const overStart = inn.balls % bpo === 0 && !(inn.overs[Math.floor(inn.balls / bpo)]);
    if (overStart && !st.rules.consecutiveOvers && inn.lastOverBowler === id && inn.balls > 0) {
      fail("CONSECUTIVE_OVERS", "A bowler can't bowl two overs in a row.");
    }
    const quota = st.rules.maxOversPerBowler;
    if (quota > 0 && overStart) {
      const done = inn.bowlers[id] ? Math.floor(inn.bowlers[id].balls / bpo) : 0;
      if (done >= quota) fail("BOWLER_QUOTA", `That bowler has bowled the maximum of ${quota} over${quota > 1 ? "s" : ""}.`);
    }
    bowlerRec(inn, id);
    inn.bowler = id;
  }

  function onBatter(st, match, ev) {
    const inn = liveInnings(st);
    const id = ev.batter;
    if (!id) fail("NEED_BATTER", "Pick the next batter.");
    if (inn.striker && (inn.nonStriker || isLone(inn, st.rules))) fail("NO_VACANCY", "Both batters are already in.");
    if (id === inn.striker || id === inn.nonStriker) fail("ALREADY_IN", "That batter is already in.");
    if (!inXI(match, inn.batting, id)) fail("NOT_IN_XI", "That player isn't in the batting side's playing XI.");
    const rec = inn.batters[id];
    if (rec && rec.out) fail("ALREADY_OUT", "That batter is already out.");
    batterRec(inn, id).retired = false;
    const end = ev.end || (inn.striker ? "nonStriker" : "striker");
    if (end === "striker" && !inn.striker) inn.striker = id;
    else if (!inn.nonStriker) inn.nonStriker = id;
    else inn.striker = id;
  }

  function onBall(st, match, ev) {
    const rules = st.rules;
    const inn = liveInnings(st);
    const lone = isLone(inn, rules);
    if (!inn.striker || (!inn.nonStriker && !lone)) fail("NEED_BATTER", "Pick the next batter first.");
    if (!inn.bowler) fail("NEED_BOWLER", `Pick the bowler for over ${Math.floor(inn.balls / rules.ballsPerOver) + 1}.`);

    const extra = ev.extra || null;
    if (extra && !EXTRAS.includes(extra)) fail("BAD_EXTRA", "Unknown extra.");
    const runs = Number(ev.runs || 0);
    if (!Number.isInteger(runs) || runs < 0 || runs > 9) fail("BAD_RUNS", "Runs must be a whole number from 0 to 9.");
    if ((extra === "b" || extra === "lb") && runs === 0) fail("BAD_RUNS", "Byes and leg-byes need at least one run.");
    const boundary = !!ev.boundary && (runs === 4 || runs === 6);
    const legal = extra !== "wd" && extra !== "nb";
    const freeHit = inn.freeHit;
    const nbRuns = extra === "nb" ? ev.nbRuns || "bat" : null;
    if (nbRuns && !["bat", "b", "lb"].includes(nbRuns)) fail("BAD_EXTRA", "No-ball runs are off the bat, byes or leg-byes.");

    let w = null;
    if (ev.wicket) {
      const kind = ev.wicket.kind;
      const rule = DISMISSALS[kind];
      if (!rule) fail("BAD_WICKET", "Unknown way of getting out.");
      if (extra === "wd" && !rule.onWide) fail("BAD_WICKET", `A batter can't be out ${kind} off a wide.`);
      if (extra === "nb" && !rule.onNoBall) fail("BAD_WICKET", `A batter can't be out ${kind} off a no-ball.`);
      if (freeHit && !rule.onFreeHit) fail("FREE_HIT", `It's a free hit: the batter can't be out ${kind}.`);
      const who = rule.either && ev.wicket.who === "nonStriker" ? "nonStriker" : "striker";
      const outId = who === "nonStriker" ? inn.nonStriker : inn.striker;
      if (!outId) fail("BAD_WICKET", "There's no batter at that end.");
      if (rule.credit && runs > 0) fail("BAD_WICKET", `No runs can be scored when the batter is out ${kind}.`);
      w = { kind, who, outId, credit: rule.credit, fielder: rule.fielder ? ev.wicket.fielder || null : null };
    }

    const bat = inn.batters[inn.striker];
    const bowlerId = inn.bowler;
    const bw = bowlerRec(inn, bowlerId);
    let total;
    let batRuns = 0;
    let bowlerRuns;
    if (extra === "wd") {
      total = rules.wideRuns + runs;
      inn.extras.wd += total;
      bowlerRuns = total;
      bw.wides += 1;
    } else if (extra === "nb") {
      const pen = rules.noBallRuns;
      inn.extras.nb += pen;
      bw.noballs += 1;
      if (nbRuns === "bat") {
        batRuns = runs;
        bowlerRuns = pen + runs;
      } else {
        inn.extras[nbRuns] += runs;
        bowlerRuns = pen;
      }
      total = pen + runs;
      bat.balls += 1;
    } else if (extra === "b" || extra === "lb") {
      inn.extras[extra] += runs;
      total = runs;
      bowlerRuns = 0;
      bat.balls += 1;
    } else {
      batRuns = runs;
      bowlerRuns = runs;
      total = runs;
      bat.balls += 1;
    }
    bat.runs += batRuns;
    if (boundary && batRuns === 4) { bat.fours += 1; bw.fours += 1; }
    if (boundary && batRuns === 6) { bat.sixes += 1; bw.sixes += 1; }
    if (!extra && runs === 0) bat.dots += 1;
    bw.runs += bowlerRuns;
    if (legal) {
      bw.balls += 1;
      if (bowlerRuns === 0) bw.dots += 1;
    }

    const bpo = rules.ballsPerOver;
    const overIdx = Math.floor(inn.balls / bpo);
    inn.runs += total;
    if (legal) inn.balls += 1;
    inn.partnership.runs += total;
    if (legal) inn.partnership.balls += 1;

    let over = inn.overs[overIdx];
    if (!over) over = inn.overs[overIdx] = { no: overIdx + 1, bowlers: [], balls: [], runs: 0, bowlerRuns: 0, wickets: 0 };
    if (!over.bowlers.includes(bowlerId)) over.bowlers.push(bowlerId);
    const label = ballLabel(extra, runs, w);
    const entry = {
      seq: st.seq, label, runs: total, batRuns, extra, boundary, legal, freeHit,
      wicket: w ? w.kind : null, striker: inn.striker, bowler: bowlerId,
      over: `${overIdx}.${legal ? ((inn.balls - 1) % bpo) + 1 : (inn.balls % bpo) + 1}`,
    };
    over.balls.push(entry);
    over.runs += total;
    over.bowlerRuns += bowlerRuns;

    if (w) {
      const rec = inn.batters[w.outId];
      rec.out = { kind: w.kind, bowler: w.credit ? bowlerId : null, fielder: w.fielder };
      inn.wickets += 1;
      over.wickets += 1;
      if (w.credit) bw.wickets += 1;
      inn.fow.push({ n: inn.wickets, runs: inn.runs, balls: inn.balls, batter: w.outId, partnership: inn.partnership.runs });
      inn.partnership = { runs: 0, balls: 0 };
      entry.outId = w.outId;
    }
    entry.score = { runs: inn.runs, wickets: inn.wickets, balls: inn.balls }; // the score after this ball

    // Strike: odd runs actually run swap ends; boundaries aren't run.
    const ran = boundary ? 0 : runs;
    if (ran % 2 === 1) swapEnds(inn);
    if (w) {
      if (inn.striker === w.outId) inn.striker = null;
      if (inn.nonStriker === w.outId) inn.nonStriker = null;
      if (w.kind === "caught" && rules.newBatterOnStrikeAfterCatch && inn.striker && !inn.nonStriker) swapEnds(inn);
    }

    inn.freeHit = rules.freeHit && (extra === "nb" || (freeHit && extra === "wd"));

    let overEnd = false;
    if (legal && inn.balls % bpo === 0) {
      overEnd = true;
      const legalBalls = over.balls.filter((b) => b.legal).length;
      if (over.bowlers.length === 1 && over.bowlerRuns === 0 && legalBalls === bpo) bw.maidens += 1;
      inn.lastOverBowler = bowlerId;
      inn.bowler = null;
      swapEnds(inn);
    }
    settleLone(inn, rules);

    let kind = "ball";
    if (w) kind = "wicket";
    else if (boundary && batRuns === 6) kind = "six";
    else if (boundary && batRuns === 4) kind = "four";
    // The graphics decide which milestones to celebrate from before/after.
    st.last = {
      seq: st.seq, kind, label, runs: total, batRuns, extra, freeHit, overEnd, innings: inn.no,
      bat: { id: bat.id, before: bat.runs - batRuns, after: bat.runs, balls: bat.balls },
      bowl: { id: bowlerId, wickets: bw.wickets, runs: bw.runs, balls: bw.balls },
      out: w ? { id: w.outId, kind: w.kind } : null, nextFreeHit: inn.freeHit,
    };
    checkClose(st, inn);
  }

  function onSwap(st) {
    const inn = liveInnings(st);
    swapEnds(inn);
    settleLone(inn, st.rules);
  }

  function onRetire(st, match, ev) {
    const inn = liveInnings(st);
    const id = ev.who === "nonStriker" ? inn.nonStriker : inn.striker;
    if (!id) fail("BAD_RETIRE", "There's no batter at that end.");
    const rec = inn.batters[id];
    if (ev.out) {
      rec.out = { kind: "retired out", bowler: null, fielder: null };
      inn.wickets += 1;
      inn.fow.push({ n: inn.wickets, runs: inn.runs, balls: inn.balls, batter: id, partnership: inn.partnership.runs });
      inn.partnership = { runs: 0, balls: 0 };
    } else {
      rec.retired = true;
    }
    if (inn.striker === id) inn.striker = null;
    else inn.nonStriker = null;
    settleLone(inn, st.rules);
    checkClose(st, inn);
  }

  function onPenalty(st, match, ev) {
    const inn = liveInnings(st);
    const runs = Number(ev.runs || 5);
    if (!Number.isInteger(runs) || runs < 1 || runs > 10) fail("BAD_RUNS", "Penalty runs must be 1 to 10.");
    inn.extras.pen += runs;
    inn.runs += runs;
    st.last = { seq: st.seq, kind: "penalty", label: `${runs}P`, runs, innings: inn.no };
    checkClose(st, inn);
  }

  function onRevise(st, match, ev) {
    const inn = liveInnings(st);
    const bpo = st.rules.ballsPerOver;
    if (ev.overs != null) {
      const overs = Number(ev.overs);
      if (!(overs > 0) || overs * bpo < inn.balls) fail("BAD_REVISE", "Revised overs can't be fewer than the overs already bowled.");
      inn.maxOvers = overs;
      inn.maxBalls = Math.round(overs * bpo);
    }
    if (ev.target != null) {
      if (inn.no % 2 === 1) fail("BAD_REVISE", "Only the side batting second has a target.");
      const t = Number(ev.target);
      if (!Number.isInteger(t) || t < 1) fail("BAD_REVISE", "The target must be a whole number.");
      inn.target = t;
      inn.revised = true;
    }
    checkClose(st, inn);
  }

  function onEndInnings(st, match, ev) {
    const inn = liveInnings(st);
    close(inn, ev.reason || "declared");
    decide(st, match);
  }

  function onSuperOver(st) {
    if (!st.result || st.result.type !== "tie" || st.result.final) fail("NOT_TIED", "A super over is only possible after a tie.");
    st.result = null;
    st.plannedInnings += 2;
    st.superOvers += 1;
  }

  function onConclude(st, match, ev) {
    const winner = ev.winner || null;
    if (winner && !match.teams.includes(winner)) fail("BAD_RESULT", "The winner must be one of the two teams.");
    for (const inn of st.innings) if (!inn.closed) close(inn, "concluded");
    if (ev.tie) st.result = { type: "tie", winner: null, final: true, text: ev.text || null };
    else st.result = { type: winner ? "manual" : "no-result", winner, text: ev.text || (winner ? null : "No result") };
  }

  function close(inn, reason) {
    inn.closed = true;
    inn.closeReason = reason;
    inn.bowler = null;
    inn.freeHit = false;
  }

  function checkClose(st, inn) {
    if (inn.closed) return;
    if (inn.wickets >= inn.wicketsLimit) close(inn, "allout");
    else if (inn.target != null && inn.runs >= inn.target) close(inn, "target");
    else if (inn.balls >= inn.maxBalls) close(inn, "overs");
    if (inn.closed) decide(st);
  }

  function decide(st) {
    const n = st.innings.length;
    const b = st.innings[n - 1];
    if (!b || !b.closed || n % 2 !== 0 || n < st.plannedInnings) return;
    const a = st.innings[n - 2];
    const so = b.superOver;
    const target = b.target;
    if (b.runs >= target) {
      const wkts = b.wicketsLimit - b.wickets;
      st.result = { type: "win", winner: b.batting, by: "wickets", margin: wkts, ballsLeft: b.maxBalls - b.balls, superOver: so, revised: b.revised };
    } else if (b.runs === target - 1) {
      st.result = { type: "tie", winner: null, superOver: so };
    } else {
      st.result = { type: "win", winner: a.batting, by: "runs", margin: target - 1 - b.runs, superOver: so, revised: b.revised };
    }
  }

  const HANDLERS = {
    openers: onOpeners, bowler: onBowler, batter: onBatter, ball: onBall, swap: onSwap, retire: onRetire,
    penalty: onPenalty, revise: onRevise, endInnings: onEndInnings, superOver: onSuperOver, conclude: onConclude,
  };

  // ---------------------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------------------

  /** Replays a match's events and returns the full, JSON-safe state. Throws EngineError. */
  function compute(match) {
    if (!match || !Array.isArray(match.teams) || match.teams.length !== 2) fail("BAD_MATCH", "A match needs two teams.");
    if (match.teams[0] === match.teams[1]) fail("BAD_MATCH", "A team can't play itself.");
    const rules = rulesOf(match);
    const st = {
      rules, teams: match.teams.slice(), battingFirst: battingFirstOf(match),
      innings: [], plannedInnings: 2, superOvers: 0, result: null, last: null, seq: 0,
    };
    const events = match.events || [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const h = HANDLERS[ev && ev.t];
      if (!h) fail("BAD_EVENT", `Unknown entry type "${ev && ev.t}".`);
      st.seq = i + 1;
      try {
        h(st, match, ev);
      } catch (err) {
        if (err instanceof EngineError) err.index = i;
        throw err;
      }
    }
    st.needs = needsOf(st, match);
    return st;
  }

  /** Validates one more event on top of a match without changing it. */
  function tryAppend(match, ev) {
    const next = Object.assign({}, match, { events: (match.events || []).concat([ev]) });
    return compute(next);
  }

  function needsOf(st, match) {
    if (st.result) return st.result.type === "tie" && !st.result.final ? { what: "tie" } : null;
    const inn = st.innings[st.innings.length - 1];
    if (!inn) return { what: "openers", innings: 1, batting: st.battingFirst, bowling: otherTeam(match, st.battingFirst) };
    if (inn.closed) {
      if (st.innings.length >= st.plannedInnings) return null;
      const idx = st.innings.length;
      const batting = idx % 2 === 1 ? otherTeam(match, inn.batting) : inn.batting;
      return { what: "openers", innings: idx + 1, batting, bowling: otherTeam(match, batting) };
    }
    if (!inn.striker || (!inn.nonStriker && !isLone(inn, st.rules))) return { what: "batter", end: inn.striker ? "nonStriker" : "striker" };
    if (!inn.bowler) return { what: "bowler", over: Math.floor(inn.balls / st.rules.ballsPerOver) + 1, notAllowed: st.rules.consecutiveOvers ? null : inn.lastOverBowler };
    return { what: "ball" };
  }

  // ---------------------------------------------------------------------------------------
  // Read helpers used by the dashboard, the graphics and the tournament tables
  // ---------------------------------------------------------------------------------------

  const oversText = (balls, bpo = 6) => `${Math.floor(balls / bpo)}${balls % bpo ? "." + (balls % bpo) : ""}`;
  const rate = (runs, balls, bpo = 6) => (balls > 0 ? (runs * bpo) / balls : 0);
  const fixed = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "–");

  /** Headline numbers for an innings: rates, chase maths, this over, recent balls. */
  function summary(st, idx) {
    const inn = st.innings[idx == null ? st.innings.length - 1 : idx];
    if (!inn) return null;
    const bpo = st.rules.ballsPerOver;
    const crr = rate(inn.runs, inn.balls, bpo);
    const out = {
      no: inn.no, batting: inn.batting, bowling: inn.bowling, superOver: inn.superOver,
      runs: inn.runs, wickets: inn.wickets, balls: inn.balls, overs: oversText(inn.balls, bpo),
      maxOvers: inn.maxOvers, crr, closed: inn.closed, closeReason: inn.closeReason, freeHit: inn.freeHit,
      extras: inn.extras, extrasTotal: inn.extras.wd + inn.extras.nb + inn.extras.b + inn.extras.lb + inn.extras.pen,
      partnership: inn.partnership, target: inn.target, revised: inn.revised,
    };
    if (inn.target != null) {
      out.need = Math.max(0, inn.target - inn.runs);
      out.ballsLeft = Math.max(0, inn.maxBalls - inn.balls);
      out.rrr = out.ballsLeft > 0 ? (out.need * bpo) / out.ballsLeft : null;
    } else {
      out.projected = inn.balls > 0 ? Math.round(inn.runs + crr * ((inn.maxBalls - inn.balls) / bpo)) : null;
    }
    // "This over": the over in progress, or the one just finished until the next ball.
    const cur = Math.floor(inn.balls / bpo);
    const showIdx = inn.overs[cur] ? cur : Math.max(0, cur - 1);
    const ov = inn.overs[showIdx];
    out.thisOver = ov ? { no: ov.no, balls: ov.balls.map((b) => ({ label: b.label, kind: ballKind(b) })), runs: ov.runs, complete: showIdx < cur } : { no: cur + 1, balls: [], runs: 0, complete: false };
    const recent = [];
    for (let i = inn.overs.length - 1; i >= 0 && recent.length < 12; i--) {
      const balls = inn.overs[i].balls;
      for (let j = balls.length - 1; j >= 0 && recent.length < 12; j--) recent.unshift({ label: balls[j].label, kind: ballKind(balls[j]) });
    }
    out.recent = recent;
    const lastW = inn.fow[inn.fow.length - 1];
    out.lastWicket = lastW || null;
    return out;
  }

  function ballKind(b) {
    if (b.wicket) return "wicket";
    if (b.boundary && b.batRuns === 6) return "six";
    if (b.boundary && b.batRuns === 4) return "four";
    if (b.extra) return "extra";
    return b.runs === 0 ? "dot" : "run";
  }

  function howOut(out, nameOf) {
    if (!out) return "not out";
    const n = (id) => (id ? nameOf(id) : "");
    switch (out.kind) {
      case "bowled": return `b ${n(out.bowler)}`;
      case "caught": return out.fielder && out.fielder === out.bowler ? `c & b ${n(out.bowler)}` : `c ${out.fielder ? n(out.fielder) : "sub"} b ${n(out.bowler)}`;
      case "lbw": return `lbw b ${n(out.bowler)}`;
      case "stumped": return `st ${out.fielder ? n(out.fielder) : "wk"} b ${n(out.bowler)}`;
      case "hit wicket": return `hit wicket b ${n(out.bowler)}`;
      case "run out": return out.fielder ? `run out (${n(out.fielder)})` : "run out";
      default: return out.kind;
    }
  }

  /** Plain-English result, e.g. "Finance won by 12 runs". */
  function resultText(result, nameOf) {
    if (!result) return "";
    if (result.text) return result.text;
    if (result.type === "tie") return result.superOver ? "Super over tied" : "Match tied";
    if (result.type === "no-result") return "No result";
    const who = nameOf(result.winner);
    if (result.superOver) return `${who} won the super over`;
    if (result.by === "wickets") {
      const left = result.ballsLeft ? ` (${result.ballsLeft} ball${result.ballsLeft === 1 ? "" : "s"} left)` : "";
      return `${who} won by ${result.margin} wicket${result.margin === 1 ? "" : "s"}${left}`;
    }
    return `${who} won by ${result.margin} run${result.margin === 1 ? "" : "s"}${result.revised ? " (revised target)" : ""}`;
  }

  /** Who can come in next for the batting side, in squad order. */
  function availableBatters(st, squadIds) {
    const inn = st.innings[st.innings.length - 1];
    if (!inn) return squadIds.slice();
    return squadIds.filter((id) => {
      if (id === inn.striker || id === inn.nonStriker) return false;
      const r = inn.batters[id];
      return !r || (!r.out && r.retired);
    });
  }

  /** Bowlers allowed to start the next over, with figures, best options first. */
  function bowlerOptions(st, squadIds) {
    const inn = st.innings[st.innings.length - 1];
    if (!inn) return [];
    const bpo = st.rules.ballsPerOver;
    const quota = st.rules.maxOversPerBowler;
    return squadIds.map((id) => {
      const r = inn.bowlers[id];
      const overs = r ? Math.floor(r.balls / bpo) : 0;
      let blocked = null;
      if (!st.rules.consecutiveOvers && inn.lastOverBowler === id && inn.balls % bpo === 0) blocked = "bowled the last over";
      else if (quota > 0 && overs >= quota) blocked = "quota used";
      return { id, overs: r ? oversText(r.balls, bpo) : "0", runs: r ? r.runs : 0, wickets: r ? r.wickets : 0, blocked, used: !!r };
    }).sort((a, b) => (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0) || (b.used ? 1 : 0) - (a.used ? 1 : 0));
  }

  return {
    DEFAULT_RULES, DISMISSALS, EngineError, compute, tryAppend, summary, howOut, resultText,
    availableBatters, bowlerOptions, oversText, rate, fixed, ballKind, battingFirstOf, otherTeam,
  };
});
