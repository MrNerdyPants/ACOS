const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../shared/engine.js");

const A = ["a1", "a2", "a3", "a4", "a5"];
const B = ["b1", "b2", "b3", "b4", "b5"];
const base = (rules = {}, extra = {}) => ({
  teams: ["A", "B"], toss: { winner: "A", decision: "bat" }, rules: { oversPerInnings: 2, playersPerSide: 5, ...rules }, events: [], ...extra,
});
const run = (m, ...evs) => { m.events.push(...evs); return E.compute(m); };
const ball = (runs = 0, more = {}) => ({ t: "ball", runs, ...more });
const start = (m, bowler = "b1") => m.events.push({ t: "openers", striker: "a1", nonStriker: "a2", bowler });
const inn = (st) => st.innings[st.innings.length - 1];

test("runs, strike rotation and the end of the over", () => {
  const m = base();
  start(m);
  let st = run(m, ball(1));
  assert.equal(inn(st).striker, "a2");
  st = run(m, ball(4, { boundary: true }), ball(0), ball(2), ball(0), ball(3));
  const i = inn(st);
  assert.equal(i.runs, 10);
  assert.equal(i.balls, 6);
  assert.equal(i.bowler, null, "a new over needs a bowler");
  assert.equal(st.needs.what, "bowler");
  // 1 swaps to a2; a2 hits 4,0,2,0 then 3 swaps back to a1; over end swaps again.
  assert.equal(i.striker, "a2");
  assert.equal(i.batters.a2.fours, 1);
  assert.deepEqual(E.summary(st).thisOver.balls.map((b) => b.label), ["1", "4", "0", "2", "0", "3"]);
});

test("a bowler can't bowl two overs in a row, unless the rules allow it", () => {
  const m = base();
  start(m);
  m.events.push(ball(), ball(), ball(), ball(), ball(), ball());
  assert.throws(() => E.tryAppend(m, { t: "bowler", bowler: "b1" }), { code: "CONSECUTIVE_OVERS" });
  const st = run(m, { t: "bowler", bowler: "b2" });
  assert.equal(inn(st).bowlers.b1.maidens, 1, "six dots by one bowler is a maiden");
  const m2 = base({ consecutiveOvers: true });
  start(m2);
  m2.events.push(ball(), ball(), ball(), ball(), ball(), ball());
  assert.doesNotThrow(() => E.tryAppend(m2, { t: "bowler", bowler: "b1" }));
});

test("wides and no-balls don't count as balls; no-ball gives a free hit", () => {
  const m = base();
  start(m);
  let st = run(m, ball(0, { extra: "wd" }), ball(4, { extra: "wd", boundary: true }));
  assert.equal(inn(st).runs, 6);
  assert.equal(inn(st).balls, 0);
  assert.equal(inn(st).extras.wd, 6);
  st = run(m, ball(6, { extra: "nb", boundary: true }));
  assert.equal(inn(st).runs, 13);
  assert.equal(inn(st).batters.a1.runs, 6, "runs off the bat on a no-ball go to the batter");
  assert.equal(inn(st).batters.a1.balls, 1, "the batter faced the no-ball");
  assert.equal(inn(st).bowlers.b1.runs, 13, "wides and no-balls are charged to the bowler");
  assert.equal(inn(st).freeHit, true);
  assert.throws(() => E.tryAppend(m, ball(0, { wicket: { kind: "bowled" } })), { code: "FREE_HIT" });
  // A wide on a free hit keeps the free hit for the next ball.
  st = run(m, ball(0, { extra: "wd" }));
  assert.equal(inn(st).freeHit, true);
  st = run(m, ball(1, { wicket: { kind: "run out", who: "nonStriker" } }));
  assert.equal(inn(st).wickets, 1, "run out is allowed on a free hit");
  assert.equal(inn(st).freeHit, false);
});

