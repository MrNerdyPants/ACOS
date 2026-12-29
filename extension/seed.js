"use strict";
/*
 * First-run data for ASL 2027, taken from the event blueprint (blueprint/model.js):
 * 8 teams in two groups of four, 12 interleaved group matches of 4 overs, two 4-over
 * semi-finals and a 5-over final. Team names are placeholders until the squads are in
 * (due 15 Jan); rename them, add logos and squads in the Teams & players panel.
 */

const GROUPS = { A: ["A1", "A2", "A3", "A4"], B: ["B1", "B2", "B3", "B4"] };
const GROUP_FIXTURES = [
  ["A1", "A2"], ["B1", "B2"], ["A3", "A4"], ["B3", "B4"],
  ["A1", "A3"], ["B1", "B3"], ["A2", "A4"], ["B2", "B4"],
  ["A1", "A4"], ["B1", "B4"], ["A2", "A3"], ["B2", "B3"],
];
const COLOURS = {
  A1: ["#0B4EA2", "#4DB848"], A2: ["#C62828", "#FFB300"], A3: ["#2E7D32", "#C0CA33"], A4: ["#6A1B9A", "#F48FB1"],
  B1: ["#E65100", "#263238"], B2: ["#00838F", "#FFEE58"], B3: ["#283593", "#90CAF9"], B4: ["#AD1457", "#00BFA5"],
};

const RULES = {
  oversPerInnings: 4, ballsPerOver: 6, playersPerSide: 11, wideRuns: 1, noBallRuns: 1, freeHit: true,
  newBatterOnStrikeAfterCatch: true, maxOversPerBowler: 0, consecutiveOvers: false, lastManStands: false,
  superOverOvers: 1, superOverWickets: 2,
};

function teams() {
  return Object.entries(GROUPS).flatMap(([group, ids]) =>
    ids.map((id) => ({
      id, name: `Team ${id}`, short: `T${id}`, group,
      color: COLOURS[id][0], color2: COLOURS[id][1], text: "#FFFFFF", logo: "", players: [],
    })),
  );
}

function matches() {
  const list = GROUP_FIXTURES.map(([a, b], i) => ({
    id: `M${String(i + 1).padStart(2, "0")}`, no: i + 1, title: `Match ${i + 1}`, stage: "group", group: a[0],
    teams: [a, b], slots: null, rules: { ...RULES, oversPerInnings: 4 }, toss: null, xi: {}, events: [],
  }));
  list.push(
    { id: "M13", no: 13, title: "Semi-final 1", stage: "semi", group: "", teams: [null, null], slots: ["A#1", "B#2"], rules: { ...RULES, oversPerInnings: 4 }, toss: null, xi: {}, events: [] },
    { id: "M14", no: 14, title: "Semi-final 2", stage: "semi", group: "", teams: [null, null], slots: ["B#1", "A#2"], rules: { ...RULES, oversPerInnings: 4 }, toss: null, xi: {}, events: [] },
    { id: "M15", no: 15, title: "Final", stage: "final", group: "", teams: [null, null], slots: ["W:M13", "W:M14"], rules: { ...RULES, oversPerInnings: 5 }, toss: null, xi: {}, events: [] },
  );
  return list;
}

function tournament() {
  return {
    name: "ASL 2027",
    fullName: "Abacus Super League 2027",
    host: "Hosted by DTS",
    date: "Saturday 20 March 2027",
    venue: "Lahore",
    groups: ["A", "B"],
    points: { win: 2, tie: 1, noResult: 1 },
    defaults: { ...RULES },
    // Team managers can change their squads until then (managers.js): Saturday 6 March 2027,
    // 23:59 in Pakistan, one week before the dry run on 13 March. The editor can change it.
    squadDeadline: "2027-03-06T18:59:00.000Z",
  };
}

// Sample squads, only added when someone presses "Add sample squads" on the Data panel.
const FIRST = ["Ali", "Usman", "Hamza", "Bilal", "Saad", "Fahad", "Zain", "Hassan", "Omer", "Talha", "Shoaib", "Danish", "Waqas", "Imran", "Junaid", "Kashif"];
const LAST = ["Raza", "Khan", "Ahmed", "Malik", "Butt", "Sheikh", "Qureshi", "Iqbal", "Chaudhry", "Mirza", "Hussain", "Javed", "Akhtar", "Siddiqui", "Aslam", "Rauf"];
function sampleSquad(teamIndex, makeId) {
  return Array.from({ length: 13 }, (_, i) => {
    const name = `${FIRST[(i + teamIndex * 3) % FIRST.length]} ${LAST[(i * 5 + teamIndex) % LAST.length]}`;
    return {
      id: makeId("p"), name, short: "", number: String(i + 1), photo: "",
      role: i === 1 ? "wk" : i < 5 ? "bat" : i < 8 ? "all" : "bowl", captain: i === 0, keeper: i === 1, inactive: false,
    };
  });
}

module.exports = { teams, matches, tournament, sampleSquad, RULES, GROUPS };
