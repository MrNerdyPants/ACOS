/*
 * Standalone screens: live scores and tables for TVs, laptops and phones, without the video.
 *
 *   /asl-cricket/screens/            a list of the screens, with links
 *   /asl-cricket/screens/score       the live score, big (lawn TVs, the hall)
 *   /asl-cricket/screens/scorecard   full scorecard of the live match;  ?match=M05 for another match
 *   /asl-cricket/screens/table       points table;                      ?group=A for one group
 *   /asl-cricket/screens/fixtures    live, coming up and results;       ?all=1 to list every match
 *   /asl-cricket/screens/leaders     most runs, wickets and sixes
 *   /asl-cricket/screens/rotate      takes turns;  ?show=score,table,fixtures,leaders&every=20 (seconds)
 *
 *   Any screen: ?kiosk=1 hides the mouse pointer and scroll bars, for TVs.
 *
 * How it works: it reads the public API (/asl-cricket/api/v1) and listens to its live stream,
 * so it updates within a moment of the graphics, after the same air delay. It needs no login
 * and no NodeCG code, so this folder could also be hosted on any web server that can reach the app.
 */
"use strict";

const API = "/asl-cricket/api/v1";
const params = new URLSearchParams(location.search);
const VIEW = (/\/screens\/([a-z]+)/.exec(location.pathname) || [])[1] || "";
const VIEWS = {
  score: { title: "Live score", needs: ["live", "matches"], render: renderScore },
  scorecard: { title: "Scorecard", needs: ["live", "detail"], render: renderScorecard },
  table: { title: "Points table", needs: ["standings"], render: renderTable },
  fixtures: { title: "Fixtures and results", needs: ["matches"], render: renderFixtures },
  leaders: { title: "Tournament leaders", needs: ["leaders"], render: renderLeaders },
};

// ------------------------------------------------------------------ small helpers
const $ = (sel) => document.querySelector(sel);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false && kid !== "") el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const fx = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "–");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function crest(team, cls = "") {
  const t = team || {};
  return h("div", { class: `crest ${cls}`, style: { "--tc": (t.colors && t.colors.primary) || "#333" } }, t.logo ? h("img", { src: t.logo, alt: "" }) : (t.short || "?").slice(0, 4));
}
const teamIn = (list, id) => (list || []).find((t) => t && t.id === id) || null;

// ------------------------------------------------------------------ data
const data = { live: null, matches: null, standings: null, leaders: null, detail: null };
async function get(path) {
  const r = await fetch(API + path, { cache: "no-store" });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}
const scorecardMatch = () => params.get("match") || (data.live && data.live.match && data.live.match.id) || null;
const LOADERS = {
  live: () => get("/live"),
  matches: () => get("/matches"),
  standings: () => get("/standings"),
  leaders: () => get("/leaders"),
  detail: async () => {
    if (!data.live && !params.get("match")) data.live = await get("/live");
    const id = scorecardMatch();
    return id ? get(`/matches/${encodeURIComponent(id)}`) : null;
  },
};

const rotation = VIEW === "rotate" ? (params.get("show") || "score,table,fixtures,leaders").split(",").map((s) => s.trim()).filter((s) => VIEWS[s]) : [];
let current = VIEW === "rotate" ? rotation[0] : VIEW;
const needs = () => [...new Set((VIEW === "rotate" ? rotation : [current]).flatMap((v) => (VIEWS[v] ? VIEWS[v].needs : [])))];

let wanted = new Set();
let wantTimer = null;
/** Re-reads some data soon; several requests in a short time become one. */
function want(keys) {
  for (const k of keys) if (needs().includes(k)) wanted.add(k);
  clearTimeout(wantTimer);
  wantTimer = setTimeout(async () => {
    const keys2 = [...wanted];
    wanted = new Set();
    await Promise.all(keys2.map(async (k) => {
      try {
        data[k] = await LOADERS[k]();
      } catch (err) {
        console.warn("Couldn't load", k, err.message);
      }
    }));
    render();
  }, 250);
}

