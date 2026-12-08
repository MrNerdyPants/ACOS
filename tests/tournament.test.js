const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../shared/tournament.js");
const Themes = require("../shared/themes.js");

// A match where the first side scores `r1` in full overs and the second side scores `r2`.
function match(id, a, b, r1, r2, { allOutSecond = false, group = "A" } = {}) {
  const ev = [{ t: "openers", striker: `${a}1`, nonStriker: `${a}2`, bowler: `${b}1` }];
  const over = (runs, bowler) => {
    const out = [];
    for (let i = 0; i < 6; i++) out.push({ t: "ball", runs: i === 0 ? runs : 0 });
    out.push({ t: "bowler", bowler });
    return out;
  };
  ev.push(...over(r1, `${b}2`).slice(0, 6));
  ev.push({ t: "openers", striker: `${b}1`, nonStriker: `${b}2`, bowler: `${a}1` });
  if (allOutSecond) {
    ev.push({ t: "ball", runs: r2 }, { t: "ball", runs: 0, wicket: { kind: "bowled" } });
  } else {
    ev.push(...over(r2, `${a}2`).slice(0, 6));
  }
  return { id, stage: "group", group, teams: [a, b], toss: { winner: a, decision: "bat" }, rules: { oversPerInnings: 1, playersPerSide: 2 }, events: ev };
}
const teams = [{ id: "X", name: "X", group: "A" }, { id: "Y", name: "Y", group: "A" }, { id: "Z", name: "Z", group: "A" }];

test("points, ordering and net run rate (all out is charged the full quota)", () => {
  const ms = [match("m1", "X", "Y", 6, 4), match("m2", "Y", "Z", 5, 2, { allOutSecond: true })];
  const g = T.standings(ms, teams).A;
  assert.deepEqual(g.map((r) => r.team), ["X", "Y", "Z"]);
  const x = g.find((r) => r.team === "X");
  assert.equal(x.pts, 2);
  assert.equal(x.nrr, 2); // 6 per over for, 4 per over against
  const z = g.find((r) => r.team === "Z");
  // Z was all out for 2 after 2 balls but is charged the full over: 2 per over for, 5 against.
  assert.equal(z.nrr, -3);
  assert.equal(z.l, 1);
});

test("knockout slots resolve from the table and from match winners", () => {
  const ms = [match("m1", "X", "Y", 6, 4), match("m2", "Y", "Z", 5, 2, { allOutSecond: true })];
  const g = T.standings(ms, teams);
  assert.equal(T.resolveSlot("A#1", g, ms), "X");
  assert.equal(T.resolveSlot("A#2", g, ms), "Y");
  assert.equal(T.resolveSlot("W:m1", g, ms), "X");
  assert.equal(T.resolveSlot("B#1", g, ms), null);
});

test("player statistics add up across matches", () => {
  const ms = [match("m1", "X", "Y", 6, 4), match("m2", "X", "Z", 3, 1)];
  const s = T.playerStats(ms);
  assert.equal(s.bat.X1.runs, 9);
  assert.equal(s.bat.X1.matches, 2);
  assert.equal(s.bowl.Y1.balls, 6);
});

test("themes: normalize fills gaps and clamps bad values", () => {
  const t = Themes.normalize({ skin: "nope", scale: 9, colors: { panel: "red", accent: "#123456" }, brand: { logo: "javascript:alert(1)" } });
  assert.equal(t.skin, "strip");
  assert.equal(t.scale, 2);
  assert.equal(t.colors.panel, Themes.DEFAULT.colors.panel);
  assert.equal(t.colors.accent, "#123456");
  assert.equal(t.brand.logo, "");
  for (const p of Themes.PRESETS) assert.deepEqual(Themes.normalize(p), Themes.normalize(Themes.normalize(p)));
});
