/* Shared by the overlay and the big screen: theme application, fonts, sample data and small
   DOM helpers. Plain script; everything it defines is global on purpose. */
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") {
      for (const [prop, val] of Object.entries(v)) {
        if (prop.startsWith("--")) el.style.setProperty(prop, val);
        else el.style[prop] = val;
      }
    }
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false || kid === "") continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
/** replaceChildren that skips null/false kids (the DOM would print "null"). */
function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ""));
  return el;
}
/** Sets text only when it changed, so a live update repaints as little as possible. */
function setText(el, value) {
  const s = value == null ? "" : String(value);
  if (el && el.textContent !== s) el.textContent = s;
}
function setImg(el, src) {
  if (!el) return;
  if (!src) {
    el.removeAttribute("src");
    el.hidden = true;
  } else if (el.getAttribute("src") !== src) {
    el.src = src;
    el.hidden = false;
  }
}
const fx = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "–");
const params = new URLSearchParams(location.search);

// ------------------------------------------------------------------ theme
const BUILTIN_FONTS = ["Barlow Condensed", "Bebas Neue", "Source Sans 3"];
function fontStack(name) {
  return `"${name}", "Barlow Condensed", "Segoe UI", Arial, sans-serif`;
}
function applyTheme(t, team) {
  if (!t) return;
  const root = document.documentElement;
  const s = root.style;
  const c = t.colors || {};
  for (const [k, v] of Object.entries(c)) s.setProperty(`--c-${k}`, v);
  const useTeam = t.useTeamColors && team;
  s.setProperty("--team", useTeam ? team.color : c.panel2);
  s.setProperty("--team2", useTeam ? team.color2 : c.accent);
  s.setProperty("--team-text", useTeam ? team.text || "#fff" : c.text);
  s.setProperty("--radius", `${t.radius}px`);
  s.setProperty("--scale", t.scale);
  s.setProperty("--x", `${t.position.x}px`);
  s.setProperty("--y", `${t.position.y}px`);
  s.setProperty("--opacity", t.opacity);
  s.setProperty("--shadow", `0 10px 34px rgba(0,0,0,${t.shadow})`);
  s.setProperty("--speed", `${(1 / (t.animation.speed || 1)).toFixed(3)}`);
  s.setProperty("--font-display", fontStack(t.fonts.display));
  s.setProperty("--font-body", fontStack(t.fonts.body));
  s.setProperty("--bg-image", t.background ? `url("${t.background}")` : "none");
  const b = document.body.dataset;
  b.skin = t.skin;
  b.v = t.position.v;
  b.h = t.position.h;
  b.anim = t.animation.style;
  b.upper = t.uppercase ? "1" : "0";
  let custom = $("#custom-css");
  if (!custom) {
    custom = h("style", { id: "custom-css" });
    document.head.append(custom);
  }
  if (custom.textContent !== t.customCss) custom.textContent = t.customCss || "";
}

/** Fonts uploaded in the Assets tab become usable by their file name. */
function watchUploadedFonts() {
  const rep = nodecg.Replicant("assets:fonts");
  rep.on("change", (list) => {
    let el = $("#uploaded-fonts");
    if (!el) {
      el = h("style", { id: "uploaded-fonts" });
      document.head.append(el);
    }
    el.textContent = (list || []).map((a) => `@font-face{font-family:"${a.name.replace(/["\\]/g, "")}";src:url("${a.url}");font-display:block;}`).join("\n");
  });
}