function listen() {
  const es = new EventSource(`${API}/stream`);
  es.onopen = () => ($("#conn").hidden = true);
  es.onerror = () => ($("#conn").hidden = false);
  es.addEventListener("live", (e) => {
    const prevMatch = data.live && data.live.match && data.live.match.id;
    data.live = JSON.parse(e.data);
    render();
    if (needs().includes("detail")) want(["detail"]);
    if (prevMatch !== (data.live.match && data.live.match.id)) want(["matches"]);
  });
  for (const type of ["status", "correction", "match"]) es.addEventListener(type, () => want(["matches", "detail", "leaders", "standings"]));
  es.addEventListener("ball", () => want(["leaders"]));
  es.addEventListener("standings", () => want(["standings", "matches"]));
}

// ------------------------------------------------------------------ the look
async function loadTheme() {
  try {
    const t = await get("/theme");
    const s = document.documentElement.style;
    for (const [k, v] of Object.entries(t.colors || {})) s.setProperty(`--c-${k}`, v);
    const stack = (name) => `"${name}", "Barlow Condensed", "Segoe UI", Arial, sans-serif`;
    if (t.fonts) {
      s.setProperty("--font-display", stack(t.fonts.display));
      s.setProperty("--font-body", stack(t.fonts.body));
    }
    document.body.classList.toggle("upper", t.uppercase !== false);
    const logo = $("#logo");
    if (t.brand && t.brand.logo) {
      logo.src = t.brand.logo;
      logo.hidden = false;
      logo.classList.add("plate");
    }
    $("#tname").textContent = (t.brand && t.brand.title) || "ASL";
    document.title = `${$("#tname").textContent} · ${VIEWS[current] ? VIEWS[current].title : "Screens"}`;
  } catch (err) {
    console.warn("Couldn't load the design", err.message);
  }
}

// ------------------------------------------------------------------ rendering
function render() {
  const main = $("#main");
  if (!VIEWS[current]) return renderLauncher(main);
  $("#sub").textContent = VIEWS[current].title;
  main.replaceChildren(...[].concat(VIEWS[current].render() || []).filter(Boolean));
  const v = data.live;
  // The footer keeps the live score in view on every screen.
  let foot = "";
  if (v && v.match && v.status !== "none") {
    const c = v.current;
    const bt = c && teamIn(v.teams, c.battingTeam);
    foot = c && v.status === "live" ? `${bt ? bt.short : ""} ${c.runs}/${c.wickets} (${c.overs})  ·  ${v.headline}` : v.headline;
    // The score screen already shows the headline; its footer names the match instead.
    if (current === "score") foot = [v.match.title, v.match.group ? `Group ${v.match.group}` : "", v.tournament && v.tournament.venue].filter(Boolean).join("  ·  ");
  }
  $("#foot").textContent = foot;
}

function versus(v, extra) {
  const [a, b] = v.teams || [];
  return h("div", { class: "versus" },
    h("div", { class: "line up" }, [v.match && v.match.title, v.match && v.match.group ? `Group ${v.match.group}` : "", v.match && v.match.overs ? `${v.match.overs} overs a side` : ""].filter(Boolean).join("  ·  ")),
    h("div", { class: "row" },
      h("div", { class: "tm up" }, crest(a), a ? a.name : "TBD"),
      h("div", { class: "v" }, "V"),
      h("div", { class: "tm up" }, crest(b), b ? b.name : "TBD")),
    extra);
}