test("byes and leg-byes go to extras, not to the batter or the bowler", () => {
  const m = base();
  start(m);
  const st = run(m, ball(2, { extra: "lb" }), ball(1, { extra: "b" }));
  const i = inn(st);
  assert.equal(i.runs, 3);
  assert.equal(i.extras.lb, 2);
  assert.equal(i.extras.b, 1);
  assert.equal(i.batters.a1.runs, 0);
  assert.equal(i.bowlers.b1.runs, 0);
  assert.equal(i.balls, 2);
  assert.throws(() => E.tryAppend(m, ball(0, { extra: "b" })), { code: "BAD_RUNS" });
});

test("caught: the new batter takes strike, except off the last ball of the over", () => {
  const m = base();
  start(m);
  let st = run(m, ball(1), ball(0, { wicket: { kind: "caught", fielder: "b3" } }));
  let i = inn(st);
  assert.equal(i.batters.a2.out.kind, "caught");
  assert.equal(i.batters.a2.out.bowler, "b1");
  assert.equal(i.striker, null);
  assert.equal(i.nonStriker, "a1");
  assert.equal(st.needs.what, "batter");
  assert.throws(() => E.tryAppend(m, ball(1)), { code: "NEED_BATTER" });
  st = run(m, { t: "batter", batter: "a3" });
  assert.equal(inn(st).striker, "a3");
  st = run(m, ball(0), ball(0), ball(0), ball(0, { wicket: { kind: "caught" } }));
  i = inn(st);
  assert.equal(i.striker, "a1", "over ended: the survivor faces the next over");
  assert.equal(i.nonStriker, null, "the new batter goes to the non-striker's end");
  assert.throws(() => E.tryAppend(m, ball(0, { wicket: { kind: "caught" } })), { code: "NEED_BATTER" });
});

test("no runs can be scored off a credited dismissal", () => {
  const m = base();
  start(m);
  assert.throws(() => E.tryAppend(m, ball(2, { wicket: { kind: "bowled" } })), { code: "BAD_WICKET" });
  assert.throws(() => E.tryAppend(m, ball(0, { extra: "wd", wicket: { kind: "bowled" } })), { code: "BAD_WICKET" });
  assert.doesNotThrow(() => E.tryAppend(m, ball(0, { extra: "wd", wicket: { kind: "stumped", fielder: "b5" } })));
});

test("run out of the non-striker after a completed run", () => {
  const m = base();
  start(m);
  const st = run(m, ball(1, { wicket: { kind: "run out", who: "nonStriker", fielder: "b2" } }));
  const i = inn(st);
  assert.equal(i.runs, 1);
  assert.equal(i.batters.a1.runs, 1);
  // a1 ran one and is at the non-striker's end... a2 (now at the striker's end) was run out.
  assert.equal(i.batters.a1.out, null);
  assert.equal(i.batters.a2.out.kind, "run out");
  assert.equal(i.bowlers.b1.wickets, 0, "run outs aren't credited to the bowler");
  assert.equal(i.fow[0].runs, 1);
});

test("all out ends the innings; the chase is decided by wickets or runs", () => {
  const m = base({ playersPerSide: 3 });
  start(m);
  m.events.push(ball(4, { boundary: true }), ball(0, { wicket: { kind: "bowled" } }), { t: "batter", batter: "a3" }, ball(0, { wicket: { kind: "lbw" } }));
  let st = E.compute(m);
  assert.equal(st.innings[0].closed, true);
  assert.equal(st.innings[0].closeReason, "allout");
  assert.equal(st.needs.what, "openers");
  assert.equal(st.needs.batting, "B");
  st = run(m, { t: "openers", striker: "b1", nonStriker: "b2", bowler: "a1" });
  assert.equal(inn(st).target, 5);
  st = run(m, ball(6, { boundary: true }));
  assert.equal(st.result.type, "win");
  assert.equal(st.result.winner, "B");
  assert.equal(st.result.by, "wickets");
  assert.equal(st.result.margin, 2);
  assert.equal(E.resultText(st.result, (id) => `Team ${id}`), "Team B won by 2 wickets (11 balls left)");
  assert.throws(() => E.tryAppend(m, ball(1)), { code: "NO_LIVE_INNINGS" });
});

