/* The on-air overlay. Reads only replicants: `air` (the delayed live view), `graphics` (what
   the On air panel switched on), `theme`, and the tournament tables. It never writes anything,
   so any number of copies (main and backup streaming PCs, a preview) stay in step.

   URL options:
     ?layers=scorebug,flash,lower,cards,ticker,brand   only these layers ("cards" includes lower thirds)
     ?sample=1                                          use built-in sample data instead of the live match
     ?preview=<scene>                                   Design studio preview: bug, four, six, wicket,
                                                        milestone, freehit, batter, bowler, partnership, need,
                                                        custom, intro, batting, bowling, summary, points,
                                                        result, xi, fixtures, leaders, ticker
     ?bg=checker|photo                                  a backdrop for previews */
"use strict";

const layers = new Set((params.get("layers") || "scorebug,flash,lower,cards,ticker,brand").split(",").map((s) => s.trim()));
if (layers.has("cards")) layers.add("lower");
const preview = params.get("preview");
const sample = params.get("sample") === "1";
if (params.get("bg") === "checker") document.body.classList.add("checker");
if (params.get("bg") === "photo") document.body.classList.add("photo");

const REPS = ["air", "graphics", "ticker", "theme", "standings", "stats", "teams", "matches"];
const rep = Object.fromEntries(REPS.map((n) => [n, nodecg.Replicant(n)]));
// The Design studio previews its unsaved draft with ?theme=draft.
if (params.get("theme") === "draft") rep.theme = nodecg.Replicant("themeDraft");
let queued = false;
const schedule = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    render();
  });
};
NodeCG.waitForReplicants(...Object.values(rep)).then(() => {
  for (const r of Object.values(rep)) r.on("change", schedule);
  watchUploadedFonts();
  render();
  if (preview) startPreviewLoop();
});

const view = () => (sample || (preview && !(rep.air.value && rep.air.value.cur)) ? sampleView() : rep.air.value || {});
const teamOf = (id) => ((rep.teams.value || []).find((t) => t.id === id)) || null;

// ------------------------------------------------------------------ preview scenes
const LOWER_SCENES = ["batter", "bowler", "partnership", "need", "custom", "toss"];
const CARD_SCENES = ["intro", "batting", "bowling", "summary", "points", "result", "xi", "fixtures", "leaders"];
function graphicsState() {
  if (!preview) return rep.graphics.value || {};
  return {
    scorebug: true, brand: true, flashes: true,
    lower: LOWER_SCENES.includes(preview) ? { type: preview, who: "striker", title: "Next up", text: "Final at 19:45 under lights", token: "p" } : null,
    card: CARD_SCENES.includes(preview) ? { type: preview, innings: 0, team: (view().teams || [])[0] && view().teams[0].id, group: "", token: "p" } : null,
  };
}
function startPreviewLoop() {
  const kinds = { four: "four", six: "six", wicket: "wicket", milestone: "milestone", freehit: "freehit" };
  if (!kinds[preview]) return;
  const fire = () => {
    const v = view();
    const t = rep.theme.value;
    const name = (v.striker && v.striker.name) || "Bilal Ahmed";
    const items = {
      four: { cls: "four", big: t.flash.fourText, who: name, small: "15 (8)", photo: v.striker && v.striker.photo },
      six: { cls: "six", big: t.flash.sixText, who: name, small: "21 (9)", photo: v.striker && v.striker.photo },
      wicket: { cls: "wicket", big: t.flash.wicketText, who: "Ali Raza", small: "c Danish b Imran · 24 (12)" },
      milestone: { cls: "milestone", big: "FIFTY", who: name, small: "50* (22)" },
      freehit: { cls: "freehit", big: t.flash.freeHitText },
    };
    flashQueue.push(items[preview]);
    playNext();
  };
  fire();
  setInterval(fire, (rep.theme.value.flash.durationMs || 3200) + 1800);
}

// ------------------------------------------------------------------ render
function render() {
  const v = view();
  const g = graphicsState();
  const t = rep.theme.value;
  if (!t) return;
  applyTheme(t, v.cur ? v.cur.battingTeam : (v.teams || [])[0]);
  renderTicker(tickerState(), t);
  renderBrand(t, g, v);
  renderBug(v, g, t);
  renderCard(v, g, t);
  renderLower(v, g, t);
  if (!preview) watchFlash(v, g, t);
}