function renderScore() {
  const v = data.live;
  if (!v || !v.match) {
    const next = (data.matches || []).find((m) => m.status === "scheduled");
    if (!next) return h("div", { class: "empty" }, "No match on now");
    return versus({ teams: next.teams, match: { title: next.title, group: next.group, overs: next.overs } }, h("div", { class: "line up" }, `Coming up${next.time ? ` · ${next.time}` : ""}`));
  }
  if (v.status === "scheduled" || !v.current) {
    return versus(v, h("div", { class: "line up" }, v.toss || v.headline || "Coming up"));
  }
  if (v.status === "completed" || v.status === "tied") {
    return versus(v, [
      h("div", { class: "res up" }, v.result || v.headline),
      h("div", { class: "inns num" }, v.innings.filter((i) => !i.superOver).map((i) => `${(teamIn(v.teams, i.team) || {}).short || ""} ${i.runs}/${i.wickets} (${i.overs})`).join("     ")),
    ]);
  }
  const c = v.current;
  const bat = teamIn(v.teams, c.battingTeam);
  const left = h("div", { class: "bat" },
    h("div", { class: "who up" }, crest(bat), bat ? bat.name : ""),
    h("div", { class: "big num" }, `${c.runs}/${c.wickets}`),
    h("div", { class: "ov up" }, `${c.overs} of ${c.maxOvers} overs  ·  run rate ${fx(c.runRate)}`),
    c.target != null && !c.closed ? h("div", { class: "chase up" }, `Need ${plural(c.need, "run")} from ${plural(c.ballsLeft, "ball")}`, h("div", { class: "ov" }, `Target ${c.target}  ·  required rate ${fx(c.requiredRate)}`)) : null,
    c.target == null && c.projected != null && !c.closed ? h("div", { class: "ov up" }, `Projected ${c.projected}`) : null,
    c.closed ? h("div", { class: "chase up" }, v.headline) : null);
  const bats = (v.batters || []).map((b) => h("div", { class: `brow up${b.onStrike ? " s" : ""}` }, h("span", { class: "nm" }, b.name), h("span", { class: "r" }, b.runs), h("span", { class: "b" }, `(${b.balls})`)));
  const side = h("div", { class: "side" },
    h("div", { class: "box" }, h("h3", {}, "Batting"), bats.length ? bats : h("div", { class: "muted" }, "—")),
    v.bowler ? h("div", { class: "box" }, h("h3", {}, "Bowling"),
      h("div", { class: "bowl up" }, h("span", {}, v.bowler.name), h("span", { class: "num" }, `${v.bowler.wickets}-${v.bowler.runs}  (${v.bowler.overs})`)),
      h("div", { class: "chips" }, c.thisOver.map((b) => h("span", { class: `ball ${b.kind}` }, b.kind === "dot" ? "•" : b.label)))) : null,
    v.partnership ? h("div", { class: "box" }, h("h3", {}, "Partnership"), h("div", { class: "bowl" }, h("span", { class: "num" }, `${v.partnership.runs} (${v.partnership.balls})`))) : null);
  return h("div", { class: "score" }, left, side);
}

function renderScorecard() {
  const m = data.detail;
  if (!m) return h("div", { class: "empty" }, "No scorecard yet");
  const head = h("div", { class: "tname" }, h("h2", { class: "title up" }, `${m.teams[0].name} v ${m.teams[1].name}`),
    h("span", { class: `pill ${m.status === "live" ? "live" : m.status === "completed" ? "done" : ""}` }, m.status === "live" ? "Live" : m.status));
  if (!m.innings.length) return [head, h("div", { class: "empty" }, m.toss || "Not started yet")];
  const team = (id) => m.teams.find((t) => t.id === id) || { name: id };
  const inns = m.innings.map((i) => h("div", { class: "box" },
    h("h3", {}, `${team(i.team).name}${i.superOver ? " · super over" : ""}`),
    h("table", { class: "t" },
      h("thead", {}, h("tr", {}, ["Batter", "", "R", "B", "4s", "6s", "SR"].map((x) => h("th", {}, x)))),
      h("tbody", {},
        i.batting.map((b) => h("tr", { class: b.atCrease ? "hl" : "" }, h("td", { class: "up" }, b.name, b.onStrike ? " *" : ""), h("td", { class: "how" }, b.how), h("td", {}, h("b", {}, b.runs)), h("td", {}, b.balls), h("td", {}, b.fours), h("td", {}, b.sixes), h("td", {}, fx(b.strikeRate, 1)))),
        h("tr", {}, h("td", {}, "Extras"), h("td", { class: "how" }, `wd ${i.extras.wides}, nb ${i.extras.noBalls}, b ${i.extras.byes}, lb ${i.extras.legByes}${i.extras.penalty ? `, pen ${i.extras.penalty}` : ""}`), h("td", {}, h("b", {}, i.extras.total)), h("td", { colspan: 4 })),
        h("tr", { class: "tot" }, h("td", {}, "Total"), h("td", { class: "how" }, `${i.overs} overs · run rate ${fx(i.runRate)}`), h("td", {}, `${i.runs}/${i.wickets}`), h("td", { colspan: 4 })))),
    i.didNotBat.length ? h("div", { class: "muted", style: { "margin-top": ".5rem" } }, `Yet to bat: ${i.didNotBat.map((p) => p.short || p.name).join(", ")}`) : null,
    h("table", { class: "t", style: { "margin-top": ".8rem" } },
      h("thead", {}, h("tr", {}, ["Bowler", "O", "M", "R", "W", "Econ"].map((x) => h("th", {}, x)))),
      h("tbody", {}, i.bowling.map((b) => h("tr", {}, h("td", { class: "up" }, b.name), h("td", {}, b.overs), h("td", {}, b.maidens), h("td", {}, b.runs), h("td", {}, h("b", {}, b.wickets)), h("td", {}, fx(b.economy))))))));
  return [head, h("div", { class: "cols" }, inns), m.result ? h("div", { class: "box" }, h("b", { class: "up" }, m.result)) : null];
}