test("defending a total wins by runs; a tie allows a super over", () => {
  const m = base({ oversPerInnings: 1 });
  start(m);
  m.events.push(ball(1), ball(1), ball(1), ball(0), ball(0), ball(0));
  m.events.push({ t: "openers", striker: "b1", nonStriker: "b2", bowler: "a1" });
  m.events.push(ball(1), ball(0), ball(0), ball(0), ball(0), ball(0));
  let st = E.compute(m);
  assert.equal(st.result.by, "runs");
  assert.equal(st.result.margin, 2);
  assert.equal(st.result.winner, "A");

  const t = base({ oversPerInnings: 1 });
  start(t);
  t.events.push(ball(2), ball(0), ball(0), ball(0), ball(0), ball(0));
  t.events.push({ t: "openers", striker: "b1", nonStriker: "b2", bowler: "a1" });
  t.events.push(ball(2), ball(0), ball(0), ball(0), ball(0), ball(0));
  st = E.compute(t);
  assert.equal(st.result.type, "tie");
  assert.equal(st.needs.what, "tie");
  st = run(t, { t: "superOver" });
  assert.equal(st.needs.what, "openers");
  assert.equal(st.needs.batting, "B", "the side that batted second bats first in the super over");
  st = run(t, { t: "openers", striker: "b3", nonStriker: "b4", bowler: "a2" });
  assert.equal(inn(st).maxOvers, 1);
  assert.equal(inn(st).wicketsLimit, 2);
  st = run(t, ball(0, { wicket: { kind: "bowled" } }), { t: "batter", batter: "b5" }, ball(0, { wicket: { kind: "bowled" } }));
  assert.equal(inn(st).closeReason, "allout", "two wickets end a super over");
  st = run(t, { t: "openers", striker: "a3", nonStriker: "a4", bowler: "b2" }, ball(1));
  assert.equal(st.result.winner, "A");
  assert.equal(E.resultText(st.result, (id) => id), "A won the super over");
});

test("editing an earlier ball replays everything after it", () => {
  const m = base();
  start(m);
  m.events.push(ball(0), ball(4, { boundary: true }), ball(0));
  let st = E.compute(m);
  assert.equal(inn(st).batters.a1.runs, 4);
  // The scorer meant 1 for the first ball: strike changes for every later ball.
  m.events[1] = ball(1);
  st = E.compute(m);
  assert.equal(inn(st).batters.a1.runs, 1);
  assert.equal(inn(st).batters.a2.runs, 4);
  assert.equal(inn(st).runs, 5);
  // Undo is just dropping the last entry.
  m.events.pop();
  st = E.compute(m);
  assert.equal(inn(st).balls, 2);
});

test("an invalid entry anywhere in the list is reported with its position", () => {
  const m = base();
  start(m);
  m.events.push(ball(0), ball(0, { wicket: { kind: "flying" } }));
  assert.throws(() => E.compute(m), (err) => err.code === "BAD_WICKET" && err.index === 2);
});

test("last man stands: the last batter bats on alone", () => {
  const m = base({ playersPerSide: 3, lastManStands: true });
  start(m);
  let st = run(m, ball(0, { wicket: { kind: "bowled" } }), { t: "batter", batter: "a3" }, ball(0, { wicket: { kind: "bowled" } }));
  let i = inn(st);
  assert.equal(i.closed, false);
  assert.equal(i.striker, "a2");
  assert.equal(i.nonStriker, null);
  assert.equal(st.needs.what, "ball");
  st = run(m, ball(1));
  assert.equal(inn(st).striker, "a2", "a lone batter keeps the strike");
  st = run(m, ball(0, { wicket: { kind: "bowled" } }));
  assert.equal(inn(st).closeReason, "allout");
});

test("retired hurt isn't a wicket and the batter can come back", () => {
  const m = base();
  start(m);
  let st = run(m, ball(2), { t: "retire", who: "striker" });
  assert.equal(inn(st).wickets, 0);
  assert.equal(st.needs.what, "batter");
  assert.deepEqual(E.availableBatters(st, A), ["a1", "a3", "a4", "a5"]);
  st = run(m, { t: "batter", batter: "a3" }, ball(0, { wicket: { kind: "bowled" } }), { t: "batter", batter: "a1" });
  assert.equal(inn(st).batters.a1.runs, 2);
  assert.equal(inn(st).batters.a1.retired, false);
});