function renderBrand(t, g, v) {
  const el = $("#brand");
  const on = layers.has("brand") && t.brand.on && g.brand !== false && !(g.card && layers.has("cards"));
  el.className = `layer slide ${t.brand.corner}${t.brand.plate ? " plate" : ""}${on ? " on" : ""}`;
  setImg($("img", el), t.brand.logo);
  setText($("b", el), t.brand.title || (v.tournament && v.tournament.name) || "");
  setText($("small", el), t.brand.subtitle || "");
}

let rowIds = [null, null];
let lastOverKey = "";
function renderBug(v, g, t) {
  const bug = $("#bug");
  const show = layers.has("scorebug") && g.scorebug !== false && !!v.match && !(g.card && layers.has("cards"));
  bug.classList.toggle("on", show);
  if (!v.match || !v.teams) return;
  const c = v.cur;
  document.body.classList.toggle("pre", !c);
  document.body.classList.toggle("free-hit", !!v.freeHit);
  const team = c ? c.battingTeam : v.teams[0];
  const other = c ? c.bowlingTeam : v.teams[1];
  setImg($(".a-team .logo", bug), t.show.logos ? team.logo : "");
  setText($(".a-team .code", bug), team.short);
  setImg($(".vs .logo", bug), t.show.logos ? other.logo : "");
  setText($(".vs .code", bug), other.short);
  setText($(".a-score .sc", bug), c ? `${c.runs}/${c.wickets}` : "");
  setText($(".a-score .ov b", bug), c ? c.overs : "");
  $(".a-score .ov", bug).style.display = c ? "" : "none";

  // Keep each batter on the same row while they bat together; only the strike marker moves.
  const ids = [v.striker && v.striker.id, v.nonStriker && v.nonStriker.id];
  const next = [null, null];
  rowIds.forEach((id, i) => { if (id && ids.includes(id)) next[i] = id; });
  for (const id of ids) if (id && !next.includes(id)) next[next.indexOf(null)] = id;
  rowIds = next;
  const byId = { [ids[0]]: v.striker, [ids[1]]: v.nonStriker };
  $$(".bat", bug).forEach((row, i) => {
    const b = rowIds[i] ? byId[rowIds[i]] : null;
    row.classList.toggle("s", !!(b && b.onStrike));
    row.classList.toggle("empty", !b);
    setText($(".nm", row), b ? b.short || b.name : "—");
    setText($(".r", row), b ? b.runs : "");
    setText($(".b", row), b ? b.balls : "");
  });
  const bowl = $(".a-bowl", bug);
  bowl.style.display = t.show.bowler && v.bowler ? "" : "none";
  if (v.bowler) {
    setText($(".nm", bowl), v.bowler.short || v.bowler.name);
    setText($(".fig", bowl), `${v.bowler.wickets}-${v.bowler.runs}`);
    setText($(".bo", bowl), v.bowler.overs);
  }
  const over = $(".a-over", bug);
  over.style.display = t.show.thisOver && c ? "" : "none";
  if (c) {
    const balls = c.thisOver.balls;
    const key = `${c.no}:${c.thisOver.no}:${balls.map((b) => b.label).join(",")}`;
    if (key !== lastOverKey) {
      const prev = lastOverKey.split(":")[0] === String(c.no) && lastOverKey.split(":")[1] === String(c.thisOver.no) ? (lastOverKey.split(":")[2] || "").split(",").filter(Boolean).length : balls.length;
      fill(over, ...balls.map((b, i) => h("span", { class: `ball ${b.kind}${i >= prev ? " new" : ""}` }, b.kind === "dot" ? "•" : b.label)));
      lastOverKey = key;
    }
  }
  const s = t.show;
  const left = s.matchTitle ? `${v.match.title}${v.match.group ? ` · Group ${v.match.group}` : v.match.stage && v.match.stage !== "group" ? "" : ""}` : "";
  setText($(".i-left", bug), left);
  let mid = v.headline || "";
  if (s.partnership && c && v.partnership && !c.closed && !v.resultText) mid += `${mid ? "  ·  " : ""}Partnership ${v.partnership.runs} (${v.partnership.balls})`;
  setText($(".i-mid", bug), mid);
  const right = [];
  if (c && !c.closed) {
    if (s.crr) right.push(`CRR ${fx(c.crr)}`);
    if (c.target != null && s.rrr && c.rrr != null) right.push(`RRR ${fx(c.rrr)}`);
    if (c.target == null && s.projected && c.projected != null) right.push(`PROJ ${c.projected}`);
    if (c.target != null) right.unshift(`TARGET ${c.target}`);
  }
  setText($(".i-right", bug), right.join("   "));
  setText($(".fh", bug), t.flash.freeHitText);
}