function renderTable() {
  const s = data.standings;
  if (!s) return h("div", { class: "empty" }, "Loading…");
  const groups = s.groups.filter((g) => !params.get("group") || g.name === params.get("group"));
  if (!groups.length) return h("div", { class: "empty" }, "No table yet");
  return [h("div", { class: "cols" }, groups.map((g) => h("div", { class: "box" },
    h("h3", {}, g.name ? `Group ${g.name}` : "Table"),
    h("table", { class: "t" },
      h("thead", {}, h("tr", {}, ["Team", "P", "W", "L", "T", "NR", "Pts", "NRR"].map((x) => h("th", {}, x)))),
      h("tbody", {}, g.rows.map((r) => h("tr", { class: r.position <= 2 && r.played ? "q" : "" },
        h("td", {}, h("span", { class: "tname up" }, crest(r.team, "sm"), r.team ? r.team.name : "")),
        h("td", {}, r.played), h("td", {}, r.won), h("td", {}, r.lost), h("td", {}, r.tied), h("td", {}, r.noResult),
        h("td", {}, h("b", {}, r.points)), h("td", { class: "num" }, `${r.netRunRate >= 0 ? "+" : ""}${fx(r.netRunRate, 3)}`)))))))),
    h("div", { class: "muted", style: { "font-size": "1.05rem" } }, `Win ${s.points.win} points, tie ${s.points.tie}, no result ${s.points.noResult}. A green edge marks a semi-final place.`)];
}

function fixtureRow(m) {
  const score = (t) => {
    const sc = m.scores.filter((x) => x.team === t.id && !x.superOver).pop();
    return sc ? `${sc.runs}/${sc.wickets} (${sc.overs})` : "";
  };
  const live = m.status === "live" || m.status === "break";
  return h("div", { class: `fx${live ? " live" : ""}` },
    h("div", { class: "no up" }, m.title.replace(/^Match /, "M")),
    h("div", { class: "tms up" }, m.teams.map((t) => h("span", { class: m.winner && t.id === m.winner ? "w" : "" }, h("span", {}, t.name), h("span", { class: "num" }, score(t))))),
    h("div", { class: "st" }, live ? h("span", { class: "pill live" }, "Live") : m.result || m.time || ""));
}

function renderFixtures() {
  const ms = data.matches;
  if (!ms) return h("div", { class: "empty" }, "Loading…");
  const all = params.get("all") === "1";
  const now = ms.filter((m) => m.status === "live" || m.status === "break");
  const next = ms.filter((m) => m.status === "scheduled");
  const done = ms.filter((m) => m.status === "completed" || m.status === "tied").reverse();
  return h("div", { class: "cols" },
    h("div", { class: "box" }, h("h3", {}, now.length ? "Live and coming up" : "Coming up"), [...now, ...(all ? next : next.slice(0, Math.max(3, 7 - now.length)))].map(fixtureRow), !now.length && !next.length ? h("div", { class: "muted" }, "Every match has been played.") : null),
    h("div", { class: "box" }, h("h3", {}, "Results"), done.length ? (all ? done : done.slice(0, 7)).map(fixtureRow) : h("div", { class: "muted" }, "No results yet.")));
}