// ------------------------------------------------------------------ sample data (preview)
function sampleTeams() {
  return [
    { id: "S1", name: "Finance Falcons", short: "FIN", color: "#0B4EA2", color2: "#4DB848", text: "#FFFFFF", logo: "" },
    { id: "S2", name: "Tech Titans", short: "TEC", color: "#C62828", color2: "#FFB300", text: "#FFFFFF", logo: "" },
  ];
}
function sampleView() {
  const [a, b] = sampleTeams();
  const p = (id, name, team, extra = {}) => ({ id, name, short: name, photo: "", team, ...extra });
  const bat = (id, name, runs, balls, fours, sixes, how, out) => ({ ...p(id, name, "S2"), runs, balls, fours, sixes, sr: balls ? (runs * 100) / balls : 0, how, out });
  return {
    rev: 1, sample: true,
    tournament: { name: "ASL 2027", fullName: "Abacus Super League 2027", venue: "Lahore", date: "Saturday 20 March 2027" },
    match: { id: "SAMPLE", no: 7, title: "Match 7", stage: "group", group: "A", venue: "Lahore", overs: 4 },
    teams: [a, b], status: "live", headline: "Tech Titans need 22 runs from 10 balls",
    toss: { winner: "S1", decision: "bat" }, tossText: "Finance Falcons won the toss and chose to bat",
    chase: { need: 22, balls: 10, rrr: 13.2 },
    innings: [
      { no: 1, batting: "S1", bowling: "S2", runs: 58, wickets: 4, overs: "4", maxOvers: 4, extrasTotal: 6, extras: { wd: 4, nb: 1, b: 0, lb: 1, pen: 0 }, closed: true,
        bat: [bat("x1", "Ali Raza", 24, 12, 3, 1, "c Danish b Imran", true), bat("x2", "Usman Khan", 15, 9, 1, 1, "run out (Saad)", true), bat("x3", "Hamza Malik", 9, 5, 1, 0, "not out", false)], dnb: [],
        bowl: [{ ...p("y1", "Imran Butt", "S2"), overs: "1", maidens: 0, runs: 11, wickets: 2, econ: 11 }, { ...p("y2", "Saad Iqbal", "S2"), overs: "1", maidens: 0, runs: 14, wickets: 1, econ: 14 }], fow: [] },
      { no: 2, batting: "S2", bowling: "S1", runs: 37, wickets: 2, overs: "2.2", maxOvers: 4, target: 59, extrasTotal: 3, extras: { wd: 2, nb: 0, b: 1, lb: 0, pen: 0 }, closed: false,
        bat: [bat("z1", "Bilal Ahmed", 21, 9, 2, 1, "not out", false), bat("z2", "Zain Sheikh", 6, 4, 1, 0, "not out", false)], dnb: [],
        bowl: [{ ...p("w1", "Fahad Qureshi", "S1"), overs: "1.2", maidens: 0, runs: 14, wickets: 1, econ: 10.5 }], fow: [] },
    ],
    cur: { no: 2, runs: 37, wickets: 2, overs: "2.2", maxOvers: 4, crr: 15.86, target: 59, need: 22, ballsLeft: 10, rrr: 13.2, extrasTotal: 3,
      thisOver: { no: 3, balls: [{ label: "1", kind: "run" }, { label: "6", kind: "six" }], runs: 7, complete: false },
      partnership: { runs: 19, balls: 8 }, battingTeam: b, bowlingTeam: a },
    striker: { ...p("z1", "Bilal Ahmed", "S2"), runs: 21, balls: 9, fours: 2, sixes: 1, sr: 233.3, onStrike: true },
    nonStriker: { ...p("z2", "Zain Sheikh", "S2"), runs: 6, balls: 4, fours: 1, sixes: 0, sr: 150, onStrike: false },
    bowler: { ...p("w1", "Fahad Qureshi", "S1"), overs: "1.2", maidens: 0, runs: 14, wickets: 1, econ: 10.5, current: true },
    partnership: { runs: 19, balls: 8 }, freeHit: false, resultText: "", result: null, seq: 30,
    last: { seq: 30, eid: "sample", kind: "six", batRuns: 6, bat: { id: "z1", before: 15, after: 21, balls: 9 }, batter: { name: "Bilal Ahmed", photo: "" } },
  };
}