// ------------------------------------------------------------------ flashes
const seen = { match: undefined, maxSeq: 0, eids: new Set() };
const flashQueue = [];
let flashing = false;
function watchFlash(v, g, t) {
  const last = v.last;
  const mid = v.match ? v.match.id : null;
  if (seen.match !== mid) {
    // First sight of this match (or a refresh): remember where we are, don't replay anything.
    seen.match = mid;
    seen.maxSeq = last ? last.seq : 0;
    seen.eids = new Set(last && last.eid ? [last.eid] : []);
    return;
  }
  if (!last || !last.eid || seen.eids.has(last.eid)) return;
  seen.eids.add(last.eid);
  if (last.seq < seen.maxSeq) return; // an undo uncovered an older ball: never flash it again
  seen.maxSeq = last.seq;
  if (!layers.has("flash") || g.flashes === false) return;
  const f = t.flash;
  const items = [];
  const bat = last.batter || {};
  if (last.kind === "wicket" && f.wicket) {
    const ob = last.outBatter || {};
    items.push({ cls: "wicket", big: f.wicketText, who: ob.name, small: ob.how ? `${ob.how} · ${ob.runs} (${ob.balls})` : "", photo: ob.photo });
  } else if (last.kind === "six" && f.six) items.push({ cls: "six", big: f.sixText, who: bat.name, small: last.bat ? `${last.bat.after} (${last.bat.balls})` : "", photo: bat.photo });
  else if (last.kind === "four" && f.four) items.push({ cls: "four", big: f.fourText, who: bat.name, small: last.bat ? `${last.bat.after} (${last.bat.balls})` : "", photo: bat.photo });
  if (f.milestone && last.bat && last.kind !== "wicket") {
    const m = (f.milestones || []).filter((x) => last.bat.before < x && last.bat.after >= x).pop();
    if (m) items.push({ cls: "milestone", big: m === 50 ? "FIFTY" : m === 100 ? "HUNDRED" : `${m} UP`, who: bat.name, small: `${last.bat.after}* (${last.bat.balls})`, photo: bat.photo });
  }
  if (last.extra === "nb" && last.nextFreeHit && f.freeHit) items.push({ cls: "freehit", big: f.freeHitText });
  flashQueue.push(...items);
  playNext();
}
function playNext() {
  if (flashing || !flashQueue.length) return;
  flashing = true;
  const it = flashQueue.shift();
  const box = $("#flash");
  const inner = $(".flash", box);
  inner.className = `flash ${it.cls}`;
  fill(inner, 
    it.photo ? h("img", { class: "photo", src: it.photo, alt: "" }) : null,
    h("div", { class: "big up" }, it.big),
    it.who ? h("div", { class: "who up" }, it.who, it.small ? h("small", {}, it.small) : null) : null);
  requestAnimationFrame(() => box.classList.add("on"));
  const t = rep.theme.value || {};
  const dur = (t.flash && t.flash.durationMs) || 3200;
  setTimeout(() => {
    box.classList.remove("on");
    setTimeout(() => {
      flashing = false;
      playNext();
    }, 550);
  }, dur);
}

// ------------------------------------------------------------------ lower thirds
let lowerKey = "";
function renderLower(v, g, t) {
  const el = $("#lower");
  const l = g.lower;
  const on = layers.has("lower") && l && v.match && !(g.card && layers.has("cards"));
  if (!on) {
    el.classList.remove("on");
    return;
  }
  const content = buildLower(v, l, t);
  if (!content) {
    el.classList.remove("on");
    return;
  }
  const key = JSON.stringify(content.key);
  if (key !== lowerKey) {
    lowerKey = key;
    fill(el, content.el);
  }
  // Sit just above the scorebug when it's at the bottom.
  const bug = $("#bug");
  const bugH = bug.classList.contains("on") && t.position.v === "bottom" ? bug.getBoundingClientRect().height : 0;
  const tick = document.body.classList.contains("ticker-on") ? 48 : 0;
  el.style.bottom = `${t.position.y + tick + bugH + 22}px`;
  el.style.left = t.skin === "corner" && t.position.h === "right" ? "" : `${t.position.x + 20}px`;
  el.style.right = t.skin === "corner" && t.position.h === "right" ? `${t.position.x + 20}px` : "";
  requestAnimationFrame(() => el.classList.add("on"));
}