function renderLeaders() {
  const L = data.leaders;
  if (!L) return h("div", { class: "empty" }, "Loading…");
  const col = (title, rows, value, sub) => h("div", { class: "box" }, h("h3", {}, title),
    rows.length ? rows.map((r, i) => h("div", { class: "lead" },
      h("span", { class: "n" }, i + 1),
      r.player.photo ? h("img", { class: "avatar", src: r.player.photo, alt: "" }) : crest(r.player.team, "sm"),
      h("span", { class: "up" }, r.player.name, h("small", {}, [r.player.team && r.player.team.name, sub(r)].filter(Boolean).join("  ·  "))),
      h("span", { class: "v num" }, value(r)))) : h("div", { class: "muted" }, "Nothing yet."));
  return h("div", { class: "cols" },
    col("Most runs", L.runs, (r) => r.runs, (r) => `${r.balls} balls · best ${r.highest}${r.highestNotOut ? "*" : ""}`),
    col("Most wickets", L.wickets, (r) => r.wickets, (r) => `best ${r.best}`),
    col("Most sixes", L.sixes, (r) => r.sixes, () => ""));
}

function renderLauncher(main) {
  $("#sub").textContent = "Screens";
  const base = `${location.origin}/asl-cricket/screens`;
  const items = [
    ["score", "Live score", "The live match, big: score, batters, bowler, this over, the chase."],
    ["scorecard", "Scorecard", "Full batting and bowling for both innings. Add ?match=M05 for another match."],
    ["table", "Points table", "Both groups with net run rate. Add ?group=A for one group."],
    ["fixtures", "Fixtures and results", "What's live, what's next, and every result."],
    ["leaders", "Leaders", "Most runs, wickets and sixes in the tournament."],
    ["rotate?show=score,table,fixtures,leaders&every=20&kiosk=1", "Rotating (for lawn TVs)", "Takes turns showing the screens you list, every 20 seconds."],
  ];
  main.replaceChildren(
    h("h2", { class: "title up" }, "Standalone screens"),
    h("p", { class: "muted", style: { margin: 0, "font-size": "1.2rem" } }, "Open any of these on a TV, laptop or phone on the same network. They update by themselves, a moment after the broadcast graphics. Add ?kiosk=1 on TVs to hide the mouse pointer."),
    h("div", { class: "launch" }, items.map(([path, title, text]) => h("a", { href: `${base}/${path}` }, h("b", { class: "up" }, title), h("span", {}, text), h("code", {}, `${base}/${path}`)))));
  $("#foot").textContent = "";
}

// ------------------------------------------------------------------ start
function tickClock() {
  const d = new Date();
  $("#clock").textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

async function start() {
  if (params.get("kiosk") === "1") document.body.classList.add("kiosk");
  tickClock();
  setInterval(tickClock, 1000);
  await loadTheme();
  setInterval(loadTheme, 60000);
  if (!VIEWS[current]) return render();
  for (const k of needs()) {
    try {
      data[k] = await LOADERS[k]();
    } catch (err) {
      console.warn("Couldn't load", k, err.message);
    }
  }
  render();
  listen();
  setInterval(() => want(needs()), 30000); // a safety net if the stream is blocked by a proxy
  if (VIEW === "rotate" && rotation.length > 1) {
    const every = Math.max(5, Number(params.get("every")) || 20) * 1000;
    let i = 0;
    setInterval(() => {
      $("#main").classList.add("fade");
      setTimeout(() => {
        i = (i + 1) % rotation.length;
        current = rotation[i];
        render();
        $("#main").classList.remove("fade");
      }, 400);
    }, every);
  }
}
start();