test("revised target and overs", () => {
  const m = base({ oversPerInnings: 2 });
  start(m);
  m.events.push(ball(6, { boundary: true }), ball(6, { boundary: true }), { t: "endInnings" });
  m.events.push({ t: "openers", striker: "b1", nonStriker: "b2", bowler: "a1" }, { t: "revise", overs: 1, target: 10 });
  let st = E.compute(m);
  assert.equal(inn(st).target, 10);
  assert.equal(inn(st).maxBalls, 6);
  st = run(m, ball(4, { boundary: true }), ball(0), ball(0), ball(0), ball(0), ball(0));
  assert.equal(st.result.winner, "A");
  assert.equal(E.resultText(st.result, (id) => id), "A won by 5 runs (revised target)");
});

test("playing XI is enforced when one is set", () => {
  const m = base({}, { xi: { A: ["a1", "a2", "a3"], B: ["b1", "b2"] } });
  assert.throws(() => E.tryAppend(m, { t: "openers", striker: "a1", nonStriker: "a9", bowler: "b1" }), { code: "NOT_IN_XI" });
  assert.throws(() => E.tryAppend(m, { t: "openers", striker: "a1", nonStriker: "a2", bowler: "b4" }), { code: "NOT_IN_XI" });
});

test("summary: run rates, chase maths and bowler options", () => {
  const m = base({ oversPerInnings: 2 });
  start(m);
  m.events.push(ball(4, { boundary: true }), ball(2), ball(1), ball(0), ball(1), ball(4, { boundary: true }));
  let st = E.compute(m);
  let s = E.summary(st);
  assert.equal(s.overs, "1");
  assert.equal(s.crr, 12);
  assert.equal(s.projected, 24);
  assert.equal(s.thisOver.complete, true);
  const opts = E.bowlerOptions(st, B);
  assert.equal(opts.find((o) => o.id === "b1").blocked, "bowled the last over");
  m.events.push({ t: "bowler", bowler: "b2" }, ball(0), ball(0), ball(0), ball(0), ball(0), ball(0));
  m.events.push({ t: "openers", striker: "b1", nonStriker: "b2", bowler: "a1" }, ball(1), ball(1));
  st = E.compute(m);
  s = E.summary(st);
  assert.equal(s.target, 13);
  assert.equal(s.need, 11);
  assert.equal(s.ballsLeft, 10);
  assert.equal(s.rrr, 6.6);
  assert.equal(E.oversText(8), "1.2");
});

test("how-out text for the scorecard", () => {
  const n = (id) => ({ b1: "Ali", b2: "Bilal" })[id];
  assert.equal(E.howOut({ kind: "caught", bowler: "b1", fielder: "b2" }, n), "c Bilal b Ali");
  assert.equal(E.howOut({ kind: "caught", bowler: "b1", fielder: "b1" }, n), "c & b Ali");
  assert.equal(E.howOut({ kind: "run out", fielder: "b2" }, n), "run out (Bilal)");
  assert.equal(E.howOut(null, n), "not out");
});

test("a tie can be accepted as final (group stage) instead of a super over", () => {
  const m = base({ oversPerInnings: 1 });
  start(m);
  m.events.push(ball(1), ball(0), ball(0), ball(0), ball(0), ball(0));
  m.events.push({ t: "openers", striker: "b1", nonStriker: "b2", bowler: "a1" });
  m.events.push(ball(1), ball(0), ball(0), ball(0), ball(0), ball(0));
  const st = run(m, { t: "conclude", tie: true });
  assert.equal(st.result.type, "tie");
  assert.equal(st.result.final, true);
  assert.equal(st.needs, null);
  assert.throws(() => E.tryAppend(m, { t: "superOver" }), { code: "NOT_TIED" });
});