function findBatter(v, id) {
  for (let i = (v.innings || []).length - 1; i >= 0; i--) {
    const row = v.innings[i].bat.find((b) => b.id === id);
    if (row) return { row, inn: v.innings[i] };
  }
  return null;
}
function findBowler(v, id) {
  for (let i = (v.innings || []).length - 1; i >= 0; i--) {
    const row = v.innings[i].bowl.find((b) => b.id === id);
    if (row) return { row, inn: v.innings[i] };
  }
  return null;
}
function playerInfo(id) {
  for (const tm of rep.teams.value || []) {
    const p = (tm.players || []).find((x) => x.id === id);
    if (p) return { p, team: tm };
  }
  return null;
}
const statBox = (value, label) => h("div", { class: "stat" }, h("b", {}, String(value)), h("span", {}, label));
const initials = (name) => String(name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("");

function lowerShell(person, team, sub, stats, tour, band) {
  const teamStyle = team ? { background: team.color } : null;
  return h("div", { class: "lt" },
    h("div", { class: "pic", style: teamStyle }, person.photo ? h("img", { src: person.photo, alt: "" }) : h("span", { class: "ph" }, initials(person.name))),
    h("div", { class: "body" },
      h("div", { class: "name up" }, person.name),
      h("div", { class: "sub up" }, team && team.logo ? h("img", { class: "logo", src: team.logo, alt: "" }) : null, sub),
      h("div", { class: "stats" }, stats),
      tour && tour.length ? h("div", { class: "stats tour" }, tour) : null),
    band ? h("div", { class: "band up", style: teamStyle }, band) : null);
}

function buildLower(v, l, t) {
  const stats = rep.stats.value || { bat: {}, bowl: {} };
  const roleWord = (r) => ({ bat: "Batter", bowl: "Bowler", all: "All-rounder", wk: "Wicketkeeper" })[r] || "";
  if (l.type === "batter" || l.type === "bowler" || l.type === "player") {
    let id = l.id;
    if (!id && l.type === "batter") id = (l.who === "nonStriker" ? v.nonStriker : v.striker || {}).id;
    if (!id && l.type === "bowler") id = v.bowler && v.bowler.id;
    if (!id) return null;
    const info = playerInfo(id);
    const person = info ? { name: info.p.name, photo: info.p.photo } : v.sample ? { name: (l.type === "bowler" ? v.bowler : v.striker).name, photo: "" } : null;
    if (!person) return null;
    const team = info ? info.team : (v.cur && (l.type === "bowler" ? v.cur.bowlingTeam : v.cur.battingTeam));
    const sub = [team && team.name, info && roleWord(info.p.role), info && info.p.captain ? "Captain" : ""].filter(Boolean).join("  ·  ");
    if (l.type === "batter" || (l.type === "player" && findBatter(v, id))) {
      const f = findBatter(v, id);
      const r = f ? f.row : v.sample ? v.striker : null;
      const tb = stats.bat[id];
      const today = r ? [statBox(`${r.runs}${r.out ? "" : "*"}`, `off ${r.balls}`), statBox(r.fours, "Fours"), statBox(r.sixes, "Sixes"), statBox(fx(r.sr, 1), "Strike rate")] : [];
      const tour = tb && tb.inns > 1 ? [statBox(tb.runs, "Tournament runs"), statBox(`${tb.hs}${tb.hsNotOut ? "*" : ""}`, "Best"), statBox(tb.sixes, "Sixes")] : [];
      return { key: ["bat", id, r && [r.runs, r.balls, r.out], tb && tb.runs], el: lowerShell(person, team, sub, today, tour, "Batting") };
    }
    const f = findBowler(v, id);
    const r = f ? f.row : v.sample ? v.bowler : null;
    const tb = stats.bowl[id];
    const today = r ? [statBox(`${r.wickets}-${r.runs}`, "Figures"), statBox(r.overs, "Overs"), statBox(fx(r.econ, 1), "Economy"), statBox(r.maidens, "Maidens")] : [];
    const tour = tb && tb.matches > 1 ? [statBox(tb.wickets, "Tournament wickets"), statBox(tb.best ? `${tb.best.w}-${tb.best.r}` : "–", "Best")] : [];
    return { key: ["bowl", id, r && [r.wickets, r.runs, r.overs], tb && tb.wickets], el: lowerShell(person, team, sub, today.length ? today : [statBox("–", "Yet to bowl")], tour, l.type === "player" ? null : "Bowling") };
  }
  if (l.type === "partnership" && v.partnership && v.striker) {
    const team = v.cur && v.cur.battingTeam;
    const names = [v.striker, v.nonStriker].filter(Boolean);
    return { key: ["ps", v.partnership, names.map((b) => b.runs)], el: lowerShell({ name: "Partnership", photo: "" }, team, names.map((b) => `${b.short || b.name} ${b.runs} (${b.balls})`).join("  ·  "),
      [statBox(v.partnership.runs, "Runs"), statBox(v.partnership.balls, "Balls"), statBox(v.partnership.balls ? fx((v.partnership.runs * 6) / v.partnership.balls, 1) : "–", "Run rate")], null, null) };
  }
  if (l.type === "need" && v.cur && v.cur.target != null) {
    const c = v.cur;
    return { key: ["need", c.need, c.ballsLeft], el: lowerShell({ name: `${c.battingTeam.name} need ${c.need}`, photo: c.battingTeam.logo }, c.battingTeam, `from ${c.ballsLeft} balls  ·  target ${c.target}`,
      [statBox(c.need, "Runs needed"), statBox(c.ballsLeft, "Balls left"), statBox(fx(c.rrr), "Required rate"), statBox(fx(c.crr), "Current rate")], null, "Chase") };
  }
  if (l.type === "toss" && v.tossText) {
    const winner = (v.teams || []).find((tm) => v.toss && tm.id === v.toss.winner);
    return { key: ["toss", v.tossText], el: h("div", { class: "lt custom" }, h("div", { class: "pic", style: winner ? { background: winner.color } : null }, winner && winner.logo ? h("img", { src: winner.logo, alt: "" }) : h("span", { class: "ph" }, winner ? winner.short : "")),
      h("div", { class: "body" }, h("div", { class: "name up" }, "Toss"), h("div", { class: "text" }, v.tossText))) };
  }
  if (l.type === "custom" && (l.title || l.text)) {
    return { key: ["c", l.title, l.text], el: h("div", { class: "lt custom" }, h("div", { class: "body" }, l.title ? h("div", { class: "name up" }, l.title) : null, l.text ? h("div", { class: "text" }, l.text) : null)) };
  }
  return null;
}

// ------------------------------------------------------------------ full-frame cards
let cardKey = "";
function renderCard(v, g, t) {
  const el = $("#card");
  const c = g.card;
  if (!layers.has("cards") || !c) {
    el.classList.remove("on");
    cardKey = "";
    return;
  }
  const built = buildCard(v, c, t);
  if (!built) {
    el.classList.remove("on");
    return;
  }
  const key = JSON.stringify(built.key);
  if (key !== cardKey) {
    cardKey = key;
    fill(el, built.el);
  }
  requestAnimationFrame(() => el.classList.add("on"));
}

function crest(team, size) {
  const style = { "--tc": team ? team.color : "#333" };
  if (size) Object.assign(style, { width: `${size}px`, height: `${size}px`, "--crest-font": `${Math.round(size * 0.34)}px` });
  return h("div", { class: "crest", style }, team && team.logo ? h("img", { src: team.logo, alt: "" }) : h("span", {}, team ? team.short : "?"));
}
function panel(title, tag, content, foot, logo) {
  const isBrand = logo && logo === brandLogo();
  const plate = isBrand && rep.theme.value.brand.plate;
  return h("div", { class: "panel" },
    h("div", { class: "head" }, logo ? h("img", { class: `logo${isBrand ? " brand" : ""}${plate ? " plate" : ""}`, src: logo, alt: "" }) : null, h("h1", { class: "up" }, title), tag ? h("div", { class: "tag up" }, tag) : null),
    h("div", { class: "content" }, content),
    foot ? h("div", { class: "foot up" }, foot) : null);
}
const brandLogo = () => (rep.theme.value.brand && rep.theme.value.brand.logo) || "";
const tourName = (v) => (v.tournament && v.tournament.name) || rep.theme.value.brand.title || "";
function slotName(slot) {
  if (!slot) return "TBD";
  let m = /^([A-Za-z0-9]+)#(\d+)$/.exec(slot);
  if (m) return `${m[2] === "1" ? "Winner" : m[2] === "2" ? "Runner-up" : `#${m[2]}`} Group ${m[1]}`;
  m = /^W:(.+)$/.exec(slot);
  if (m) {
    const mt = (rep.matches.value || []).find((x) => x.id === m[1]);
    return `Winner ${mt ? mt.title : m[1]}`;
  }
  return slot;
}

function buildCard(v, c, t) {
  const inningsOf = (i) => {
    const list = v.innings || [];
    if (!list.length) return null;
    const idx = c.innings ? Math.min(list.length, c.innings) - 1 : list.length - 1;
    return list[idx];
  };
  const teamV = (id) => (v.teams || []).find((x) => x.id === id) || teamOf(id);
  switch (c.type) {
    case "intro":
    case "toss": {
      if (!v.match || !v.teams) return null;
      const [a, b] = v.teams;
      const line = [v.match.title, v.match.group ? `Group ${v.match.group}` : v.match.stage === "final" ? "" : "", `${v.match.overs} overs a side`].filter(Boolean).join("  ·  ");
      const content = h("div", {},
        h("div", { class: "versus" },
          h("div", { class: "t" }, crest(a), h("b", { class: "up" }, a.name)),
          h("div", { class: "v" }, "V"),
          h("div", { class: "t" }, crest(b), h("b", { class: "up" }, b.name))),
        h("div", { class: "big-line up" }, line),
        h("div", { class: "big-line up", style: { marginTop: "10px", fontSize: "26px" } }, [v.tournament && v.tournament.venue, v.tournament && v.tournament.date].filter(Boolean).join("  ·  ")));
      return { key: ["intro", c.type, a, b, v.tossText, v.match], el: panel(tourName(v), v.match.stage === "final" ? "THE FINAL" : v.match.title, content, c.type === "toss" || v.tossText ? v.tossText || "Toss coming up" : "Live", brandLogo()) };
    }
    case "batting": {
      const inn = inningsOf();
      if (!inn) return null;
      const team = teamV(inn.batting);
      const rows = inn.bat.map((b) => h("tr", { class: b.atCrease ? "hl" : "" },
        h("td", { class: "up" }, b.name, b.atCrease && b.onStrike ? " *" : ""), h("td", { class: "how" }, b.how),
        h("td", {}, h("b", {}, b.runs)), h("td", {}, b.balls), h("td", {}, b.fours), h("td", {}, b.sixes), h("td", {}, fx(b.sr, 1))));
      const e = inn.extras || {};
      rows.push(h("tr", {}, h("td", { class: "up" }, "Extras"), h("td", { class: "how" }, `wd ${e.wd}, nb ${e.nb}, b ${e.b}, lb ${e.lb}${e.pen ? `, pen ${e.pen}` : ""}`), h("td", {}, h("b", {}, inn.extrasTotal)), h("td", { colspan: 4 }, "")));
      const content = h("div", {}, h("table", { class: "tbl" },
        h("thead", {}, h("tr", {}, ["Batter", "", "R", "B", "4s", "6s", "SR"].map((x) => h("th", {}, x)))), h("tbody", {}, rows)),
        inn.dnb && inn.dnb.length ? h("div", { class: "big-line", style: { textAlign: "left", fontSize: "24px", marginTop: "14px" } }, `Yet to bat: ${inn.dnb.map((p) => p.short || p.name).join(", ")}`) : null);
      return { key: ["bat", inn], el: panel(`${team ? team.name : ""}  ${inn.runs}/${inn.wickets}`, `${inn.overs} OVERS${inn.superOver ? " · SUPER OVER" : ""}`, content, v.headline, team && team.logo) };
    }
    case "bowling": {
      const inn = inningsOf();
      if (!inn) return null;
      const team = teamV(inn.bowling);
      const rows = inn.bowl.map((b) => h("tr", { class: b.current ? "hl" : "" }, h("td", { class: "up" }, b.name), h("td", {}, b.overs), h("td", {}, b.maidens), h("td", {}, b.runs), h("td", {}, h("b", {}, b.wickets)), h("td", {}, fx(b.econ, 2)), h("td", {}, b.wides), h("td", {}, b.noballs)));
      const content = h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["Bowler", "O", "M", "R", "W", "Econ", "Wd", "Nb"].map((x) => h("th", {}, x)))), h("tbody", {}, rows));
      return { key: ["bowl", inn], el: panel(`${team ? team.name : ""} bowling`, `INNINGS ${inn.no}`, content, v.headline, team && team.logo) };
    }
    case "summary": {
      if (!(v.innings || []).length) return null;
      const rows = v.innings.map((inn) => {
        const team = teamV(inn.batting);
        const topBat = inn.bat.slice().sort((a, b) => b.runs - a.runs).slice(0, 2).map((b) => `${b.short || b.name} ${b.runs}${b.out ? "" : "*"} (${b.balls})`);
        const opp = inn.bowl.slice().sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 2).map((b) => `${b.short || b.name} ${b.wickets}-${b.runs}`);
        return h("div", { class: "sumrow" }, team && team.logo ? h("img", { class: "logo", src: team.logo, alt: "" }) : crest(team, 80),
          h("div", {}, h("div", { class: "nm up" }, `${team ? team.name : ""}${inn.superOver ? " (super over)" : ""}`),
            h("div", { class: "tops up" }, topBat.join("   ·   ")),
            opp.length ? h("div", { class: "tops up" }, `${(teamV(inn.bowling) || {}).short || ""} bowling:  ${opp.join("   ·   ")}`) : null),
          h("div", { class: "sc" }, `${inn.runs}/${inn.wickets}`, h("small", {}, `${inn.overs} overs`)));
      });
      return { key: ["sum", v.innings, v.headline], el: panel("Match summary", v.match.title, h("div", {}, rows), v.resultText || v.headline, brandLogo()) };
    }
    case "result": {
      if (!v.resultText) return null;
      const winner = v.result && v.result.winner ? teamV(v.result.winner) : null;
      const pom = c.pom ? playerInfo(c.pom) : null;
      const content = h("div", { class: "winner" }, winner ? crest(winner) : null, h("h2", { class: "up" }, v.resultText),
        h("div", { class: "big-line up", style: { marginTop: "18px" } }, (v.innings || []).filter((i) => !i.superOver).map((i) => `${(teamV(i.batting) || {}).short || ""} ${i.runs}/${i.wickets} (${i.overs})`).join("   ·   ")));
      return { key: ["res", v.resultText, c.pom, v.innings && v.innings.length], el: panel(v.match.stage === "final" ? `${tourName(v)} champions` : "Result", v.match.title, content, pom ? `Player of the match: ${pom.p.name} (${pom.team.name})` : "", brandLogo()) };
    }
    case "points": {
      const groups = rep.standings.value || {};
      const names = Object.keys(groups).filter((gname) => !c.group || gname === c.group).sort();
      if (!names.length) return null;
      const table = (gname) => h("div", {}, h("h2", { class: "up" }, gname ? `Group ${gname}` : "Table"),
        h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, ["Team", "P", "W", "L", "Pts", "NRR"].map((x) => h("th", {}, x)))),
          h("tbody", {}, groups[gname].map((r, i) => {
            const tm = teamOf(r.team) || { name: r.team, short: r.team };
            return h("tr", {}, h("td", { class: `up${i < 2 && r.p ? " q" : ""}` }, tm.logo ? h("img", { class: "logo", src: tm.logo, alt: "" }) : null, tm.name),
              h("td", {}, r.p), h("td", {}, r.w), h("td", {}, r.l), h("td", {}, h("b", {}, r.pts)), h("td", {}, `${r.nrr >= 0 ? "+" : ""}${fx(r.nrr, 3)}`));
          }))));
      const content = names.length > 1 ? h("div", { class: "cols" }, names.map(table)) : table(names[0]);
      return { key: ["pts", groups, c.group], el: panel("Points table", tourName(v), content, "Top two in each group reach the semi-finals", brandLogo()) };
    }
    case "xi": {
      const teamId = c.team || (v.teams && v.teams[0].id);
      const team = teamOf(teamId) || teamV(teamId);
      if (!team) return null;
      const m = (rep.matches.value || []).find((x) => v.match && x.id === v.match.id);
      const xiIds = m && m.xi && m.xi[teamId] && m.xi[teamId].length ? m.xi[teamId] : (team.players || []).filter((p) => !p.inactive).map((p) => p.id);
      const ps = xiIds.map((id) => (team.players || []).find((p) => p.id === id)).filter(Boolean);
      const content = h("div", { class: "xi" }, ps.map((p) => h("div", {}, h("i", {}, p.number || ""), h("span", { class: "up" }, p.name), p.captain ? h("em", {}, "(C)") : null, p.keeper ? h("em", {}, "(WK)") : null)));
      return { key: ["xi", teamId, xiIds, team], el: panel(team.name, "Playing XI", ps.length ? content : h("div", { class: "big-line" }, "Squad not entered yet"), v.match ? v.match.title : "", team.logo) };
    }
    case "fixtures": {
      const ms = (rep.matches.value || []).slice().sort((a, b) => (a.no || 0) - (b.no || 0));
      const curNo = v.match ? v.match.no || 0 : 0;
      const list = ms.filter((m) => (m.no || 0) >= curNo).slice(0, 7);
      const name = (m, i) => (m.teams[i] ? (teamOf(m.teams[i]) || {}).name || m.teams[i] : slotName(m.slots && m.slots[i]));
      const rows = list.map((m) => h("tr", { class: v.match && m.id === v.match.id ? "hl" : "" }, h("td", { class: "up" }, m.title), h("td", { class: "how up", style: { color: "var(--c-text)", fontSize: "28px" } }, `${name(m, 0)}  v  ${name(m, 1)}`), h("td", { class: "up" }, m.events.length ? (v.match && m.id === v.match.id ? "LIVE" : "PLAYED") : m.time || "")));
      return { key: ["fx", list.map((m) => [m.id, m.teams, m.events.length, m.time])], el: panel("Coming up", tourName(v), h("table", { class: "tbl" }, h("tbody", {}, rows)), [v.tournament && v.tournament.venue, v.tournament && v.tournament.date].filter(Boolean).join("  ·  "), brandLogo()) };
    }
    case "leaders": {
      const L = (rep.stats.value || {}).leaders || { runs: [], wkts: [] };
      const who = (id) => {
        const info = playerInfo(id);
        return info ? `${info.p.name} (${info.team.short})` : "—";
      };
      const content = h("div", { class: "cols" },
        h("div", {}, h("h2", { class: "up" }, "Most runs"), h("table", { class: "tbl" }, h("tbody", {}, L.runs.map((r) => h("tr", {}, h("td", { class: "up" }, who(r.id)), h("td", {}, h("b", {}, r.runs)), h("td", {}, `${r.balls} b`)))))),
        h("div", {}, h("h2", { class: "up" }, "Most wickets"), h("table", { class: "tbl" }, h("tbody", {}, L.wkts.map((r) => h("tr", {}, h("td", { class: "up" }, who(r.id)), h("td", {}, h("b", {}, r.wickets)), h("td", {}, `${r.runs} r`)))))));
      return { key: ["lead", L], el: panel("Tournament leaders", tourName(v), content, "", brandLogo()) };
    }
    default:
      return null;
  }
}

// ------------------------------------------------------------------ ticker
/* The server runs the ticker queue (extension/ticker.js) and says which message starts now
   (ticker.now, with a new playId each time). This only animates: each message enters from
   the right and crawls off to the left at `speed` pixels per second. The next one follows
   once the previous one is fully in view plus a gap, so two messages never overlap even if
   the server's timing guess was a little short. The bar shows while anything is crawling. */
const TICK_GAP = 120;
const tick = { spans: [], lastPlay: null, freeAt: 0 };
let previewTick = null;
function tickerState() {
  if (preview === "ticker") return previewTick;
  if (preview) return null;
  return rep.ticker.value || null;
}
if (preview === "ticker") {
  const lines = ["Lucky draw at 21:30 by the podium", "Visit the EmpowerHer stall alley", "Kids' zone open until 20:00"];
  let n = 0;
  const next = () => {
    const text = lines[n++ % lines.length];
    previewTick = { on: true, speed: 150, now: { playId: `p${n}`, text } };
    schedule();
    setTimeout(next, ((text.length * 14 + TICK_GAP) / 150) * 1000);
  };
  next();
}
function renderTicker(tk, t) {
  const el = $("#ticker");
  setText($(".lbl", el), t.brand.title || "ASL");
  const on = layers.has("ticker") && tk && tk.on;
  if (!on) {
    for (const s of tick.spans) s.remove();
    tick.spans = [];
    tick.lastPlay = tk && tk.now ? tk.now.playId : null; // don't replay what was crawling when it went off
    tick.freeAt = 0;
  } else if (tk.now && tk.now.playId !== tick.lastPlay) {
    tick.lastPlay = tk.now.playId;
    startTickerItem(tk.now.text, tk.speed || 150);
  }
  const busy = !!on && (tick.spans.length > 0 || !!tk.now);
  el.classList.toggle("on", busy);
  document.body.classList.toggle("ticker-on", busy);
}
function startTickerItem(text, speed) {
  const track = $("#ticker .track");
  const span = h("span", { class: "item" }, text);
  track.append(span);
  const W = track.clientWidth || 1600;
  const w = span.offsetWidth;
  const now = performance.now();
  const delay = Math.max(0, tick.freeAt - now);
  const dur = ((W + w) / speed) * 1000;
  tick.freeAt = now + delay + ((w + TICK_GAP) / speed) * 1000; // when the next message may start
  tick.spans.push(span);
  const anim = span.animate([{ transform: `translateX(${W}px)` }, { transform: `translateX(${-w}px)` }], { duration: dur, delay, easing: "linear", fill: "both" });
  anim.onfinish = () => {
    span.remove();
    tick.spans = tick.spans.filter((x) => x !== span);
    schedule();
  };
}
